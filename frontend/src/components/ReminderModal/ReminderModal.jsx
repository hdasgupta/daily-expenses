/**
 * @file frontend/src/components/ReminderModal/ReminderModal.jsx
 * @description Shared React UI component for Reminder Modal.
 * @exports ReminderModal
 */

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bell,
  Calendar,
  CalendarX2,
  Check,
  Clock,
  MapPin,
  ShoppingCart,
  UtensilsCrossed,
} from "lucide-react";
import Modal from "../Modal/Modal";
import { api } from "../../lib/api";
import { fetchLocationsWithGps } from "../../lib/locationTracker";
import { normalizePermissions } from "../../lib/permissions";
import {
  buildReminderNotification,
  buildReminderTitle,
  clearReminderNotification,
  getReminderNotificationPermission,
  requestReminderNotificationPermission,
  sendReminderNotification,
} from "../../lib/reminderNotifier";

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
  const noRecipeSig = (data?.noRecipeReminder?.missingDates || []).join(",");
  return `${mealSig}::${mktSig}::${pinnedSig}::${noRecipeSig}`;
}

function getDailyReadKey(prefix, user, today) {
  const uid = user?.id != null ? String(user.id) : "anon";
  const day = String(today || "").trim();
  return day ? `${prefix}:${uid}:${day}` : "";
}

function hasReadSectionToday(prefix, user, today) {
  const key = getDailyReadKey(prefix, user, today);
  if (!key) return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function markSectionReadToday(prefix, user, today) {
  const key = getDailyReadKey(prefix, user, today);
  if (!key) return;
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // ignore storage errors
  }
}

function hasSeenPinnedToday(user, today) {
  return hasReadSectionToday("sors_pinned_seen", user, today);
}

function markPinnedSeenToday(user, today) {
  markSectionReadToday("sors_pinned_seen", user, today);
}

function hasReadNoRecipeToday(user, today) {
  return hasReadSectionToday("sors_no_recipe_read", user, today);
}

function markNoRecipeReadToday(user, today) {
  markSectionReadToday("sors_no_recipe_read", user, today);
}

