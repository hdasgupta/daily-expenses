/**
 * @file backend/src/controllers/dietChart/dietChartRestoreAndMeta.js
 * @description Diet chart restore handlers, recipe master preferences, YouTube video matching, and feedback.
 */

import { q } from "../../db/index.js";
import { assertEditorCanModifyRecord, assertEditorCanModifyRecords } from "../../middleware/auth.js";
import {
  markRecipeYouTubeVideoUnmatching,
  searchRecipeOnYouTube,
} from "../../services/youtubeRecipeSearchService.js";
import { ensureRecipeFeedbackTable, normalizeRecipeSnapshot } from "./recipeCatalog.js";
import {
  normalizeRecipeIngredientKey,
  updateRecipeIngredientImportanceInMongo,
} from "../../services/mongoRecipeStore.js";

export async function restoreDietChartEntry(req, res) {
  try {
    await assertEditorCanModifyRecord(q, {
      table: "public.food_chart_entries",
      id: req.params.id,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = $1
        AND COALESCE(is_deleted, FALSE) = TRUE
      RETURNING id`,
    [req.params.id, req.user?.id ?? null],
  );
  if (!result.rowCount) {
    return res.status(404).json({ error: "Deleted food chart entry not found" });
  }
  res.json({ ok: true, restored: true, id: result.rows[0].id });
}

export async function restoreDietChartEntriesBulk(req, res) {
  const b = req.body || {};
  const ids = [
    ...new Set(
      (Array.isArray(b.ids) ? b.ids : [])
        .map((id) => String(id))
        .filter((id) => /^\d+$/.test(id)),
    ),
  ];
  if (!ids.length) {
    return res.status(400).json({ error: "Entry IDs are required" });
  }
  try {
    await assertEditorCanModifyRecords(q, {
      table: "public.food_chart_entries",
      ids,
      user: req.user,
      ownerColumn: "user_id",
    });
  } catch (err) {
    return res.status(err.status || 403).json({ error: err.message });
  }
  const result = await q(
    `UPDATE public.food_chart_entries
        SET is_deleted = FALSE,
            deleted_by = NULL,
            deleted_at = NULL,
            updated_by = $2,
            updated_at = now()
      WHERE id = ANY($1::bigint[])
        AND COALESCE(is_deleted, FALSE) = TRUE
      RETURNING id`,
    [ids, req.user?.id ?? null],
  );
  res.json({
    ok: true,
    restored: true,
    restoredCount: result.rowCount,
    ids: result.rows.map((r) => r.id),
  });
}

export async function getRecipeMasterPreferences(req, res) {
  res.set("Cache-Control", "private, no-cache");
  const userId = req.user?.id;
  if (!userId) {
    return res.json({ searchText: "", selectedIngredients: [], category: "All" });
  }
  try {
    const result = await q(
      `SELECT search_text, selected_ingredients, category
         FROM public.recipe_master_user_preferences
        WHERE user_id = $1`,
      [userId],
    );
    const row = result.rows[0];
    return res.json({
      searchText: String(row?.search_text || ""),
      selectedIngredients: Array.isArray(row?.selected_ingredients)
        ? row.selected_ingredients.map((item) => String(item || "").trim()).filter(Boolean)
        : [],
      category: String(row?.category || "All") || "All",
    });
  } catch {
    return res.json({ searchText: "", selectedIngredients: [], category: "All" });
  }
}

export async function saveRecipeMasterPreferences(req, res) {
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const searchText = String(req.body?.searchText || "").slice(0, 200);
  const selectedIngredients = Array.isArray(req.body?.selectedIngredients)
    ? req.body.selectedIngredients
        .map((item) => String(item || "").trim())
        .filter(Boolean)
        .slice(0, 50)
    : [];
  const category =
    String(req.body?.category || "All")
      .trim()
      .slice(0, 100) || "All";

  await q(
    `INSERT INTO public.recipe_master_user_preferences
       (user_id, search_text, selected_ingredients, category, updated_at)
     VALUES ($1, $2, $3::jsonb, $4, now())
     ON CONFLICT (user_id) DO UPDATE
       SET search_text = EXCLUDED.search_text,
           selected_ingredients = EXCLUDED.selected_ingredients,
           category = EXCLUDED.category,
           updated_at = now()`,
    [userId, searchText, JSON.stringify(selectedIngredients), category],
  );

  return res.json({ searchText, selectedIngredients, category });
}


export async function searchRecipeYouTube(req, res) {
  const recipeName = String(req.query?.recipeName || req.query?.name || "").trim();
  if (!recipeName) {
    return res.status(400).json({ error: "recipeName is required" });
  }
  const excludeIds = String(req.query?.excludeIds || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const result = await searchRecipeOnYouTube(recipeName, excludeIds);
  res.json(result);
}

export async function unmatchRecipeYouTube(req, res) {
  const recipeName = String(req.body?.recipeName || "").trim();
  const videoId = String(req.body?.videoId || "").trim();
  if (!recipeName || !videoId) {
    return res.status(400).json({ error: "recipeName and videoId are required" });
  }
  const result = await markRecipeYouTubeVideoUnmatching({
    recipeName,
    videoId,
    userId: req.user?.id || null,
  });
  res.json(result);
}

export async function updateRecipeFeedback(req, res) {
  const recipeId = String(req.body?.recipeId || "").trim();
  const recipeName = String(req.body?.recipeName || "").trim();
  const status = String(req.body?.status || "")
    .trim()
    .toLowerCase();
  if (!recipeId || !["none", "like", "dislike"].includes(status)) {
    return res
      .status(400)
      .json({ error: "Valid recipeId and status (none, like, dislike) are required" });
  }
  await ensureRecipeFeedbackTable();
  if (status === "none") {
    await q(`DELETE FROM public.recipe_feedback WHERE recipe_id = $1`, [recipeId]);
  } else {
    await q(
      `INSERT INTO public.recipe_feedback (recipe_id, recipe_name, status, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (recipe_id)
       DO UPDATE SET recipe_name = EXCLUDED.recipe_name,
                     status = EXCLUDED.status,
                     updated_by = EXCLUDED.updated_by,
                     updated_at = now()`,
      [recipeId, recipeName || "Recipe", status, req.user?.id || null],
    );
  }
  res.json({ ok: true, recipeId, status });
}

export async function updateRecipeIngredientImportance(req, res) {
  try {
    const recipeId = String(req.params?.id || req.body?.recipeId || "").trim();
    const ingredientName = String(req.body?.ingredientName || "").trim();
    const ingredientKey = normalizeRecipeIngredientKey(req.body?.ingredientKey || ingredientName);
    const importance = String(req.body?.importance || "none").trim().toLowerCase();

    if (!recipeId || !ingredientKey || !["main", "optional", "none"].includes(importance)) {
      return res.status(400).json({
        error: "Valid recipeId, ingredientKey, and importance (main, optional, none) are required.",
      });
    }

    let mappedItemId = null;
    let mappedItemName = "";
    if (importance !== "none") {
      const mapRes = await q(
        `SELECT m.item_id, i.name AS item_name
           FROM public.recipe_ingredient_item_mappings m
           JOIN public.items i ON i.id = m.item_id
          WHERE m.ingredient_key = $1
            AND m.mapping_status IN ('auto', 'manual')
          LIMIT 1`,
        [ingredientKey],
      );
      if (!mapRes.rowCount) {
        return res.status(400).json({
          error: "Only ingredients mapped to an item can be marked as main or optional.",
        });
      }
      mappedItemId = mapRes.rows[0].item_id != null ? Number(mapRes.rows[0].item_id) : null;
      mappedItemName = String(mapRes.rows[0].item_name || "").trim();
    }

    const result = await updateRecipeIngredientImportanceInMongo({
      recipeId,
      ingredientKey,
      ingredientName,
      importance,
      itemId: mappedItemId,
      itemName: mappedItemName,
      userId: req.user?.id ?? null,
    });

    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(err?.status || 500).json({
      error: err?.message || "Failed to update ingredient classification.",
    });
  }
}
