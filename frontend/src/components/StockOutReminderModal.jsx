import React, { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import { api } from "../lib/api";
import { fetchLocationsWithGps } from "../lib/locationTracker";
import { normalizePermissions } from "../lib/permissions";

function buildReminderSignature(data) {
  const mealSig = (data?.missingMeals || [])
    .map((m) => `${m.meal}:${m.reason || ""}:${(m.missingRecipes || []).join(",")}`)
    .join("|");
  const mktSig = (data?.marketingReminder?.items || [])
    .map((it) => `${it.id || it.itemName}:${it.quantity ?? ""}:${it.unitName || ""}`)
    .join(",");
  const pinnedSig = (data?.pinnedLowStockReminder?.items || [])
    .map((it) => `${it.id || it.itemName}:${it.status}:${it.quantityOnHand ?? ""}`)
    .join(",");
  return `${mealSig}::${mktSig}::${pinnedSig}`;
}

function getPinnedSeenKey(user, today) {
  const uid = user?.id != null ? String(user.id) : "anon";
  const day = String(today || "").trim();
  return day ? `sors_pinned_seen:${uid}:${day}` : "";
}

function hasSeenPinnedToday(user, today) {
  const key = getPinnedSeenKey(user, today);
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function markPinnedSeenToday(user, today) {
  const key = getPinnedSeenKey(user, today);
  if (!key) return;
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // ignore storage errors
  }
}

function formatMarketingItemLabel(item) {
  const name = String(item?.itemName || "").trim();
  if (!name) return "";
  const qty =
    item?.quantity != null && Number.isFinite(Number(item.quantity))
      ? Number(item.quantity)
      : null;
  const unit = String(item?.unitName || "").trim();
  if (qty != null && qty > 0) {
    return `${name} (${qty}${unit ? ` ${unit}` : ""})`;
  }
  return name;
}

function formatStockQty(qty, unitName) {
  const n = Number(qty || 0);
  const rounded = Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0;
  const unit = String(unitName || "").trim();
  return `${rounded}${unit ? ` ${unit}` : ""}`;
}

export default function StockOutReminderModal({ user, navigate }) {
  const [stockOutReminder, setStockOutReminder] = useState(null);
  const stockOutReminderDismissedSigRef = useRef("");
  const openReminderRef = useRef(null);
  openReminderRef.current = stockOutReminder;

  useEffect(() => {
    if (!user) {
      setStockOutReminder(null);
      stockOutReminderDismissedSigRef.current = "";
      return;
    }
    if (!normalizePermissions(user?.permissions).includes("add-expense")) return;
    let cancelled = false;

    const runReminderCheckForLocation = async (locId) => {
      const qs = locId ? `&locationId=${encodeURIComponent(locId)}` : "";
      const res = await api(`/inventory?mode=today-stock-out-reminder${qs}`, { silent: true });
      if (cancelled) return;
      const effectivePinned =
        Array.isArray(res?.pinnedLowStockReminder?.items) &&
        res.pinnedLowStockReminder.items.length > 0 &&
        !hasSeenPinnedToday(user, res?.today)
          ? res.pinnedLowStockReminder
          : null;
      const filteredRes = {
        ...res,
        pinnedLowStockReminder: effectivePinned,
      };
      const hasMissingMeals =
        Array.isArray(filteredRes?.missingMeals) && filteredRes.missingMeals.length > 0;
      const hasMarketingPending =
        Array.isArray(filteredRes?.marketingReminder?.items) &&
        filteredRes.marketingReminder.items.length > 0;
      const hasPinnedLowStock = Boolean(effectivePinned);

      if (filteredRes?.due && (hasMissingMeals || hasMarketingPending || hasPinnedLowStock)) {
        const sig = buildReminderSignature(filteredRes);
        if (sig && sig !== stockOutReminderDismissedSigRef.current) {
          setStockOutReminder(filteredRes);
        }
      } else {
        stockOutReminderDismissedSigRef.current = "";
        setStockOutReminder(null);
      }
    };

    const checkStockOutReminder = async () => {
      try {
        const locBundle = await fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(
          () => null,
        );
        const bestLocId = locBundle?.bestLocation?.id
          ? String(locBundle.bestLocation.id)
          : locBundle?.locations?.[0]?.id
            ? String(locBundle.locations[0].id)
            : "";
        await runReminderCheckForLocation(bestLocId);
        if (!cancelled && !locBundle?.coords) {
          fetchLocationsWithGps({ silent: true, fastInitial: false })
            .then((liveBundle) => {
              const liveLocId = liveBundle?.bestLocation?.id
                ? String(liveBundle.bestLocation.id)
                : "";
              if (!cancelled && liveLocId && liveLocId !== bestLocId) {
                return runReminderCheckForLocation(liveLocId);
              }
              return undefined;
            })
            .catch(() => {});
        }
      } catch {
        // ignore reminder check failures
      }
    };

    void checkStockOutReminder();
    const intervalId = window.setInterval(() => {
      void checkStockOutReminder();
    }, 60 * 1000);
    const onSchedulesUpdated = () => {
      stockOutReminderDismissedSigRef.current = "";
      void checkStockOutReminder();
    };
    const onBeforeUnload = () => {
      const current = openReminderRef.current;
      if (current?.pinnedLowStockReminder?.items?.length && current?.today) {
        markPinnedSeenToday(user, current.today);
      }
    };
    window.addEventListener("app:reminder-schedules-updated", onSchedulesUpdated);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("app:reminder-schedules-updated", onSchedulesUpdated);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [user]);

  const missingMeals = stockOutReminder?.missingMeals || [];
  const marketingItems = stockOutReminder?.marketingReminder?.items || [];
  const pinnedLowStockItems = stockOutReminder?.pinnedLowStockReminder?.items || [];
  const hasMissingMeals = missingMeals.length > 0;
  const hasMarketingPending = marketingItems.length > 0;
  const hasPinnedLowStock = pinnedLowStockItems.length > 0;

  const dismiss = () => {
    if (hasPinnedLowStock && stockOutReminder?.today) {
      markPinnedSeenToday(user, stockOutReminder.today);
    }
    stockOutReminderDismissedSigRef.current = buildReminderSignature(stockOutReminder);
    setStockOutReminder(null);
  };

  const activeCategoryCount =
    (hasMissingMeals ? 1 : 0) + (hasMarketingPending ? 1 : 0) + (hasPinnedLowStock ? 1 : 0);

  const title =
    activeCategoryCount > 1
      ? hasMissingMeals && hasMarketingPending && !hasPinnedLowStock
        ? "Today's Stock Out & Marketing Reminder"
        : "Today's Reminders"
      : hasMarketingPending
        ? "Today's Unpurchased Marketing List Reminder"
        : hasPinnedLowStock
          ? "Pinned Low & Out of Stock Reminder"
          : "Today's Diet Chart Stock Out Reminder";

  return (
    <Modal
      open={Boolean(stockOutReminder)}
      title={title}
      onClose={dismiss}
      footer={
        <>
          <button type="button" className="secondary" onClick={dismiss}>
            Close
          </button>
          {hasPinnedLowStock ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                dismiss();
                navigate("/inventory");
              }}
            >
              Open Inventory
            </button>
          ) : null}
          {hasMarketingPending ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                dismiss();
                navigate("/marketing-list");
              }}
            >
              Open Marketing List
            </button>
          ) : null}
          {hasMissingMeals ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                dismiss();
                navigate("/food-chart");
              }}
            >
              Open Diet Chart
            </button>
          ) : null}
        </>
      }
    >
      {stockOutReminder ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {hasMissingMeals ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p style={{ margin: 0 }}>
                Today&apos;s Diet Chart recipes
                {stockOutReminder.locationName ? ` for ${stockOutReminder.locationName}` : ""} are
                missing stock-out information:
              </p>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                {missingMeals.map((item) => (
                  <li key={item.meal}>
                    <strong>
                      {item.meal}
                      {item.reminderTimeLabel ? ` (from ${item.reminderTimeLabel})` : ""}:
                    </strong>{" "}
                    {item.missingRecipes?.length
                      ? `Missing stock out for ${item.missingRecipes.join(", ")}`
                      : "No recipes or stock-out data recorded yet"}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {hasMarketingPending ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p style={{ margin: 0 }}>
                Unpurchased Marketing List items for today
                {stockOutReminder.locationName ? ` (${stockOutReminder.locationName})` : ""}
                {stockOutReminder.marketingReminder?.reminderTimeLabel
                  ? ` (from ${stockOutReminder.marketingReminder.reminderTimeLabel})`
                  : ""}
                :
              </p>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {marketingItems.map((item, idx) => (
                  <li key={item.id || `${item.itemName}-${idx}`}>
                    {formatMarketingItemLabel(item)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {hasPinnedLowStock ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <p style={{ margin: 0 }}>
                Pinned inventory items that are low or out of stock
                {stockOutReminder.locationName ? ` (${stockOutReminder.locationName})` : ""}
                {stockOutReminder.pinnedLowStockReminder?.reminderTimeLabel
                  ? ` (from ${stockOutReminder.pinnedLowStockReminder.reminderTimeLabel})`
                  : ""}
                :
              </p>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: 18,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {pinnedLowStockItems.map((item, idx) => {
                  const isOut = item.status === "out_of_stock";
                  return (
                    <li key={item.id || `${item.itemName}-${idx}`}>
                      <strong>{item.itemName}</strong>{" "}
                      <span
                        style={{
                          fontWeight: 600,
                          color: isOut ? "#ef4444" : "#f59e0b",
                        }}
                      >
                        ({isOut ? "Out of Stock" : "Low Stock"})
                      </span>{" "}
                      — {formatStockQty(item.quantityOnHand, item.unitName)}
                      {item.reorderLevel > 0
                        ? ` / Reorder at ${formatStockQty(item.reorderLevel, item.unitName)}`
                        : ""}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
            Reminder times can be customized per location under Metadata → Reminder Times.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
