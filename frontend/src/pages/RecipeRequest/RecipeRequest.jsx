/**
 * @file frontend/src/pages/RecipeRequest/RecipeRequest.jsx
 * @description Page for requesting a recipe for a specific date, location, and diet timing (accessible to guests, managers, and admins).
 * @exports RecipeRequest
 */

import React, { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useGlobalLocationFilter } from "../../hooks/useGlobalLocationFilter";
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
import { triggerHaptic } from "../../lib/haptics";
import { OFFLINE_QUEUE_EVENT, listOfflineJobs, removeOfflineJobWithDependents } from "../../lib/offlineJobQueue";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import { getOfflineCache, setOfflineCache } from "../../lib/offlineCache";
import "./recipeRequest.css";

import {
  DIET_TIMINGS,
  addDaysIso,
  formatDisplayDate,
  formatTimestamp,
  todayIsoKolkata,
} from "./recipeRequestHelpers";
import { useRecipeRequestActions } from "./useRecipeRequestActions";
import RecipeRequestForm from "./RecipeRequestForm";
import RecipeRequestListAndModals from "./RecipeRequestListAndModals";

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
  const [requestDate, setRequestDate] = useState(() => todayIsoKolkata());
  const userPickedDateRef = useRef(false);
  const autoShiftedToTomorrowRef = useRef(false);
  const globalLocation = useGlobalLocationFilter();
  const [locationId, setLocationId] = useState(() =>
    globalLocation.isLocked ? globalLocation.id : "",
  );
  useEffect(() => {
    if (!globalLocation.isLocked) return;
    userPickedLocationRef.current = true;
    setLocationId((prev) => (prev === globalLocation.id ? prev : globalLocation.id));
  }, [globalLocation.isLocked, globalLocation.id]);
  const userPickedLocationRef = useRef(false);
  const [dietTiming, setDietTiming] = useState("Breakfast");
  const userPickedTimingRef = useRef(false);
  const [sourceMode, setSourceMode] = useState("master"); // "master" | "free"
  const [recipeSearch, setRecipeSearch] = useState("");
  const [selectedRecipeId, setSelectedRecipeId] = useState("");
  const [freeRecipeName, setFreeRecipeName] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");
  const [todayAvailability, setTodayAvailability] = useState({
    date: "",
    locationId: "",
    disabledTimings: [],
    allTimingsDisabled: false,
    timings: {},
  });
  const [loadingAvailability, setLoadingAvailability] = useState(false);

  const todayIso = todayIsoKolkata();
  const tomorrowIso = addDaysIso(todayIso, 1);

  const hasMatchingAvailability =
    Boolean(locationId) &&
    todayAvailability.date === todayIso &&
    String(todayAvailability.locationId || "") === String(locationId);

  const disabledTodayTimings = useMemo(
    () =>
      new Set(
        hasMatchingAvailability && Array.isArray(todayAvailability.disabledTimings)
          ? todayAvailability.disabledTimings
          : [],
      ),
    [hasMatchingAvailability, todayAvailability.disabledTimings],
  );

  const allTodayTimingsDisabled =
    hasMatchingAvailability && Boolean(todayAvailability.allTimingsDisabled);

  const effectiveMinDate = allTodayTimingsDisabled ? tomorrowIso : todayIso;
  const effectiveRequestDate = isOffline
    ? effectiveMinDate
    : requestDate && requestDate < effectiveMinDate
      ? effectiveMinDate
      : requestDate;
  const isSelectedDateToday = effectiveRequestDate === todayIso;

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

  const loadTodayAvailability = useCallback(async () => {
    const currentToday = todayIsoKolkata();
    if (!locationId) {
      setTodayAvailability({
        date: currentToday,
        locationId: "",
        disabledTimings: [],
        allTimingsDisabled: false,
        timings: {},
      });
      return;
    }
    setLoadingAvailability(true);
    try {
      const res = await api(
        `/recipe-requests/today-availability?locationId=${encodeURIComponent(String(locationId))}`,
        { silent: true },
      );
      if (res && typeof res === "object") {
        setTodayAvailability({
          date: String(res.date || currentToday).slice(0, 10),
          locationId: String(res.locationId || locationId),
          disabledTimings: Array.isArray(res.disabledTimings) ? res.disabledTimings : [],
          allTimingsDisabled: Boolean(res.allTimingsDisabled),
          timings: res.timings && typeof res.timings === "object" ? res.timings : {},
        });
      }
    } catch {
      // Keep prior availability state if offline/unavailable
    } finally {
      setLoadingAvailability(false);
    }
  }, [locationId]);

  useEffect(() => {
    void loadTodayAvailability();
  }, [loadTodayAvailability]);

  useEffect(() => {
    if (!hasMatchingAvailability) return;

    if (allTodayTimingsDisabled) {
      if (requestDate < tomorrowIso) {
        autoShiftedToTomorrowRef.current = true;
        setRequestDate(tomorrowIso);
      }
      if (!userPickedTimingRef.current && dietTiming !== "Breakfast") {
        setDietTiming("Breakfast");
      }
      return;
    }

    if (
      autoShiftedToTomorrowRef.current &&
      !userPickedDateRef.current &&
      requestDate === tomorrowIso
    ) {
      autoShiftedToTomorrowRef.current = false;
      setRequestDate(todayIso);
      return;
    }

    if (requestDate === todayIso) {
      if (disabledTodayTimings.has(dietTiming)) {
        const currentIdx = Math.max(0, DIET_TIMINGS.indexOf(dietTiming));
        for (let step = 1; step < DIET_TIMINGS.length; step += 1) {
          const candidate = DIET_TIMINGS[(currentIdx + step) % DIET_TIMINGS.length];
          if (!disabledTodayTimings.has(candidate)) {
            setDietTiming(candidate);
            break;
          }
        }
      } else if (
        !userPickedTimingRef.current &&
        !disabledTodayTimings.has("Breakfast") &&
        dietTiming !== "Breakfast"
      ) {
        setDietTiming("Breakfast");
      }
    }
  }, [
    hasMatchingAvailability,
    allTodayTimingsDisabled,
    disabledTodayTimings,
    dietTiming,
    requestDate,
    todayIso,
    tomorrowIso,
  ]);

  useEffect(() => {
    void refreshOfflineJobs();
    const onQueueChange = () => {
      void refreshOfflineJobs();
      void loadRequests();
    };
    const onOnlineRefresh = () => {
      void loadRequests();
      void loadTodayAvailability();
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
    window.addEventListener("online", onOnlineRefresh);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChange);
      window.removeEventListener("online", onOnlineRefresh);
    };
  }, [refreshOfflineJobs, loadRequests, loadTodayAvailability]);

  useEffect(() => {
    if (!isOffline) return;
    const fallbackDate = allTodayTimingsDisabled ? tomorrowIso : todayIsoKolkata();
    setRequestDate((prev) => (prev === fallbackDate ? prev : fallbackDate));
  }, [isOffline, allTodayTimingsDisabled, tomorrowIso]);

  useEffect(() => {
    const onUpdated = () => {
      void loadRequests();
      void loadTodayAvailability();
    };
    window.addEventListener("app:recipe-requests-updated", onUpdated);
    return () => window.removeEventListener("app:recipe-requests-updated", onUpdated);
  }, [loadRequests, loadTodayAvailability]);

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


  const {
    handleSubmit,
    confirmReject,
    ackDietModalData,
    setAckDietModalData,
    handleAcknowledge,
    confirmDelete,
  } = useRecipeRequestActions({
    allTodayTimingsDisabled,
    dietTiming,
    disabledTodayTimings,
    effectiveRequestDate,
    freeRecipeName,
    locationId,
    locations,
    notes,
    selectedRecipe,
    sourceMode,
    setFormError,
    setFreeRecipeName,
    setNotes,
    setRecipeSearch,
    setRequestDate,
    setSelectedRecipeId,
    setSubmitting,
    rejectTarget,
    setRejectTarget,
    rejectReason,
    setRejectReason,
    setRejecting,
    deleteTarget,
    setDeleteTarget,
    setDeleting,
    refreshOfflineJobs,
    loadRequests,
  });

  return (
    <div className="page recipe-request-page">
      <RecipeRequestForm
        allTodayTimingsDisabled={allTodayTimingsDisabled}
        autoShiftedToTomorrowRef={autoShiftedToTomorrowRef}
        currentToday={todayIso}
        dietTiming={dietTiming}
        disabledTodayTimings={disabledTodayTimings}
        effectiveMinDate={effectiveMinDate}
        effectiveRequestDate={effectiveRequestDate}
        filteredRecipes={filteredRecipes}
        formError={formError}
        freeRecipeName={freeRecipeName}
        globalLocation={globalLocation}
        handleSubmit={handleSubmit}
        isOffline={isOffline}
        isSelectedDateToday={isSelectedDateToday}
        loadingAvailability={loadingAvailability}
        locationId={locationId}
        locations={locations}
        notes={notes}
        recipes={recipes}
        recipeSearch={recipeSearch}
        selectedRecipeId={selectedRecipeId}
        setDietTiming={setDietTiming}
        setFormError={setFormError}
        setFreeRecipeName={setFreeRecipeName}
        setLocationId={setLocationId}
        setNotes={setNotes}
        setRecipeSearch={setRecipeSearch}
        setRequestDate={setRequestDate}
        setSelectedRecipeId={setSelectedRecipeId}
        setSourceMode={setSourceMode}
        sourceMode={sourceMode}
        submitting={submitting}
        userPickedDateRef={userPickedDateRef}
        userPickedLocationRef={userPickedLocationRef}
        userPickedTimingRef={userPickedTimingRef}
      />

      <RecipeRequestListAndModals
        effectiveMinDate={effectiveMinDate}
        ackDietModalData={ackDietModalData}
        confirmDelete={confirmDelete}
        confirmReject={confirmReject}
        deleteTarget={deleteTarget}
        deleting={deleting}
        handleAcknowledge={handleAcknowledge}
        isManagerOrAdmin={isManagerOrAdmin}
        isOffline={isOffline}
        loadingList={loadingList}
        offlineJobs={offlineJobs}
        pendingCount={pendingCount}
        rejectReason={rejectReason}
        rejectTarget={rejectTarget}
        rejecting={rejecting}
        requests={requests}
        setAckDietModalData={setAckDietModalData}
        setDeleteTarget={setDeleteTarget}
        setRejectReason={setRejectReason}
        setRejectTarget={setRejectTarget}
        setStatusFilter={setStatusFilter}
        statusFilter={statusFilter}
        user={user}
      />
    </div>
  );
}
