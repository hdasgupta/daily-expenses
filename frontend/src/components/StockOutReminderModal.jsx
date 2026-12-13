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
  return `${mealSig}::${mktSig}`;
}

function formatMarketingItemLabel(item) {
  const name = String(item?.itemName || "").trim();
  if (!name) return "";
  const qty = item?.quantity != null && Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : null;
  const unit = String(item?.unitName || "").trim();
  if (qty != null && qty > 0) {
    return `${name} (${qty}${unit ? ` ${unit}` : ""})`;
  }
  return name;
}

export default function StockOutReminderModal({ user, navigate }) {
  const [stockOutReminder, setStockOutReminder] = useState(null);
  const stockOutReminderDismissedSigRef = useRef("");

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
      const hasMissingMeals = Array.isArray(res?.missingMeals) && res.missingMeals.length > 0;
      const hasMarketingPending =
        Array.isArray(res?.marketingReminder?.items) && res.marketingReminder.items.length > 0;
      if (res?.due && (hasMissingMeals || hasMarketingPending)) {
        const sig = buildReminderSignature(res);
        if (sig && sig !== stockOutReminderDismissedSigRef.current) {
          setStockOutReminder(res);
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
    window.addEventListener("app:reminder-schedules-updated", onSchedulesUpdated);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener("app:reminder-schedules-updated", onSchedulesUpdated);
    };
  }, [user]);

  const missingMeals = stockOutReminder?.missingMeals || [];
  const marketingItems = stockOutReminder?.marketingReminder?.items || [];
  const hasMissingMeals = missingMeals.length > 0;
  const hasMarketingPending = marketingItems.length > 0;

  const dismiss = () => {
    stockOutReminderDismissedSigRef.current = buildReminderSignature(stockOutReminder);
    setStockOutReminder(null);
  };

  const title =
    hasMissingMeals && hasMarketingPending
      ? "Today's Stock Out & Marketing Reminder"
      : hasMarketingPending
        ? "Today's Unpurchased Marketing List Reminder"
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

          <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
            Reminder times can be customized per location under Metadata → Reminder Times.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
