/**
 * @file frontend/src/pages/RecipeRequest/RecipeRequest.jsx
 * @description Page for requesting a recipe for a specific date, location, and diet timing (accessible to guests, managers, and admins).
 * @exports RecipeRequest
 */

import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  Send,
  Trash2,
  Utensils,
  XCircle,
} from "lucide-react";
import ConfirmDialog from "../../components/ConfirmDialog/ConfirmDialog";
import Modal from "../../components/Modal/Modal";
import {
  fetchLocationsWithGps,
  formatLocationOptionLabel,
  getCurrentGpsPosition,
  pickBestLocation,
} from "../../lib/locationTracker";
import RecipeRequestAckDietModal from "../../components/RecipeRequestAckDietModal/RecipeRequestAckDietModal";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import { api, showToast } from "../../lib/api";
import { OFFLINE_QUEUE_EVENT, listOfflineJobs, removeOfflineJobWithDependents } from "../../lib/offlineJobQueue";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import { getOfflineCache, setOfflineCache } from "../../lib/offlineCache";
import "./recipeRequest.css";

const DIET_TIMINGS = ["Breakfast", "Lunch", "Evening Snacks", "Dinner"];

function todayIsoKolkata() {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatDisplayDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return iso || "";
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatTimestamp(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(ts);
  }
}