function formatReadableDateWithWeekday(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return isoDate || "";
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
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

export default function ReminderModal({ user, navigate }) {
  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";
  const isAdmin = roleLower === "admin";
  const [stockOutReminder, setStockOutReminder] = useState(null);
  const [notifPerm, setNotifPerm] = useState("unsupported");
  const stockOutReminderDismissedSigRef = useRef("");
  const lastNotifiedSigRef = useRef("");
  const openReminderRef = useRef(null);
  openReminderRef.current = stockOutReminder;

  useEffect(() => {
    let active = true;
    getReminderNotificationPermission()
      .then((perm) => {
        if (active) setNotifPerm(perm);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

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
      const effectiveNoRecipe =
        Array.isArray(res?.noRecipeReminder?.missingDates) &&
        res.noRecipeReminder.missingDates.length > 0 &&
        !hasReadNoRecipeToday(user, res?.today)
          ? res.noRecipeReminder
          : null;
      const filteredRes = {
        ...res,
        pinnedLowStockReminder: effectivePinned,
        noRecipeReminder: effectiveNoRecipe,
      };
      const hasMissingMeals =
        Array.isArray(filteredRes?.missingMeals) && filteredRes.missingMeals.length > 0;
      const hasMarketingPending =
        Array.isArray(filteredRes?.marketingReminder?.items) &&
        filteredRes.marketingReminder.items.length > 0;
      const hasPinnedLowStock = Boolean(effectivePinned);
      const hasNoRecipe = Boolean(effectiveNoRecipe);

      if (
        filteredRes?.due &&
        (hasMissingMeals || hasMarketingPending || hasPinnedLowStock || hasNoRecipe)
      ) {
        const sig = buildReminderSignature(filteredRes);
        if (sig && sig !== stockOutReminderDismissedSigRef.current) {
          setStockOutReminder(filteredRes);
        }
        const notifKey = getDailyReadKey("sors_last_notified_sig", user, filteredRes?.today);
        let storedSig = lastNotifiedSigRef.current;
        if (notifKey && !storedSig) {
          try {
            storedSig = window.localStorage.getItem(notifKey) || "";
          } catch {
            storedSig = "";
          }
        }
        if (sig && sig !== storedSig) {
          const payload = buildReminderNotification(filteredRes);
          if (payload) {
            const sent = await sendReminderNotification({
              title: payload.title,
              body: payload.body,
              tag: `reminder-${filteredRes?.today || "today"}-${locId || "default"}`,
            });
            if (sent?.shown) {
              lastNotifiedSigRef.current = sig;
              if (notifKey) {
                try {
                  window.localStorage.setItem(notifKey, sig);
                } catch {
                  // ignore storage errors
                }
              }
            }
          }
        }
      } else {
        stockOutReminderDismissedSigRef.current = "";
        lastNotifiedSigRef.current = "";
        setStockOutReminder(null);
        void clearReminderNotification(`reminder-${res?.today || "today"}-${locId || "default"}`);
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
    window.addEventListener("app:reminder-schedules-updated", onSchedulesUpdated);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("app:reminder-schedules-updated", onSchedulesUpdated);
    };
  }, [user]);

  const missingMeals = stockOutReminder?.missingMeals || [];
  const marketingItems = stockOutReminder?.marketingReminder?.items || [];
  const pinnedLowStockItems = stockOutReminder?.pinnedLowStockReminder?.items || [];
  const noRecipeDates = stockOutReminder?.noRecipeReminder?.missingDates || [];
  const hasMissingMeals = missingMeals.length > 0;
  const hasMarketingPending = marketingItems.length > 0;
  const hasPinnedLowStock = pinnedLowStockItems.length > 0;
  const hasNoRecipe = noRecipeDates.length > 0;

  const dismiss = () => {
    stockOutReminderDismissedSigRef.current = buildReminderSignature(stockOutReminder);
    setStockOutReminder(null);
  };

  const markSectionRead = (sectionKey) => {
    if (!stockOutReminder) return;
    if (sectionKey === "pinned" && stockOutReminder.today) {
      markPinnedSeenToday(user, stockOutReminder.today);
    } else if (sectionKey === "noRecipe" && stockOutReminder.today) {
      markNoRecipeReadToday(user, stockOutReminder.today);
    }
    const nextReminder = {
      ...stockOutReminder,
      pinnedLowStockReminder:
        sectionKey === "pinned" ? null : stockOutReminder.pinnedLowStockReminder,
      noRecipeReminder: sectionKey === "noRecipe" ? null : stockOutReminder.noRecipeReminder,
    };
    const stillHasContent =
      (nextReminder.missingMeals?.length || 0) > 0 ||
      (nextReminder.marketingReminder?.items?.length || 0) > 0 ||
      (nextReminder.pinnedLowStockReminder?.items?.length || 0) > 0 ||
      (nextReminder.noRecipeReminder?.missingDates?.length || 0) > 0;

    if (!stillHasContent) {
      stockOutReminderDismissedSigRef.current = "";
      setStockOutReminder(null);
    } else {
      setStockOutReminder(nextReminder);
    }
  };

  const title = buildReminderTitle(stockOutReminder);

  const handleEnableNotifications = async () => {
    const nextPerm = await requestReminderNotificationPermission();
    setNotifPerm(nextPerm);
    if (nextPerm === "granted" && stockOutReminder) {
      const payload = buildReminderNotification(stockOutReminder);
      if (payload) {
        const sig = buildReminderSignature(stockOutReminder);
        const sent = await sendReminderNotification({
          title: payload.title,
          body: payload.body,
          tag: `reminder-${stockOutReminder?.today || "today"}-default`,
        });
        if (sent?.shown) {
          lastNotifiedSigRef.current = sig;
          const notifKey = getDailyReadKey("sors_last_notified_sig", user, stockOutReminder?.today);
          if (notifKey) {
            try {
              window.localStorage.setItem(notifKey, sig);
            } catch {
              // ignore storage errors
            }
          }
        }
      }
    }
  };

  return (
    <Modal
      open={Boolean(stockOutReminder)}
      title={title}
      onClose={dismiss}
      footer={
        <div
          style={{
            display: "flex",
            gap: "8px",
            alignItems: "center",
            flexWrap: "wrap",
            justifyContent: "flex-end",
            width: "100%",
          }}
        >
          {notifPerm === "default" ? (
            <button
              type="button"
              className="secondary"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                whiteSpace: "nowrap",
              }}
              onClick={handleEnableNotifications}
            >
              <Bell size={14} />
              <span>Enable alerts</span>
            </button>
          ) : null}
          <button type="button" className="primary sorm-close-btn" onClick={dismiss}>
            Got it
          </button>
        </div>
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
                    <h3>Stock Out</h3>
                    <p>Missing today&apos;s entries</p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-diet">{missingMeals.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-diet"
                    onClick={() => {
                      dismiss();
                      navigate("/diet-chart");
                    }}
                  >
                    Open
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
                      <p className="sorm-empty-note">No entries yet</p>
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
                    <h3>Marketing</h3>
                    <p>
                      Pending purchase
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
                    Open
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
                    <h3>Low Stock</h3>
                    <p>
                      Needs restock
                      {stockOutReminder.pinnedLowStockReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.pinnedLowStockReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-stock">{pinnedLowStockItems.length}</span>
                  {isManagerOrAdmin ? (
                    <button
                      type="button"
                      className="sorm-open-btn is-stock"
                      onClick={() => {
                        dismiss();
                        navigate("/inventory");
                      }}
                    >
                      Open
                    </button>
                  ) : null}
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
                        {isOut ? "Out" : "Low"}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="sorm-section-footer">
                <button
                  type="button"
                  className="sorm-read-btn is-stock"
                  aria-label="Mark Pinned Low & Out of Stock as read"
                  onClick={() => markSectionRead("pinned")}
                >
                  <Check size={14} />
                  <span>Read</span>
                </button>
              </div>
            </section>
          ) : null}

          {hasNoRecipe ? (
            <section className="sorm-section is-no-recipe">
              <header className="sorm-section-head">
                <div className="sorm-section-title">
                  <span className="sorm-icon-badge is-no-recipe">
                    <CalendarX2 size={15} />
                  </span>
                  <div>
                    <h3>No Recipes</h3>
                    <p>
                      Next 7 days
                      {stockOutReminder.noRecipeReminder?.reminderTimeLabel
                        ? ` · From ${stockOutReminder.noRecipeReminder.reminderTimeLabel}`
                        : ""}
                    </p>
                  </div>
                </div>
                <div className="sorm-section-actions">
                  <span className="sorm-count-pill is-no-recipe">{noRecipeDates.length}</span>
                  <button
                    type="button"
                    className="sorm-open-btn is-no-recipe"
                    onClick={() => {
                      dismiss();
                      navigate("/diet-chart");
                    }}
                  >
                    Open
                  </button>
                </div>
              </header>
              <div className="sorm-date-chips">
                {noRecipeDates.map((iso) => (
                  <span className="sorm-date-chip" key={iso}>
                    {formatReadableDateWithWeekday(iso)}
                  </span>
                ))}
              </div>
              <div className="sorm-section-footer">
                <button
                  type="button"
                  className="sorm-read-btn is-no-recipe"
                  aria-label="Mark No Recipes Planned as read"
                  onClick={() => markSectionRead("noRecipe")}
                >
                  <Check size={14} />
                  <span>Read</span>
                </button>
              </div>
            </section>
          ) : null}

          <div className="sorm-hint-footer">
            <Clock size={13} />
            <span>
              Edit times: <strong>Metadata → Reminder Times</strong>
            </span>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
