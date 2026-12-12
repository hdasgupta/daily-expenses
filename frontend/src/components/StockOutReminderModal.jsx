import React, { useEffect, useRef, useState } from "react";
import Modal from "./Modal";
import { api } from "../lib/api";
import { fetchLocationsWithGps } from "../lib/locationTracker";
import { normalizePermissions } from "../lib/permissions";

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
    const getReminderSignature = (data) =>
      (data?.missingMeals || [])
        .map((m) => `${m.meal}:${m.reason || ""}:${(m.missingRecipes || []).join(",")}`)
        .join("|");

    const runReminderCheckForLocation = async (locId) => {
      const qs = locId ? `&locationId=${encodeURIComponent(locId)}` : "";
      const res = await api(`/inventory?mode=today-stock-out-reminder${qs}`, { silent: true });
      if (cancelled) return;
      if (res?.due && Array.isArray(res?.missingMeals) && res.missingMeals.length > 0) {
        const sig = getReminderSignature(res);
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
        const locBundle = await fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => null);
        const bestLocId = locBundle?.bestLocation?.id
          ? String(locBundle.bestLocation.id)
          : locBundle?.locations?.[0]?.id
            ? String(locBundle.locations[0].id)
            : "";
        await runReminderCheckForLocation(bestLocId);
        if (!cancelled && !locBundle?.coords) {
          fetchLocationsWithGps({ silent: true, fastInitial: false })
            .then((liveBundle) => {
              const liveLocId = liveBundle?.bestLocation?.id ? String(liveBundle.bestLocation.id) : "";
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

  return (
      <Modal
        open={Boolean(stockOutReminder)}
        title="Today's Diet Chart Stock Out Reminder"
        onClose={() => {
          stockOutReminderDismissedSigRef.current = (stockOutReminder?.missingMeals || [])
            .map((m) => `${m.meal}:${m.reason || ""}:${(m.missingRecipes || []).join(",")}`)
            .join("|");
          setStockOutReminder(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                stockOutReminderDismissedSigRef.current = (stockOutReminder?.missingMeals || [])
                  .map((m) => `${m.meal}:${m.reason || ""}:${(m.missingRecipes || []).join(",")}`)
                  .join("|");
                setStockOutReminder(null);
              }}
            >
              Close
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                stockOutReminderDismissedSigRef.current = (stockOutReminder?.missingMeals || [])
                  .map((m) => `${m.meal}:${m.reason || ""}:${(m.missingRecipes || []).join(",")}`)
                  .join("|");
                setStockOutReminder(null);
                navigate("/food-chart");
              }}
            >
              Open Diet Chart
            </button>
          </>
        }
      >
        {stockOutReminder ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <p style={{ margin: 0 }}>
              Today&apos;s Diet Chart recipes
              {stockOutReminder.locationName ? ` for ${stockOutReminder.locationName}` : ""} are
              missing stock-out information:
            </p>
            <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
              {(stockOutReminder.missingMeals || []).map((item) => (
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
            <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
              Reminder times can be customized per location under Metadata → Reminder Times.
            </p>
          </div>
        ) : null}
      </Modal>
  );
}