export default function RecipeRequest({ user }) {
  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";

  const [locations, setLocations] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [requests, setRequests] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const isOffline = useOfflineStatus();
  const [statusFilter, setStatusFilter] = useState("all");
  const [offlineJobs, setOfflineJobs] = useState([]);

  const refreshOfflineJobs = useCallback(async () => {
    const jobs = await listOfflineJobs();
    const creates = jobs.filter((job) => {
      const clean = String(job?.path || "").split("?")[0].toLowerCase();
      return job.method === "POST" && clean === "/recipe-requests";
    });
    setOfflineJobs(creates);
  }, []);

  // Form state
  const minRequestDate = todayIsoKolkata();
  const [requestDate, setRequestDate] = useState(() => todayIsoKolkata());
  const [locationId, setLocationId] = useState("");
  const userPickedLocationRef = useRef(false);
  const [dietTiming, setDietTiming] = useState("Lunch");
  const [sourceMode, setSourceMode] = useState("master"); // "master" | "free"
  const [recipeSearch, setRecipeSearch] = useState("");
  const [selectedRecipeId, setSelectedRecipeId] = useState("");
  const [freeRecipeName, setFreeRecipeName] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");

  const loadLocationsAndRecipes = useCallback(async () => {
    const extractRecipes = (raw) => {
      if (Array.isArray(raw?.recipes)) return raw.recipes;
      if (Array.isArray(raw)) return raw;
      return [];
    };

    const readCachedRecipes = async () => {
      try {
        const ssRaw = sessionStorage.getItem("recipe-master:recipes-cache:v1");
        if (ssRaw) {
          const parsed = JSON.parse(ssRaw);
          const list = extractRecipes(parsed);
          if (list.length) return list;
        }
      } catch {
        // ignore
      }
      try {
        const lsRaw = localStorage.getItem("recipe-request:recipes-cache:v1");
        if (lsRaw) {
          const parsed = JSON.parse(lsRaw);
          const list = extractRecipes(parsed);
          if (list.length) return list;
        }
      } catch {
        // ignore
      }
      try {
        const hit = await getOfflineCache("recipes:catalog");
        const list = extractRecipes(hit?.data);
        if (list.length) return list;
      } catch {
        // ignore
      }
      return [];
    };

    const cachedRecipes = await readCachedRecipes();
    if (cachedRecipes.length) {
      setRecipes((prev) => (prev.length ? prev : cachedRecipes));
    }

    try {
      const [gpsLocRes, recRes] = await Promise.all([
        fetchLocationsWithGps({ silent: true, fastInitial: true }).catch(() => null),
        api("/recipes", { silent: true }).catch(() => null),
      ]);
      const locList = Array.isArray(gpsLocRes?.locations) ? gpsLocRes.locations : [];
      setLocations(locList);
      const initialBestId =
        gpsLocRes?.bestLocation?.id != null
          ? String(gpsLocRes.bestLocation.id)
          : locList[0]?.id != null
            ? String(locList[0].id)
            : "";
      if (initialBestId) {
        setLocationId((prev) => (userPickedLocationRef.current && prev ? prev : initialBestId));
      }

      // Refresh with live GPS coordinates in the background to auto-select the nearest location
      if (locList.length > 0) {
        getCurrentGpsPosition({ timeout: 5000 })
          .then((liveCoords) => {
            if (!liveCoords) return;
            const { bestLocation, locations: enriched } = pickBestLocation(locList, liveCoords);
            setLocations(enriched);
            if (!userPickedLocationRef.current && bestLocation?.id != null) {
              setLocationId(String(bestLocation.id));
            }
          })
          .catch(() => {});
      }

      const recList = extractRecipes(recRes);
      if (recList.length) {
        setRecipes(recList);
        try {
          localStorage.setItem("recipe-request:recipes-cache:v1", JSON.stringify(recList));
        } catch {
          // ignore
        }
        try {
          void setOfflineCache("recipes:catalog", recList);
        } catch {
          // ignore
        }
      } else if (cachedRecipes.length) {
        setRecipes(cachedRecipes);
      }
    } catch {
      if (cachedRecipes.length) {
        setRecipes(cachedRecipes);
      }
    }
  }, []);

  const loadRequests = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api(`/recipe-requests?status=${encodeURIComponent(statusFilter)}`, {
        silent: true,
      });
      setRequests(Array.isArray(res?.requests) ? res.requests : []);
      setPendingCount(Number(res?.pendingCount || 0));
    } catch (err) {
      showToast("error", err?.message || "Failed to load recipe requests.");
    } finally {
      setLoadingList(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadLocationsAndRecipes();
  }, [loadLocationsAndRecipes]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  useEffect(() => {
    void refreshOfflineJobs();
    const onQueueChange = () => {
      void refreshOfflineJobs();
      void loadRequests();
    };
    const onOnlineRefresh = () => {
      void loadRequests();
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnlineRefresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnlineRefresh);
    };
  }, [refreshOfflineJobs, loadRequests]);

  useEffect(() => {
    if (!isOffline) return;
    const todayIso = todayIsoKolkata();
    setRequestDate((prev) => (prev === todayIso ? prev : todayIso));
  }, [isOffline]);

  useEffect(() => {
    const onUpdated = () => {
      void loadRequests();
    };
    window.addEventListener("app:recipe-requests-updated", onUpdated);
    return () => window.removeEventListener("app:recipe-requests-updated", onUpdated);
  }, [loadRequests]);

  const filteredRecipes = useMemo(() => {
    const term = recipeSearch.trim().toLowerCase();
    const list = recipes.filter((r) => {
      if (!r) return false;
      if (!term) return true;
      const name = String(r.name || "").toLowerCase();
      const cat = String(r.category || r.type || "").toLowerCase();
      return name.includes(term) || cat.includes(term);
    });
    return list.slice(0, 120);
  }, [recipes, recipeSearch]);

  const selectedRecipe = useMemo(() => {
    if (!selectedRecipeId) return null;
    return recipes.find((r) => String(r.id) === String(selectedRecipeId)) || null;
  }, [recipes, selectedRecipeId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    const currentMinDate = todayIsoKolkata();
    if (!requestDate) {
      setFormError("Please select a date.");
      return;
    }
    if (requestDate < currentMinDate) {
      setRequestDate(currentMinDate);
      setFormError("Past dates cannot be selected. Please choose today or a future date.");
      return;
    }
    if (!locationId) {
      setFormError("Please select a location.");
      return;
    }
    if (!dietTiming) {
      setFormError("Please select a diet timing.");
      return;
    }

    const recipeName =
      sourceMode === "master" ? String(selectedRecipe?.name || "").trim() : freeRecipeName.trim();
    if (!recipeName) {
      setFormError(
        sourceMode === "master"
          ? "Please select a recipe from Recipe Master."
          : "Please enter a recipe name.",
      );
      return;
    }

    const locObj = locations.find((l) => String(l.id) === String(locationId));
    setSubmitting(true);
    try {
      await api("/recipe-requests", {
        method: "POST",
        body: JSON.stringify({
          requestDate,
          locationId,
          locationName: locObj?.name || "",
          dietTiming,
          recipeId: sourceMode === "master" ? String(selectedRecipe?.id || "") : null,
          recipeName,
          notes: notes.trim(),
        }),
      });
      showToast("success", "Recipe request submitted! Admins and managers have been notified.");
      setSelectedRecipeId("");
      setRecipeSearch("");
      setFreeRecipeName("");
      setNotes("");
      try {
        window.dispatchEvent(new CustomEvent("app:recipe-requests-updated"));
      } catch {
        // ignore
      }
      await refreshOfflineJobs();
      await loadRequests();
    } catch (err) {
      setFormError(err?.message || "Could not submit recipe request.");
    } finally {
      setSubmitting(false);
    }
  };

  const confirmReject = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (!rejectTarget?.id) return;
    setRejecting(true);
    try {
      await api(`/recipe-requests/${rejectTarget.id}/reject`, {
        method: "PATCH",
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      showToast("success", "Recipe request rejected.");
      setRejectTarget(null);
      setRejectReason("");
      try {
        window.dispatchEvent(new CustomEvent("app:recipe-requests-updated"));
      } catch {
        // ignore
      }
      await loadRequests();
    } catch (err) {
      showToast("error", err?.message || "Failed to reject request.");
    } finally {
      setRejecting(false);
    }
  };

  const [ackDietModalData, setAckDietModalData] = useState(null);

  const handleAcknowledge = async (id) => {
    try {
      const res = await api(`/recipe-requests/${id}/acknowledge`, { method: "PATCH" });
      showToast("success", "Recipe request marked as acknowledged.");
      if (res?.request) {
        setAckDietModalData({
          request: res.request,
          dietChartCheck: res.dietChartCheck || { alreadyAdded: false, upcomingMatches: [] },
        });
      }
      try {
        window.dispatchEvent(new CustomEvent("app:recipe-requests-updated"));
      } catch {
        // ignore
      }
      await loadRequests();
    } catch (err) {
      showToast("error", err?.message || "Failed to acknowledge request.");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget?.id) return;
    setDeleting(true);
    try {
      if (deleteTarget.isOffline && deleteTarget.offlineJobId) {
        await removeOfflineJobWithDependents(deleteTarget.offlineJobId);
        await refreshOfflineJobs();
        showToast("success", "Offline recipe request removed from queue.");
      } else {
        await api(`/recipe-requests/${deleteTarget.id}`, { method: "DELETE" });
        showToast("success", "Recipe request removed.");
      }
      setDeleteTarget(null);
      try {
        window.dispatchEvent(new CustomEvent("app:recipe-requests-updated"));
      } catch {
        // ignore
      }
      await loadRequests();
    } catch (err) {
      showToast("error", err?.message || "Failed to delete request.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page recipe-request-page">
      <section className="card recipe-request-card">
        <div className="recipe-request-header">
          <div className="recipe-request-title-wrap">
            <Utensils size={20} className="recipe-request-icon" />
            <div>
              <h2>Request a Recipe</h2>
              <p className="recipe-request-subtitle">
                Pick a date, location, and diet timing, then choose a recipe from Recipe Master or
                type a custom recipe name. Admins and managers are notified immediately.
              </p>
            </div>
          </div>
        </div>

        <form className="recipe-request-form" onSubmit={handleSubmit}>
          <div className="recipe-request-grid">
            <label>
              <span>
                Date <RequiredStar />
              </span>
              <input
                type="date"
                required
                min={minRequestDate}
                disabled={isOffline}
                value={
                  isOffline
                    ? minRequestDate
                    : requestDate && requestDate < minRequestDate
                      ? minRequestDate
                      : requestDate
                }
                onChange={(e) => {
                  if (isOffline) return;
                  const nextDate = e.target.value;
                  const currentMin = todayIsoKolkata();
                  if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate) && nextDate < currentMin) {
                    setRequestDate(currentMin);
                    setFormError("Past dates cannot be selected. Please choose today or a future date.");
                    return;
                  }
                  setFormError((prev) =>
                    prev.startsWith("Past dates cannot be selected") ? "" : prev,
                  );
                  setRequestDate(nextDate);
                }}
              />
            </label>

            <label>
              <span>
                Location <RequiredStar />
              </span>
              <select
                required
                value={locationId}
                onChange={(e) => {
                  userPickedLocationRef.current = true;
                  setLocationId(e.target.value);
                }}
              >
                <option value="">Select location</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={String(loc.id)}>
                    {formatLocationOptionLabel(loc)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>
                Diet Timing <RequiredStar />
              </span>
              <select
                required
                value={dietTiming}
                onChange={(e) => setDietTiming(e.target.value)}
              >
                {DIET_TIMINGS.map((timing) => (
                  <option key={timing} value={timing}>
                    {timing}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="recipe-request-source-wrap">
            <span className="recipe-request-label">
              Recipe Name <RequiredStar />
            </span>
            <div className="settings-segmented recipe-request-mode" role="group" aria-label="Recipe source">
              <button
                type="button"
                className={sourceMode === "master" ? "active" : ""}
                onClick={() => setSourceMode("master")}
                aria-pressed={sourceMode === "master"}
              >
                Select from Recipe Master
              </button>
              <button
                type="button"
                className={sourceMode === "free" ? "active" : ""}
                onClick={() => setSourceMode("free")}
                aria-pressed={sourceMode === "free"}
              >
                Enter Free Text
              </button>
            </div>
          </div>

          {sourceMode === "master" ? (
            <div className="recipe-request-master-picker">
              <div className="recipe-request-search-box">
                <Search size={15} />
                <input
                  type="text"
                  placeholder="Search Recipe Master by name..."
                  value={recipeSearch}
                  onChange={(e) => setRecipeSearch(e.target.value)}
                />
              </div>
              <select
                value={selectedRecipeId}
                onChange={(e) => setSelectedRecipeId(e.target.value)}
                required
              >
                <option value="">
                  {recipes.length
                    ? `Select a recipe (${filteredRecipes.length} shown)`
                    : "Loading recipes..."}
                </option>
                {filteredRecipes.map((r) => (
                  <option key={String(r.id)} value={String(r.id)}>
                    {r.name}
                    {r.meal ? ` (${r.meal})` : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <label>
              <input
                type="text"
                required
                placeholder="Type the recipe name you want to request..."
                value={freeRecipeName}
                onChange={(e) => setFreeRecipeName(e.target.value)}
                maxLength={160}
              />
            </label>
          )}

          <label>
            <span>Notes (optional)</span>
            <textarea
              rows={2}
              placeholder="Any dietary preference, spice level, or serving notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={400}
            />
          </label>

          {formError ? <div className="recipe-request-error">{formError}</div> : null}

          <div className="recipe-request-actions">
            <button type="submit" className="primary" disabled={submitting}>
              <Send size={15} />
              <span>{submitting ? "Submitting…" : "Submit Recipe Request"}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="card recipe-request-card">
        <div className="recipe-request-list-header">
          <div>
            <h3>{isManagerOrAdmin ? "All Recipe Requests" : "My Recipe Requests"}</h3>
            <span className="recipe-request-count">
              {pendingCount} pending
            </span>
          </div>
          <div className="settings-segmented" role="group" aria-label="Filter status">
            {["all", "pending", "acknowledged", "rejected"].map((st) => (
              <button
                key={st}
                type="button"
                className={statusFilter === st ? "active" : ""}
                onClick={() => setStatusFilter(st)}
              >
                {st === "all" ? "All" : st === "pending" ? "Pending" : st === "acknowledged" ? "Acknowledged" : "Rejected"}
              </button>
            ))}
          </div>
        </div>

        {(() => {
          const todayIso = todayIsoKolkata();
          const offlineRows = offlineJobs
            .map((job) => {
              let payload = null;
              try {
                payload = job.body ? JSON.parse(job.body) : null;
              } catch {
                payload = null;
              }
              if (!payload) return null;
              const reqDate = String(payload.requestDate || todayIso).slice(0, 10);
              if (isOffline && reqDate !== todayIso) return null;
              return {
                id: job.tempId || `offline:${job.id}`,
                offlineJobId: job.id,
                isOffline: true,
                offlineStatus: job.status || "pending",
                offlineError: job.lastError || null,
                status: "pending",
                source: payload.recipeId ? "recipe_master" : "custom",
                requestDate: reqDate,
                dietTiming: payload.dietTiming || "Lunch",
                locationName: payload.locationName || "",
                recipeName: payload.recipeName || "Recipe request",
                notes: payload.notes || "",
                requestedByName: user?.fullName || user?.name || "",
                createdAt: job.createdAt || Date.now(),
              };
            })
            .filter(Boolean)
            .filter((row) => statusFilter === "all" || row.status === statusFilter);
          const mergedRequests = [...offlineRows, ...requests];

          if (loadingList && mergedRequests.length === 0) {
            return <p className="recipe-request-empty">Loading recipe requests…</p>;
          }
          if (mergedRequests.length === 0) {
            return <p className="recipe-request-empty">No recipe requests found.</p>;
          }
          return (
            <div className="recipe-request-list">
              {mergedRequests.map((item) => {
              const isPending = item.status === "pending";
              const isRejected = item.status === "rejected";
              const canDelete = isManagerOrAdmin || isPending || isRejected;
              const statusClass = isPending ? "is-pending" : isRejected ? "is-rejected" : "is-ack";
              return (
                <article
                  key={item.id}
                  className={`recipe-request-item ${statusClass}`}
                >
                  <div className="recipe-request-item-main">
                    <div className="recipe-request-item-top">
                      <strong>{item.recipeName}</strong>
                      <span className={`recipe-request-badge ${statusClass}`}>
                        {isPending ? (
                          <Clock size={12} />
                        ) : isRejected ? (
                          <XCircle size={12} />
                        ) : (
                          <CheckCircle2 size={12} />
                        )}
                        {isPending ? "Pending" : isRejected ? "Rejected" : "Acknowledged"}
                      </span>
                      <span className="recipe-request-source-tag">
                        {item.source === "recipe_master" ? "Recipe Master" : "Custom"}
                      </span>
                      {item.isOffline ? (
                        <span
                          className={`offline-data-badge status-${item.offlineStatus || "pending"}`}
                          title={
                            item.offlineStatus === "failed"
                              ? `Sync failed: ${item.offlineError || "Unknown error"}`
                              : "Added offline — will sync automatically when back online"
                          }
                        >
                          {item.offlineStatus === "failed" ? "Offline · Failed" : "Offline"}
                        </span>
                      ) : null}
                    </div>
                    <div className="recipe-request-meta">
                      <span>{formatDisplayDate(item.requestDate)}</span>
                      <span>• {item.dietTiming}</span>
                      {item.locationName ? (
                        <span className="recipe-request-loc">
                          <MapPin size={12} /> {item.locationName}
                        </span>
                      ) : null}
                      {isManagerOrAdmin && item.requestedByName ? (
                        <span>• By {item.requestedByName}</span>
                      ) : null}
                      {item.createdAt ? <span>• {formatTimestamp(item.createdAt)}</span> : null}
                    </div>
                    {item.notes ? <p className="recipe-request-notes">{item.notes}</p> : null}
                    {isRejected && item.rejectionReason ? (
                      <p className="recipe-request-reject-reason">
                        Reason: {item.rejectionReason}
                      </p>
                    ) : null}
                  </div>
                  <div className="recipe-request-item-actions">
                    {isManagerOrAdmin && isPending ? (
                      <>
                        <button
                          type="button"
                          className="primary small"
                          onClick={() => handleAcknowledge(item.id)}
                        >
                          <CheckCircle2 size={14} />
                          <span>Acknowledge</span>
                        </button>
                        <button
                          type="button"
                          className="danger small"
                          onClick={() => {
                            setRejectTarget(item);
                            setRejectReason("");
                          }}
                        >
                          <XCircle size={14} />
                          <span>Reject</span>
                        </button>
                      </>
                    ) : null}
                    {canDelete ? (
                      <button
                        type="button"
                        className="secondary small icon-only"
                        title="Delete request"
                        aria-label="Delete request"
                        onClick={() => setDeleteTarget(item)}
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </div>
                </article>
              );
              })}
            </div>
          );
        })()}
      </section>

      <Modal
        open={Boolean(rejectTarget)}
        title="Reject Recipe Request"
        onClose={() => {
          if (!rejecting) {
            setRejectTarget(null);
            setRejectReason("");
          }
        }}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              disabled={rejecting}
              onClick={() => {
                setRejectTarget(null);
                setRejectReason("");
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="danger"
              disabled={rejecting}
              onClick={confirmReject}
            >
              {rejecting ? "Rejecting…" : "Reject Request"}
            </button>
          </>
        }
      >
        <form onSubmit={confirmReject} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <p style={{ margin: 0 }}>
            {rejectTarget
              ? `Reject "${rejectTarget.recipeName}" (${rejectTarget.dietTiming}, ${formatDisplayDate(rejectTarget.requestDate)})?`
              : ""}
          </p>
          <label>
            <span>Reason (optional)</span>
            <textarea
              rows={2}
              maxLength={300}
              placeholder="Optional reason for rejecting this request..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </label>
        </form>
      </Modal>

      <RecipeRequestAckDietModal
        open={Boolean(ackDietModalData)}
        data={ackDietModalData}
        onClose={() => setAckDietModalData(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Recipe Request"
        message={
          deleteTarget
            ? `Are you sure you want to remove "${deleteTarget.recipeName}" (${deleteTarget.dietTiming}, ${formatDisplayDate(deleteTarget.requestDate)})?`
            : ""
        }
        busy={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
