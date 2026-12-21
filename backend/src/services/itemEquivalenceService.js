/**
 * @file backend/src/services/itemEquivalenceService.js
 * @description Backend business-logic service for Item Equivalence Service.
 * @exports ensureItemEquivalenceSchema, getEquivalenceMaps, resolveCanonicalItemId, getEquivalentItemIds, listItemEquivalenceData, saveItemEquivalenceGroup, +1 more
 */

import { q } from "../db/index.js";

let eqSchemaPromise = null;

export async function ensureItemEquivalenceSchema() {
  if (!eqSchemaPromise) {
    eqSchemaPromise = (async () => {
      await q(`
        CREATE TABLE IF NOT EXISTS public.item_equivalence_groups (
          id BIGSERIAL PRIMARY KEY,
          group_name VARCHAR(255) NOT NULL,
          canonical_item_id BIGINT REFERENCES public.items(id) ON DELETE SET NULL,
          created_by BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(`
        CREATE TABLE IF NOT EXISTS public.item_equivalence_members (
          id BIGSERIAL PRIMARY KEY,
          group_id BIGINT NOT NULL REFERENCES public.item_equivalence_groups(id) ON DELETE CASCADE,
          item_id BIGINT NOT NULL UNIQUE REFERENCES public.items(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `);
      await q(`
        CREATE INDEX IF NOT EXISTS idx_item_eq_members_group
          ON public.item_equivalence_members(group_id)
      `);
    })().catch((err) => {
      eqSchemaPromise = null;
      throw err;
    });
  }
  return eqSchemaPromise;
}

export async function getEquivalenceMaps() {
  await ensureItemEquivalenceSchema();
  const res = await q(
    `SELECT g.id AS group_id,
            g.group_name,
            g.canonical_item_id,
            m.item_id
       FROM public.item_equivalence_groups g
       JOIN public.item_equivalence_members m ON m.group_id = g.id`,
  );

  const canonicalByItemId = new Map();
  const memberIdsByCanonicalId = new Map();
  const memberIdsByItemId = new Map();
  const groupMembers = new Map();

  for (const row of res.rows || []) {
    const groupId = Number(row.group_id);
    const itemId = Number(row.item_id);
    const canonicalId = row.canonical_item_id ? Number(row.canonical_item_id) : itemId;
    if (!groupMembers.has(groupId)) {
      groupMembers.set(groupId, { canonicalId, items: new Set() });
    }
    groupMembers.get(groupId).items.add(itemId);
    groupMembers.get(groupId).items.add(canonicalId);
  }

  for (const { canonicalId, items } of groupMembers.values()) {
    const idList = Array.from(items);
    memberIdsByCanonicalId.set(canonicalId, new Set(idList));
    for (const id of idList) {
      canonicalByItemId.set(id, canonicalId);
      memberIdsByItemId.set(id, idList);
    }
  }

  return { canonicalByItemId, memberIdsByCanonicalId, memberIdsByItemId };
}

export async function resolveCanonicalItemId(itemId) {
  const numId = Number(itemId);
  if (!Number.isFinite(numId) || numId <= 0) return itemId;
  const { canonicalByItemId } = await getEquivalenceMaps();
  return canonicalByItemId.get(numId) || numId;
}

export async function getEquivalentItemIds(itemId) {
  const numId = Number(itemId);
  if (!Number.isFinite(numId) || numId <= 0) return [];
  const { memberIdsByItemId } = await getEquivalenceMaps();
  return memberIdsByItemId.get(numId) || [numId];
}

async function mergeInventoryBalancesForCanonical(canonicalItemId, allMemberIds) {
  const otherIds = allMemberIds.filter((id) => Number(id) !== Number(canonicalItemId));
  if (!otherIds.length) return;

  try {
    const balCheck = await q(`SELECT to_regclass('public.inventory_balances') AS tbl`);
    if (!balCheck.rows?.[0]?.tbl) return;

    const otherBalRes = await q(
      `SELECT id, location_id, unit_id, quantity_on_hand, reorder_level
         FROM public.inventory_balances
        WHERE item_id = ANY($1::bigint[])`,
      [otherIds],
    );

    for (const row of otherBalRes.rows || []) {
      const locId = row.location_id ? Number(row.location_id) : null;
      const qty = Number(row.quantity_on_hand || 0);
      const reorder = Number(row.reorder_level || 0);

      const canonRes = locId
        ? await q(
            `SELECT id, quantity_on_hand, reorder_level
               FROM public.inventory_balances
              WHERE location_id = $1::bigint AND item_id = $2::bigint
              LIMIT 1`,
            [locId, canonicalItemId],
          )
        : await q(
            `SELECT id, quantity_on_hand, reorder_level
               FROM public.inventory_balances
              WHERE location_id IS NULL AND item_id = $1::bigint
              LIMIT 1`,
            [canonicalItemId],
          );

      if (canonRes.rows?.length) {
        const cRow = canonRes.rows[0];
        const nextQty = Math.round((Number(cRow.quantity_on_hand || 0) + qty) * 1000) / 1000;
        const nextReorder = Math.max(Number(cRow.reorder_level || 0), reorder);
        await q(
          `UPDATE public.inventory_balances
              SET quantity_on_hand = $2,
                  reorder_level = $3,
                  updated_at = now()
            WHERE id = $1`,
          [cRow.id, nextQty, nextReorder],
        );
        await q(`DELETE FROM public.inventory_balances WHERE id = $1`, [row.id]);
      } else {
        await q(
          `UPDATE public.inventory_balances
              SET item_id = $2,
                  updated_at = now()
            WHERE id = $1`,
          [row.id, canonicalItemId],
        );
      }
    }
  } catch {
    // inventory_balances may not be initialized yet
  }
}

export async function listItemEquivalenceData() {
  await ensureItemEquivalenceSchema();

  const [itemsRes, groupsRes, membersRes] = await Promise.all([
    q(
      `SELECT i.id, i.name, i.category_id, c.name AS category_name
         FROM public.items i
         JOIN public.categories c ON c.id = i.category_id
        ORDER BY LOWER(i.name) ASC, LOWER(c.name) ASC, i.id ASC`,
    ),
    q(
      `SELECT g.id, g.group_name, g.canonical_item_id, g.updated_at
         FROM public.item_equivalence_groups g
        ORDER BY LOWER(g.group_name) ASC, g.id DESC`,
    ),
    q(
      `SELECT m.group_id, m.item_id, i.name AS item_name, c.id AS category_id, c.name AS category_name
         FROM public.item_equivalence_members m
         JOIN public.items i ON i.id = m.item_id
         JOIN public.categories c ON c.id = i.category_id
        ORDER BY LOWER(c.name) ASC, LOWER(i.name) ASC`,
    ),
  ]);

  const allItems = (itemsRes.rows || []).map((r) => ({
    id: Number(r.id),
    name: r.name,
    categoryId: Number(r.category_id),
    categoryName: r.category_name,
  }));

  const groupedItemIds = new Set();
  const membersByGroup = new Map();
  for (const m of membersRes.rows || []) {
    const gid = Number(m.group_id);
    const itemId = Number(m.item_id);
    groupedItemIds.add(itemId);
    if (!membersByGroup.has(gid)) membersByGroup.set(gid, []);
    membersByGroup.get(gid).push({
      id: itemId,
      name: m.item_name,
      categoryId: Number(m.category_id),
      categoryName: m.category_name,
    });
  }

  const groups = (groupsRes.rows || []).map((g) => ({
    id: Number(g.id),
    groupName: g.group_name,
    canonicalItemId: g.canonical_item_id ? Number(g.canonical_item_id) : null,
    updatedAt: g.updated_at,
    members: membersByGroup.get(Number(g.id)) || [],
  }));

  // Auto-suggest ungrouped items that share the exact normalized name across >= 2 categories
  const byNormName = new Map();
  for (const it of allItems) {
    if (groupedItemIds.has(it.id)) continue;
    const norm = String(it.name || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    if (!norm) continue;
    if (!byNormName.has(norm)) byNormName.set(norm, []);
    byNormName.get(norm).push(it);
  }

  const suggestions = [];
  for (const [, list] of byNormName.entries()) {
    const distinctCats = new Set(list.map((x) => x.categoryId));
    if (list.length >= 2 && distinctCats.size >= 2) {
      suggestions.push({
        groupName: list[0].name,
        items: list,
      });
    }
  }

  return { groups, suggestions, items: allItems };
}

export async function saveItemEquivalenceGroup({
  groupId = null,
  groupName,
  canonicalItemId,
  itemIds = [],
  userId = null,
}) {
  await ensureItemEquivalenceSchema();
  const cleanName = String(groupName || "").trim();
  const cleanCanonical = /^\d+$/.test(String(canonicalItemId || "").trim())
    ? Number(canonicalItemId)
    : null;
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(itemIds) ? itemIds : [])
        .map((id) => (/^\d+$/.test(String(id || "").trim()) ? Number(id) : null))
        .filter(Boolean),
    ),
  );
  if (cleanCanonical && !uniqueIds.includes(cleanCanonical)) {
    uniqueIds.unshift(cleanCanonical);
  }

  if (!cleanName) {
    const err = new Error("Group name is required.");
    err.status = 400;
    throw err;
  }
  if (!cleanCanonical || uniqueIds.length < 2) {
    const err = new Error("Select a primary item and at least 2 similar items.");
    err.status = 400;
    throw err;
  }

  let targetGroupId = /^\d+$/.test(String(groupId || "").trim()) ? Number(groupId) : null;

  if (targetGroupId) {
    const upd = await q(
      `UPDATE public.item_equivalence_groups
          SET group_name = $2,
              canonical_item_id = $3,
              updated_at = now()
        WHERE id = $1
        RETURNING id`,
      [targetGroupId, cleanName, cleanCanonical],
    );
    if (!upd.rows?.length) {
      const err = new Error("Similar items group not found.");
      err.status = 404;
      throw err;
    }
    await q(`DELETE FROM public.item_equivalence_members WHERE group_id = $1`, [targetGroupId]);
  } else {
    const ins = await q(
      `INSERT INTO public.item_equivalence_groups (group_name, canonical_item_id, created_by)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [cleanName, cleanCanonical, userId],
    );
    targetGroupId = Number(ins.rows[0].id);
  }

  // Remove selected items from any previous group so each item belongs to one group
  await q(`DELETE FROM public.item_equivalence_members WHERE item_id = ANY($1::bigint[])`, [
    uniqueIds,
  ]);

  for (const id of uniqueIds) {
    await q(
      `INSERT INTO public.item_equivalence_members (group_id, item_id)
       VALUES ($1, $2)
       ON CONFLICT (item_id) DO UPDATE SET group_id = EXCLUDED.group_id`,
      [targetGroupId, id],
    );
  }

  // Clean up any empty groups left behind
  await q(
    `DELETE FROM public.item_equivalence_groups g
      WHERE NOT EXISTS (
        SELECT 1 FROM public.item_equivalence_members m WHERE m.group_id = g.id
      )`,
  );

  await mergeInventoryBalancesForCanonical(cleanCanonical, uniqueIds);

  return {
    id: targetGroupId,
    groupName: cleanName,
    canonicalItemId: cleanCanonical,
    itemIds: uniqueIds,
  };
}

export async function deleteItemEquivalenceGroup({ groupId }) {
  await ensureItemEquivalenceSchema();
  const cleanId = /^\d+$/.test(String(groupId || "").trim()) ? Number(groupId) : null;
  if (!cleanId) {
    const err = new Error("Valid group ID is required.");
    err.status = 400;
    throw err;
  }
  await q(`DELETE FROM public.item_equivalence_groups WHERE id = $1`, [cleanId]);
  return { deleted: true, id: cleanId };
}
