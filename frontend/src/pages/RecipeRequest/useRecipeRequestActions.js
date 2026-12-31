/**
 * @file frontend/src/pages/RecipeRequest/useRecipeRequestActions.js
 * @description Submit, reject, acknowledge, and delete handlers for recipe requests.
 */

import { useState } from "react";
import { api, showToast } from "../../lib/api";
import { removeOfflineJobWithDependents } from "../../lib/offlineJobQueue";
import { triggerHaptic } from "../../lib/haptics";
import { requireBiometricGate } from "../../lib/biometricGate";
import { addDaysIso, todayIsoKolkata } from "./recipeRequestHelpers";

export function useRecipeRequestActions({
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
}) {
  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError("");

    const currentToday = todayIsoKolkata();
    const currentMinDate = allTodayTimingsDisabled ? addDaysIso(currentToday, 1) : currentToday;
    const submitDate = effectiveRequestDate;
    if (!submitDate) {
      setFormError("Please select a date.");
      return;
    }
    if (submitDate < currentMinDate) {
      setRequestDate(currentMinDate);
      setFormError(
        allTodayTimingsDisabled
          ? "All diet timings for today already have actual stock-out data at this location. Tomorrow has been selected."
          : "Past dates cannot be selected. Please choose today or a future date.",
      );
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
    if (submitDate === currentToday && disabledTodayTimings.has(dietTiming)) {
      setFormError(
        `${dietTiming} for today already has actual stock-out data at this location. Please select another diet timing.`,
      );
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
          requestDate: submitDate,
          locationId,
          locationName: locObj?.name || "",
          dietTiming,
          recipeId: sourceMode === "master" ? String(selectedRecipe?.id || "") : null,
          recipeName,
          notes: notes.trim(),
        }),
      });
      triggerHaptic("success");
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
    const bio = await requireBiometricGate({
      title: "Reject Recipe Request",
      subtitle: rejectTarget?.recipeName || "Authorize rejection",
      description: "Authenticate to reject this recipe request and record it in the audit trail.",
    });
    if (!bio.allowed) {
      showToast("error", bio.message || "Biometric sign-off cancelled.");
      return;
    }
    setRejecting(true);
    try {
      await api(`/recipe-requests/${rejectTarget.id}/reject`, {
        method: "PATCH",
        body: JSON.stringify({
          reason: rejectReason.trim(),
          biometricVerified: !bio.bypassed,
          biometricMethod: bio.bypassed ? `web_${bio.reason || "fallback"}` : "android_biometric",
        }),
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
      const bio = await requireBiometricGate({
        title: "Approve Recipe Request",
        subtitle: "Authorize recipe request sign-off",
        description: "Authenticate to approve this recipe request and record it in the audit trail.",
      });
      if (!bio.allowed) {
        showToast("error", bio.message || "Biometric sign-off cancelled.");
        return;
      }
      const res = await api(`/recipe-requests/${id}/acknowledge`, {
        method: "PATCH",
        body: JSON.stringify({
          biometricVerified: !bio.bypassed,
          biometricMethod: bio.bypassed ? `web_${bio.reason || "fallback"}` : "android_biometric",
        }),
      });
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

  return {
    handleSubmit,
    confirmReject,
    ackDietModalData,
    setAckDietModalData,
    handleAcknowledge,
    confirmDelete,
  };
}
