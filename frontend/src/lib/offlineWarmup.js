/**
 * @file frontend/src/lib/offlineWarmup.js
 * @description Silently prefetches and caches categories, items, units, and item unit prices in IndexedDB for offline mode.
 * @exports warmOfflineMasterData, getCachedItemUnitPrice, getAllCachedItemUnitPrices, getCachedSurvivors
 */

import { api } from "./api";
import { getOfflineCache, setOfflineCache } from "./offlineCache";
import { todayKolkata } from "../utils/dates";
import { ALL_ITEMS_PAGE_SIZE, isPaginationEnabled } from "../hooks/usePaginationPreference";

const UNIT_PRICE_CACHE_KEY = "master:item-unit-prices";
const SURVIVORS_CACHE_KEY = "master:survivors";
let warmingPromise = null;
let lastWarmAt = 0;
const MIN_WARM_INTERVAL_MS = 5 * 60 * 1000;

export async function warmOfflineMasterData({ force = false } = {}) {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (!navigator.onLine) return;
  if (!localStorage.getItem("token")) return;

  const now = Date.now();
  if (!force && warmingPromise) return warmingPromise;
  if (!force && lastWarmAt && now - lastWarmAt < MIN_WARM_INTERVAL_MS) return;

  warmingPromise = (async () => {
    try {
      const [categories, , survivors] = await Promise.all([
        api("/meta/categories", { silent: true, silentToast: true }).catch(() => null),
        api("/meta/units", { silent: true, silentToast: true }).catch(() => null),
        api("/meta/survivors", { silent: true, silentToast: true }).catch(() => null),
      ]);

      if (Array.isArray(survivors)) {
        await setOfflineCache(SURVIVORS_CACHE_KEY, survivors);
      }

      if (!Array.isArray(categories) || !categories.length) return;

      const unitPricesByItemId = {};
      const batchSize = 4;

      for (let i = 0; i < categories.length; i += batchSize) {
        if (!navigator.onLine) break;
        const batch = categories.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map((cat) =>
            api(`/meta/items/${encodeURIComponent(cat.id)}`, {
              silent: true,
              silentToast: true,
            }).catch(() => null),
          ),
        );

        for (let j = 0; j < results.length; j += 1) {
          const items = results[j];
          const cat = batch[j];
          if (!Array.isArray(items)) continue;
          for (const item of items) {
            const unitPrice = Number(item?.latest_price_per_unit);
            unitPricesByItemId[String(item.id)] = {
              itemId: Number(item.id),
              itemName: item.name || "",
              categoryId: Number(cat.id),
              categoryName: cat.name || "",
              unitId: item.unit_id ? Number(item.unit_id) : null,
              latestTotalCost:
                item.latest_total_cost != null ? Number(item.latest_total_cost) : null,
              latestQuantity:
                item.latest_quantity != null ? Number(item.latest_quantity) : null,
              latestUnitName: item.latest_unit_name || null,
              latestPricePerUnit:
                Number.isFinite(unitPrice) && unitPrice > 0 ? unitPrice : null,
            };
          }
        }
      }

      if (Object.keys(unitPricesByItemId).length > 0) {
        await setOfflineCache(UNIT_PRICE_CACHE_KEY, unitPricesByItemId);
      }

      if (navigator.onLine) {
        const todayIso = todayKolkata();
        await Promise.all([
          api("/marketing-list", { silent: true, silentToast: true }).catch(() => null),
          api(
            `/expenses?date=${encodeURIComponent(todayIso)}&page=1&pageSize=10&search=&sortColumn=expense_date&sortDirection=desc`,
            { silent: true, silentToast: true },
          ).catch(() => null),
          ...["low_stock", "in_stock", "out_of_stock", "all"].map((tab) => {
            const pageSize = isPaginationEnabled() ? 10 : ALL_ITEMS_PAGE_SIZE;
            return api(
              `/inventory?statusTab=${tab}&page=1&pageSize=${pageSize}&sortCol=item_name&sortDir=asc`,
              { silent: true, silentToast: true },
            )
              .then(async (res) => {
                if (res && typeof res === "object") {
                  await setOfflineCache(`inventory:latest-balances:${tab}`, res);
                  if (tab === "low_stock") {
                    await setOfflineCache("inventory:latest-balances", res);
                  }
                }
                return res;
              })
              .catch(() => null);
          }),
          ...["stock_in", "stock_out", "adjustment"].map((txnType) => {
            const pageSize = isPaginationEnabled() ? 10 : ALL_ITEMS_PAGE_SIZE;
            return api(
              `/inventory?mode=transactions&txnType=${txnType}&page=1&pageSize=${pageSize}&sortCol=txn_date&sortDir=desc&txnDate=${encodeURIComponent(todayIso)}`,
              { silent: true, silentToast: true },
            )
              .then(async (res) => {
                if (res && typeof res === "object") {
                  await setOfflineCache(`inventory:latest-txns:${todayIso}:${txnType}`, res);
                }
                return res;
              })
              .catch(() => null);
          }),
          (async () => {
            const [dietRes, stockOutList] = await Promise.all([
              api(`/diet-chart?date=${encodeURIComponent(todayIso)}`, {
                silent: true,
                silentToast: true,
              }).catch(() => null),
              api(`/inventory?mode=diet-chart-stock-outs&date=${encodeURIComponent(todayIso)}`, {
                silent: true,
                silentToast: true,
              })
                .then(async (list) => {
                  if (Array.isArray(list)) {
                    await setOfflineCache(`inventory:latest-diet-chart-stock-outs:${todayIso}`, list);
                  }
                  return list;
                })
                .catch(() => []),
            ]);

            const updatedRecipeMeals = new Set();
            const updatedRecipesOnly = new Set();
            for (const s of Array.isArray(stockOutList) ? stockOutList : []) {
              const rName = String(s?.recipeName || s?.recipe_name || "").trim().toLowerCase();
              if (!rName) continue;
              const meal = String(s?.foodTiming || s?.food_timing || "").trim().toLowerCase();
              if (meal) {
                updatedRecipeMeals.add(`${rName}::${meal}`);
              } else {
                updatedRecipesOnly.add(rName);
              }
            }

            const entries = Array.isArray(dietRes?.entries)
              ? dietRes.entries
              : Array.isArray(dietRes)
                ? dietRes
                : [];
            const seen = new Set();
            const pendingTargets = [];
            for (const entry of entries) {
              const recName = String(entry?.recipeName || entry?.recipe_name || "").trim();
              if (!recName) continue;
              const recLower = recName.toLowerCase();
              const mealLower = String(entry?.meal || entry?.foodTiming || entry?.food_timing || "")
                .trim()
                .toLowerCase();
              // Cache last stock-out data for all today's diet chart recipes (including already updated)
              const locId = entry?.locationId || entry?.location_id || "";
              const key = `${recLower}::${locId}`;
              if (seen.has(key)) continue;
              seen.add(key);
              pendingTargets.push({ recName, locId });
            }

            if (pendingTargets.length > 0 && navigator.onLine) {
              await Promise.all(
                pendingTargets.flatMap(({ recName, locId }) => {
                  const recLower = recName.toLowerCase();
                  const reqs = [];
                  const qsBase = new URLSearchParams({ recipeName: recName });
                  reqs.push(
                    api(`/inventory?mode=recipe-last-stock-out&${qsBase.toString()}`, {
                      silent: true,
                      silentToast: true,
                    })
                      .then(async (lastRes) => {
                        if (lastRes && typeof lastRes === "object") {
                          await setOfflineCache(`inventory:recipe-last-stock-out:${recLower}`, lastRes);
                        }
                        return lastRes;
                      })
                      .catch(() => null),
                  );
                  reqs.push(
                    api(`/inventory?mode=recipe-planned-stock-out&${qsBase.toString()}`, {
                      silent: true,
                      silentToast: true,
                    })
                      .then(async (plannedRes) => {
                        if (plannedRes && typeof plannedRes === "object") {
                          await setOfflineCache(
                            `inventory:recipe-planned-stock-out:${recLower}`,
                            plannedRes,
                          );
                        }
                        return plannedRes;
                      })
                      .catch(() => null),
                  );
                  if (locId) {
                    const qsLoc = new URLSearchParams({
                      recipeName: recName,
                      locationId: String(locId),
                    });
                    reqs.push(
                      api(`/inventory?mode=recipe-last-stock-out&${qsLoc.toString()}`, {
                        silent: true,
                        silentToast: true,
                      })
                        .then(async (lastRes) => {
                          if (lastRes && typeof lastRes === "object") {
                            await setOfflineCache(
                              `inventory:recipe-last-stock-out:${recLower}:${locId}`,
                              lastRes,
                            );
                          }
                          return lastRes;
                        })
                        .catch(() => null),
                    );
                  }
                  return reqs;
                }),
              );
            }
            return dietRes;
          })(),
          api("/recipes", { silent: true, silentToast: true })
            .then(async (res) => {
              if (res) {
                await setOfflineCache("recipes:catalog", res);
              }
              return res;
            })
            .catch(() => null),
          api("/ingredient-mappings/skipped", { silent: true, silentToast: true }).catch(() => null),
          api("/recipe-master/preferences", { silent: true, silentToast: true }).catch(() => null),
          api("/marketing-locations", { silent: true, silentToast: true }).catch(() => null),
          api("/recipe-requests?status=all", { silent: true, silentToast: true }).catch(() => null),

        ]);
      }

      lastWarmAt = Date.now();
    } finally {
      warmingPromise = null;
    }
  })();

  return warmingPromise;
}

export async function getAllCachedItemUnitPrices() {
  const hit = await getOfflineCache(UNIT_PRICE_CACHE_KEY);
  return hit?.data && typeof hit.data === "object" ? hit.data : {};
}

export async function getCachedItemUnitPrice(itemId) {
  if (!itemId) return null;
  const all = await getAllCachedItemUnitPrices();
  return all[String(itemId)] || null;
}

export async function getCachedSurvivors() {
  const hit = await getOfflineCache(SURVIVORS_CACHE_KEY);
  return Array.isArray(hit?.data) ? hit.data : [];
}
