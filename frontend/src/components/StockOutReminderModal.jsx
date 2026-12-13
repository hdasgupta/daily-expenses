import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  Clock,
  MapPin,
  ShoppingCart,
  UtensilsCrossed,
} from "lucide-react";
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

function formatQtyUnit(qty, unitName) {
  if (qty == null || qty === "") return "";
  const n = Number(qty);
  if (!Number.isFinite(n)) return "";
  const rounded = Math.round(n * 1000) / 1000;
  const unit = String(unitName || "").trim();
  return `${rounded}${unit ? ` ${unit}` : ""}`;
}

function formatReadableDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return isoDate || "Today";
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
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
        <button type="button" className="primary sorm-close-btn" onClick={dismiss}>
          Got it
        </button>
      }
    >
      {stockOutReminder ? (
        <div className="sorm-container">
          <div className="sorm-meta-bar">
            {stockOutReminder.locationName ? (
              <span className="sorm-meta-pill">
                <MapPin size={13} />
                <span>{stockOutReminder.locationName}</span>
              </span>
            ) : null}
            <span className="sorm-meta-pill">
              <Calendar size={13} />
              <span>{formatReadableDate(stockOutReminder.today)}</span>
            </span>
          </div>

          {hasMissingMeals ? (
            <section className="sorm-section is-diet">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-diet">
                    <UtensilsCrossed size={15} />
                  </span>
                  <div>
                    <h3>Diet Chart Stock Out Pending</h3>
                    <p>Planned recipes missing today&apos;s stock-out entry</p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-diet">{missingMeals.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-diet"
                    onClick={() => {
                      dismiss();
                      navigate("/food-chart");
                    }}
                  >
                    <span>Open</span>
                    <ArrowUpRight size={13} />
                  </button>
                </div>
              </header>
              <div className="sorm-list">
                {missingMeals.map((item) => (
                  <div className="sorm-meal-card" key={item.meal}>
                    <div className="sorm-meal-card-top">
                      <span className="sorm-meal-tag">{item.meal}</span>
                      {item.reminderTimeLabel ? (
                        <span className="sorm-time-chip">From {item.reminderTimeLabel}</span>
                      ) : null}
                    </div>
                    {item.missingRecipes?.length ? (
                      <div className="sorm-recipe-chips">
                        {item.missingRecipes.map((recName, idx) => (
                          <span className="sorm-recipe-chip" key={`${item.meal}-${recName}-${idx}`}>
                            {recName}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="sorm-empty-note">No recipes or stock-out data recorded yet</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {hasMarketingPending ? (
            <section className="sorm-section is-marketing">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-marketing">
                    <ShoppingCart size={15} />
                  </span>
                  <div>
                    <h3>Unpurchased Marketing List</h3>
                    <p>
                      Today&apos;s items still pending purchase
                      {stockOutReminder.marketingReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.marketingReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-marketing">{marketingItems.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-marketing"
                    onClick={() => {
                      dismiss();
                      navigate("/marketing-list");
                    }}
                  >
                    <span>Open</span>
                    <ArrowUpRight size={13} />
                  </button>
                </div>
              </header>
              <div className="sorm-list">
                {marketingItems.map((item, idx) => {
                  const qtyLabel = formatQtyUnit(item.quantity, item.unitName);
                  return (
                    <div className="sorm-item-row" key={item.id || `${item.itemName}-${idx}`}>
                      <span className="sorm-item-name">{item.itemName}</span>
                      {qtyLabel ? (
                        <span className="sorm-qty-pill">{qtyLabel}</span>
                      ) : (
                        <span className="sorm-status-pill is-pending">Pending</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {hasPinnedLowStock ? (
            <section className="sorm-section is-stock">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-stock">
                    <AlertTriangle size={15} />
                  </span>
                  <div>
                    <h3>Pinned Low &amp; Out of Stock</h3>
                    <p>
                      Priority inventory items needing restock
                      {stockOutReminder.pinnedLowStockReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.pinnedLowStockReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-stock">{pinnedLowStockItems.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-stock"
                    onClick={() => {
                      dismiss();
                      navigate("/inventory");
                    }}
                  >
                    <span>Open</span>
                    <ArrowUpRight size={13} />
                  </button>
                </div>
              </header>
              <div className="sorm-list">
                {pinnedLowStockItems.map((item, idx) => {
                  const isOut = item.status === "out_of_stock";
                  return (
                    <div className="sorm-item-row" key={item.id || `${item.itemName}-${idx}`}>
                      <div className="sorm-item-main">
                        <span className="sorm-item-name">{item.itemName}</span>
                        <span className="sorm-item-sub">
                          On hand: {formatQtyUnit(item.quantityOnHand, item.unitName) || "0"}
                          {item.reorderLevel > 0
                            ? ` · Reorder at ${formatQtyUnit(item.reorderLevel, item.unitName)}`
                            : ""}
                        </span>
                      </div>
                      <span className={`sorm-status-pill ${isOut ? "is-out" : "is-low"}`}>
                        {isOut ? "Out of Stock" : "Low Stock"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <div className="sorm-hint-footer">
            <Clock size={13} />
            <span>
              Customize reminder times per location under <strong>Metadata → Reminder Times</strong>.
            </span>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
