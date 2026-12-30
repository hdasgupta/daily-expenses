/**
 * @file frontend/src/pages/RecipeMaster/usePlannedStockOutModal.js
 * @description Hook managing planned stock-out modal state, copy/prefill actions, and submission.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { api, showToast } from "../../lib/api";

export function usePlannedStockOutModal(ctx) {
  const { isManagerOrAdmin, recipes, setPlannedByRecipe, setRecipes } = ctx;
  const plannedItemSelectRefs = useRef({});

  const ensurePlannedCategoryItems = useCallback(
    async (categoryId) => {
      const key = String(categoryId || "");
      if (!key) return [];
      if (Array.isArray(plannedItemsByCat[key])) return plannedItemsByCat[key];
      try {
        const list = await api(`/meta/items/${encodeURIComponent(key)}`, {
          silent: true,
        });
        const normalized = Array.isArray(list)
          ? list.filter((it) => it.show_in_inventory !== false)
          : [];
        setPlannedItemsByCat((prev) => ({ ...prev, [key]: normalized }));
        return normalized;
      } catch {
        return [];
      }
    },
    [plannedItemsByCat],
  );

  useEffect(() => {
    if (!plannedRecipe) return;
    let cancelled = false;
    (async () => {
      try {
        const [cats, uList] = await Promise.all([
          plannedCategories.length
            ? Promise.resolve(plannedCategories)
            : api("/meta/categories", { silent: true }).catch(() => []),
          plannedUnits.length
            ? Promise.resolve(plannedUnits)
            : api("/meta/units", { silent: true }).catch(() => []),
        ]);
        if (cancelled) return;
        const catArr = Array.isArray(cats) ? cats : [];
        const unitArr = Array.isArray(uList) ? uList : [];
        if (!plannedCategories.length && catArr.length) setPlannedCategories(catArr);
        if (!plannedUnits.length && unitArr.length) setPlannedUnits(unitArr);

        const invCats = catArr.filter((c) => c.show_in_inventory !== false);
        const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
        const visibleCats = recipeMarked.length > 0 ? recipeMarked : invCats;
        const extraCatIds = (Array.isArray(plannedRows) ? plannedRows : [])
          .map((r) => String(r.categoryId || ""))
          .filter(Boolean);
        const allCatIds = [...new Set([...visibleCats.map((c) => String(c.id)), ...extraCatIds])];
        await Promise.all(allCatIds.map((cid) => ensurePlannedCategoryItems(cid)));
      } catch {
        // ignore hydration errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [plannedRecipe]);

  const openPlannedStockOut = async (recipe) => {
    if (!recipe?.name) return;
    setPlannedRecipe(recipe);
    setPlannedError("");
    setPlannedPrefillDate("");
    setCopySourceRecipe("");
    setPlannedLoading(true);
    setPlannedRows([]);
    try {
      const [cats, uList, plannedRes] = await Promise.all([
        plannedCategories.length
          ? Promise.resolve(plannedCategories)
          : api("/meta/categories", { silent: true }).catch(() => []),
        plannedUnits.length
          ? Promise.resolve(plannedUnits)
          : api("/meta/units", { silent: true }).catch(() => []),
        api(
          `/inventory?mode=recipe-planned-stock-out&recipeName=${encodeURIComponent(recipe.name)}`,
          { silent: true },
        ).catch(() => ({ items: [] })),
      ]);
      const catArr = Array.isArray(cats) ? cats : [];
      const unitArr = Array.isArray(uList) ? uList : [];
      if (catArr.length) setPlannedCategories(catArr);
      if (unitArr.length) setPlannedUnits(unitArr);

      const invCats = catArr.filter((c) => c.show_in_inventory !== false);
      const recipeMarked = invCats.filter((c) => c.is_recipe_category === true);
      const visibleCats = recipeMarked.length > 0 ? recipeMarked : invCats;
      await Promise.all(visibleCats.map((c) => ensurePlannedCategoryItems(c.id)));

      const existingItems = Array.isArray(plannedRes?.items) ? plannedRes.items : [];
      if (existingItems.length) {
        const rowCats = [
          ...new Set(existingItems.map((it) => String(it.categoryId || "")).filter(Boolean)),
        ];
        await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
        setPlannedRows(
          existingItems.map((it, idx) => ({
            key: `plan-${Date.now()}-${idx}`,
            categoryId: it.categoryId ? String(it.categoryId) : "",
            itemId: it.itemId ? String(it.itemId) : "",
            quantity: it.quantity != null ? String(it.quantity) : "",
            unitId: it.unitId ? String(it.unitId) : "",
          })),
        );
      } else {
        const lastRes = await api(
          `/inventory?mode=recipe-last-stock-out&includePlanned=false&recipeName=${encodeURIComponent(
            recipe.name,
          )}`,
          { silent: true },
        ).catch(() => ({ items: [] }));
        const lastItems = Array.isArray(lastRes?.items) ? lastRes.items : [];
        if (lastItems.length) {
          const rowCats = [
            ...new Set(lastItems.map((it) => String(it.categoryId || "")).filter(Boolean)),
          ];
          await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
          setPlannedPrefillDate(lastRes?.date || "");
          setPlannedRows(
            lastItems.map((it, idx) => ({
              key: `plan-${Date.now()}-${idx}`,
              categoryId: it.categoryId ? String(it.categoryId) : "",
              itemId: it.itemId ? String(it.itemId) : "",
              quantity: it.quantity != null ? String(it.quantity) : "",
              unitId: it.unitId ? String(it.unitId) : "",
            })),
          );
        } else {
          setPlannedRows([
            {
              key: `plan-${Date.now()}-0`,
              categoryId: "",
              itemId: "",
              quantity: "",
              unitId: "",
            },
          ]);
        }
      }
    } catch (e) {
      setPlannedError(e.message || "Unable to load planned stock-out items.");
    } finally {
      setPlannedLoading(false);
    }
  };

  const copyableRecipeGroups = useMemo(() => {
    if (!plannedRecipe?.name) return { similar: [], others: [], total: 0 };
    const targetName = String(plannedRecipe.name || "").trim();
    const targetLower = targetName.toLowerCase();
    const targetCat = String(plannedRecipe.category || "")
      .trim()
      .toLowerCase();
    const targetReg = String(plannedRecipe.region || "")
      .trim()
      .toLowerCase();
    const stopWords = new Set(["with", "and", "the", "for", "style", "recipe", "masala", "curry"]);
    const targetWords = new Set(
      targetLower.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !stopWords.has(w)),
    );
    const targetIngs = new Set(
      (Array.isArray(plannedRecipe.ingredients) ? plannedRecipe.ingredients : [])
        .map((ing) =>
          String(typeof ing === "string" ? ing : ing?.name || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    );

    const candidates = (Array.isArray(recipes) ? recipes : [])
      .filter(
        (r) =>
          r?.name &&
          String(r.name).trim().toLowerCase() !== targetLower &&
          (r.hasPlannedStockOut || r.hasRecentStockOut),
      )
      .map((r) => {
        const nameLower = String(r.name || "")
          .trim()
          .toLowerCase();
        const catLower = String(r.category || "")
          .trim()
          .toLowerCase();
        const regLower = String(r.region || "")
          .trim()
          .toLowerCase();
        let score = 0;
        if (targetCat && catLower === targetCat) score += 3;
        if (targetReg && regLower === targetReg) score += 2;
        for (const w of nameLower.split(/[^a-z0-9]+/)) {
          if (w.length >= 3 && targetWords.has(w)) score += 2;
        }
        for (const ing of Array.isArray(r.ingredients) ? r.ingredients : []) {
          const ingName = String(typeof ing === "string" ? ing : ing?.name || "")
            .trim()
            .toLowerCase();
          if (ingName && targetIngs.has(ingName)) score += 1;
        }
        return {
          name: String(r.name).trim(),
          category: r.category || "",
          hasPlannedStockOut: Boolean(r.hasPlannedStockOut),
          hasRecentStockOut: Boolean(r.hasRecentStockOut),
          score,
        };
      });

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.hasPlannedStockOut !== a.hasPlannedStockOut) {
        return b.hasPlannedStockOut ? 1 : -1;
      }
      return a.name.localeCompare(b.name);
    });

    const similar = candidates.filter((c) => c.score > 0).slice(0, 40);
    const similarSet = new Set(similar.map((c) => c.name.toLowerCase()));
    const others = candidates.filter((c) => !similarSet.has(c.name.toLowerCase()));
    return { similar, others, total: candidates.length };
  }, [plannedRecipe, recipes]);

  const copyPlannedFromRecipe = async () => {
    const sourceName = String(copySourceRecipe || "").trim();
    if (!sourceName) return;
    setCopyingFromRecipe(true);
    setPlannedError("");
    try {
      const res = await api(
        `/inventory?mode=recipe-last-stock-out&recipeName=${encodeURIComponent(sourceName)}`,
        { silent: true },
      );
      const items = Array.isArray(res?.items) ? res.items : [];
      if (!items.length) {
        showToast(`No stock-out items found for "${sourceName}".`, "info");
        return;
      }
      const rowCats = [...new Set(items.map((it) => String(it.categoryId || "")).filter(Boolean))];
      await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
      setPlannedPrefillDate("");
      setPlannedRows(
        items.map((it, idx) => ({
          key: `plan-${Date.now()}-${idx}`,
          categoryId: it.categoryId ? String(it.categoryId) : "",
          itemId: it.itemId ? String(it.itemId) : "",
          quantity: it.quantity != null ? String(it.quantity) : "",
          unitId: it.unitId ? String(it.unitId) : "",
        })),
      );
      showToast(`Copied ${items.length} item(s) from "${sourceName}".`, "success");
    } catch (e) {
      setPlannedError(e.message || "Unable to copy items from selected recipe.");
    } finally {
      setCopyingFromRecipe(false);
    }
  };

  const prefillPlannedFromLastStockOut = async () => {
    if (!plannedRecipe?.name) return;
    setPlannedLoading(true);
    setPlannedError("");
    try {
      const lastRes = await api(
        `/inventory?mode=recipe-last-stock-out&includePlanned=false&recipeName=${encodeURIComponent(
          plannedRecipe.name,
        )}`,
        { silent: true },
      );
      const lastItems = Array.isArray(lastRes?.items) ? lastRes.items : [];
      if (!lastItems.length) {
        showToast("No recent stock-out record found for this recipe.", "info");
        return;
      }
      const rowCats = [
        ...new Set(lastItems.map((it) => String(it.categoryId || "")).filter(Boolean)),
      ];
      await Promise.all(rowCats.map((cid) => ensurePlannedCategoryItems(cid)));
      setPlannedRows(
        lastItems.map((it, idx) => ({
          key: `plan-${Date.now()}-${idx}`,
          categoryId: it.categoryId ? String(it.categoryId) : "",
          itemId: it.itemId ? String(it.itemId) : "",
          quantity: it.quantity != null ? String(it.quantity) : "",
          unitId: it.unitId ? String(it.unitId) : "",
        })),
      );
    } catch (e) {
      setPlannedError(e.message || "Unable to load last stock-out items.");
    } finally {
      setPlannedLoading(false);
    }
  };

  const submitPlannedStockOut = async (confirmThresholdWarning = false, keepOpen = false) => {
    if (!plannedRecipe?.name) return;
    setPlannedError("");
    const nonEmptyRows = plannedRows.filter(
      (r) => r.itemId || (r.quantity !== "" && Number(r.quantity) > 0),
    );
    const invalidRow = nonEmptyRows.find(
      (r) =>
        !r.itemId ||
        r.quantity === "" ||
        !Number.isFinite(Number(r.quantity)) ||
        Number(r.quantity) <= 0,
    );
    if (invalidRow) {
      setPlannedError("Each row must have an item and a quantity greater than 0.");
      return;
    }

    setPlannedSaving(true);
    try {
      const res = await api("/inventory", {
        method: "POST",
        body: JSON.stringify({
          action: "save-recipe-planned-stock-out",
          recipeName: plannedRecipe.name,
          confirmThresholdWarning: Boolean(confirmThresholdWarning),
          items: nonEmptyRows.map((r) => ({
            itemId: Number(r.itemId),
            categoryId: r.categoryId ? Number(r.categoryId) : null,
            quantity: Number(r.quantity),
            unitId: r.unitId ? Number(r.unitId) : null,
          })),
        }),
      });
      const reportList = Array.isArray(res?.report)
        ? res.report
        : Array.isArray(res?.warnings)
          ? res.warnings
          : [];
      if (res?.requiresConfirmation && reportList.length > 0) {
        setPlannedThresholdWarning({
          recipeName: res.recipeName || plannedRecipe.name,
          hasOutOfRange: Boolean(res?.hasOutOfRange || (res?.warnings || []).length > 0),
          report: reportList,
          keepOpen: Boolean(keepOpen),
        });
        return;
      }
      const hasPlanned = Number(res?.count || 0) > 0;
      const targetName = String(plannedRecipe.name || "")
        .trim()
        .toLowerCase();
      setRecipes((prev) =>
        (Array.isArray(prev) ? prev : []).map((r) =>
          String(r?.name || "")
            .trim()
            .toLowerCase() === targetName
            ? {
                ...r,
                hasPlannedStockOut: hasPlanned,
                approxRecipePrice: r.hasRecentStockOut
                  ? r.approxRecipePrice
                  : hasPlanned
                    ? (res?.approxRecipePrice ?? null)
                    : null,
              }
            : r,
        ),
      );
      showToast(
        hasPlanned
          ? `Saved ${res.count} planned stock-out item(s) for "${plannedRecipe.name}".`
          : `Cleared planned stock-out items for "${plannedRecipe.name}".`,
      );
      setPlannedThresholdWarning(null);
      if (keepOpen) {
        setPlannedPrefillDate("");
      } else {
        setPlannedRecipe(null);
        setPlannedRows([]);
      }
    } catch (err) {
      setPlannedError(err.message || "Unable to save planned stock-out items.");
    } finally {
      setPlannedSaving(false);
    }
  };

  const savePlannedStockOut = (e) => {
    e.preventDefault();
    void submitPlannedStockOut(false);
  };

  const openLastStockOut = (recipe) => {
    const name = String(recipe?.name || "").trim();
    if (!name) return;
    setStockOutModalRecipe(name);
    setStockOutModalData(null);
    setStockOutModalOpen(true);
  };

  const closeLastStockOut = () => {
    setStockOutModalOpen(false);
    setStockOutModalRecipe("");
    setStockOutModalData(null);
  };
  const [currentCoords, setCurrentCoords] = useState(null);
  const [marketingCategories, setMarketingCategories] = useState([]);
  const [marketingLocations, setMarketingLocations] = useState([]);
  const [marketingUnits, setMarketingUnits] = useState([]);
  const [marketingHistoryRows, setMarketingHistoryRows] = useState([]);
  const [addIngredient, setAddIngredient] = usePersistedModalState("addIngredient", null);
  const [addingToMarketing, setAddingToMarketing] = useState(false);
  const [chartRecipe, setChartRecipe] = usePersistedModalState("chartRecipe", null);
  const [addingToChart, setAddingToChart] = useState(false);
  const [chartError, setChartError] = useState("");
  const [locations, setLocations] = useState([]);

  return { plannedItemSelectRefs, ensurePlannedCategoryItems, openPlannedStockOut, copyableRecipeGroups, copyPlannedFromRecipe, prefillPlannedFromLastStockOut, submitPlannedStockOut, savePlannedStockOut, openLastStockOut, closeLastStockOut };
}
