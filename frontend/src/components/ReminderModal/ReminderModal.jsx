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
  X,
} from "lucide-react";
import Modal from "../Modal/Modal";
import RecipeRequestAckDietModal from "../RecipeRequestAckDietModal/RecipeRequestAckDietModal";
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

import {
  buildReminderSignature,
  formatQtyUnit,
  formatReadableDate,
  formatReadableDateWithWeekday,
  getDailyReadKey,
  hasReadNoRecipeToday,
  hasReadSectionToday,
  hasSeenPinnedToday,
  markNoRecipeReadToday,
  markPinnedSeenToday,
  markSectionReadToday,
} from "./reminderModalHelpers";
import StockOutReminderModal from "./StockOutReminderModal";
import RecipeRequestAlertModal from "./RecipeRequestAlertModal";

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
  const [recipeRequestAlerts, setRecipeRequestAlerts] = useState([]);
  const [recipeAlertOpen, setRecipeAlertOpen] = useState(false);
  const dismissedRecipeReqIdsRef = useRef("");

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

  useEffect(() => {
    if (!user || !isManagerOrAdmin) {
      setRecipeRequestAlerts([]);
      setRecipeAlertOpen(false);
      dismissedRecipeReqIdsRef.current = "";
      return undefined;
    }
    let cancelled = false;
    const uid = user?.id != null ? String(user.id) : "anon";
    const notifiedKey = `sors_notified_recipe_req_ids:${uid}`;

    const readNotifiedSet = () => {
      try {
        const raw = window.localStorage.getItem(notifiedKey);
        const arr = raw ? JSON.parse(raw) : [];
        return new Set(Array.isArray(arr) ? arr.map(String) : []);
      } catch {
        return new Set();
      }
    };

    const writeNotifiedSet = (setObj) => {
      try {
        const trimmed = Array.from(setObj).slice(-200);
        window.localStorage.setItem(notifiedKey, JSON.stringify(trimmed));
      } catch {
        // ignore storage errors
      }
    };

    const checkRecipeRequests = async () => {
      try {
        const res = await api("/recipe-requests/pending-alerts", { silent: true });
        if (cancelled) return;
        const list = Array.isArray(res?.requests) ? res.requests : [];
        setRecipeRequestAlerts(list);

        if (list.length === 0) {
          setRecipeAlertOpen(false);
          dismissedRecipeReqIdsRef.current = "";
          return;
        }

        const sig = list.map((r) => String(r.id)).sort().join(",");
        if (sig && sig !== dismissedRecipeReqIdsRef.current) {
          setRecipeAlertOpen(true);
        }

        const notified = readNotifiedSet();
        const fresh = list.filter((r) => !notified.has(String(r.id)));
        if (fresh.length > 0) {
          let anyShown = false;
          for (const item of fresh.slice(0, 3)) {
            const locPart = item.locationName ? ` · ${item.locationName}` : "";
            const body = `${item.recipeName} (${item.dietTiming}, ${formatReadableDate(item.requestDate)}${locPart})`;
            const sent = await sendReminderNotification({
              title: "New Recipe Request",
              body,
              tag: `recipe-request-${item.id}`,
            });
            if (sent?.shown) {
              anyShown = true;
            }
            notified.add(String(item.id));
          }
          if (fresh.length > 3) {
            for (const item of fresh.slice(3)) {
              notified.add(String(item.id));
            }
          }
          if (anyShown || fresh.length > 0) {
            writeNotifiedSet(notified);
          }
        }
      } catch {
        // ignore polling failures
      }
    };

    void checkRecipeRequests();
    const intervalId = window.setInterval(() => {
      void checkRecipeRequests();
    }, 10 * 1000);
    const onUpdated = () => {
      dismissedRecipeReqIdsRef.current = "";
      void checkRecipeRequests();
    };
    window.addEventListener("app:recipe-requests-updated", onUpdated);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("app:recipe-requests-updated", onUpdated);
    };
  }, [user, isManagerOrAdmin]);

  const dismissRecipeAlerts = () => {
    dismissedRecipeReqIdsRef.current = recipeRequestAlerts
      .map((r) => String(r.id))
      .sort()
      .join(",");
    setRecipeAlertOpen(false);
  };

  const [ackDietModalData, setAckDietModalData] = useState(null);

  const acknowledgeRecipeAlert = async (id) => {
    try {
      const res = await api(`/recipe-requests/${id}/acknowledge`, { method: "PATCH" });
      if (res?.request) {
        setAckDietModalData({
          request: res.request,
          dietChartCheck: res.dietChartCheck || { alreadyAdded: false, upcomingMatches: [] },
        });
      }
      setRecipeRequestAlerts((prev) => {
        const next = prev.filter((r) => String(r.id) !== String(id));
        if (next.length === 0) setRecipeAlertOpen(false);
        return next;
      });
      try {
        window.dispatchEvent(new CustomEvent("app:recipe-requests-updated"));
      } catch {
        // ignore
      }
    } catch {
      // ignore
    }
  };

  const rejectRecipeAlert = async (id) => {
    try {
      await api(`/recipe-requests/${id}/reject`, {
        method: "PATCH",
        body: JSON.stringify({}),
      });
      setRecipeRequestAlerts((prev) => {
        const next = prev.filter((r) => String(r.id) !== String(id));
        if (next.length === 0) setRecipeAlertOpen(false);
        return next;
      });
      try {
        window.dispatchEvent(new CustomEvent("app:recipe-requests-updated"));
      } catch {
        // ignore
      }
    } catch {
      // ignore
    }
  };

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
    <>
      <StockOutReminderModal
        stockOutReminder={stockOutReminder}
        title={title}
        dismiss={dismiss}
        notifPerm={notifPerm}
        handleEnableNotifications={handleEnableNotifications}
        hasMissingMeals={hasMissingMeals}
        missingMeals={missingMeals}
        hasMarketingPending={hasMarketingPending}
        marketingItems={marketingItems}
        hasPinnedLowStock={hasPinnedLowStock}
        pinnedLowStockItems={pinnedLowStockItems}
        hasNoRecipe={hasNoRecipe}
        noRecipeDates={noRecipeDates}
        isManagerOrAdmin={isManagerOrAdmin}
        markSectionRead={markSectionRead}
        navigate={navigate}
      />
      <RecipeRequestAlertModal
        isManagerOrAdmin={isManagerOrAdmin}
        recipeAlertOpen={recipeAlertOpen}
        recipeRequestAlerts={recipeRequestAlerts}
        dismissRecipeAlerts={dismissRecipeAlerts}
        notifPerm={notifPerm}
        handleEnableNotifications={handleEnableNotifications}
        acknowledgeRecipeAlert={acknowledgeRecipeAlert}
        rejectRecipeAlert={rejectRecipeAlert}
      />
      <RecipeRequestAckDietModal
        open={Boolean(ackDietModalData)}
        data={ackDietModalData}
        onClose={() => setAckDietModalData(null)}
      />
    </>
  );
}
