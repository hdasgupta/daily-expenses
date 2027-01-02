/**
 * @file frontend/src/components/Layout/useLayoutPreferencesSync.js
 * @description Hook managing settings modal state, UI preferences (animations, Raja, auto-update, pagination, gestures, haptics, collapsibility, minimal pages), and global location options.
 */

import { useEffect, useRef, useState } from "react";
import { IS_LITE_APP } from "../../lib/appRole";
import { HOLIDAY_THEME_CHANGED_EVENT } from "../../hooks/useHolidayTheme";
import { isGesturesEnabled, setGesturesEnabled as applyGesturesEnabled } from "../../hooks/useGesturesPreference";
import { isHapticsEnabled, setHapticsEnabled as applyHapticsEnabled } from "../../hooks/useHapticsPreference";
import {
  getUserRestrictedLocationIds,
  getUserSavedLocationFilter,
  hasUserSavedLocationFilter,
  setGlobalLocationFilter,
  useGlobalLocationFilter,
} from "../../hooks/useGlobalLocationFilter";
import { api } from "../../lib/api";
import { isPaginationEnabled, setPaginationEnabled as applyPaginationEnabled } from "../../hooks/usePaginationPreference";
import {
  MINIMAL_PAGES_CHANGED_EVENT,
  getCachedMinimalPagesRules,
  getCachedUserMinimalPagesRules,
} from "../../lib/minimalPages";
import { isAutoUpdateCheckEnabled, setAutoUpdateCheckEnabled } from "../AppUpdatePrompt/AppUpdatePrompt";
export function useLayoutPreferencesSync({
  user,
  activeBaseTheme,
  activeHolidayTheme,
  appliedTheme,
  compatibleHolidayThemes,
  holidayThemeId,
  setHolidayActive,
  setHolidayThemeId,
}) {
  useEffect(() => {
    if (!compatibleHolidayThemes.some((t) => t.id === holidayThemeId)) {
      const next = compatibleHolidayThemes[0];
      if (next) setHolidayThemeId(next.id);
    }
  }, [activeBaseTheme.dark, compatibleHolidayThemes, holidayThemeId]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(() => {
    if (IS_LITE_APP) return false;
    try {
      return window.localStorage.getItem("ui:animations_enabled") !== "false";
    } catch {
      return true;
    }
  });
  const [rajaVisible, setRajaVisible] = useState(() => {
    if (IS_LITE_APP) return false;
    try {
      return window.localStorage.getItem("ui:raja_visible") !== "false";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("ui:raja_visible", rajaVisible ? "true" : "false");
    } catch {
      // ignore storage errors
    }
  }, [rajaVisible]);

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(() => isAutoUpdateCheckEnabled());
  useEffect(() => {
    try {
      window.localStorage.setItem(AUTO_UPDATE_STORAGE_KEY, autoUpdateEnabled ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent(AUTO_UPDATE_CHANGED_EVENT, {
          detail: { enabled: autoUpdateEnabled },
        }),
      );
    } catch {
      // ignore
    }
  }, [autoUpdateEnabled]);
  const [paginationEnabled, setPaginationEnabledState] = useState(() => isPaginationEnabled());
  useEffect(() => {
    applyPaginationEnabled(paginationEnabled);
  }, [paginationEnabled]);
  const [gesturesEnabled, setGesturesEnabledState] = useState(() => isGesturesEnabled());
  useEffect(() => {
    applyGesturesEnabled(gesturesEnabled);
  }, [gesturesEnabled]);
  const [hapticsEnabled, setHapticsEnabledState] = useState(() => isHapticsEnabled());
  useEffect(() => {
    applyHapticsEnabled(hapticsEnabled);
  }, [hapticsEnabled]);
  const globalLocation = useGlobalLocationFilter();
  const [settingsLocations, setSettingsLocations] = useState([]);
  const lastLocationUserIdRef = useRef(null);
  const restrictedIdsKey = getUserRestrictedLocationIds(user).join(",");

  useEffect(() => {
    if (!user?.id) return undefined;
    let active = true;
    const currentUserId = String(user.id);
    const userSwitched =
      lastLocationUserIdRef.current !== null && lastLocationUserIdRef.current !== currentUserId;
    lastLocationUserIdRef.current = currentUserId;

    const restrictedIds = restrictedIdsKey ? restrictedIdsKey.split(",") : [];
    const allowedSet = new Set(restrictedIds.map(String));

    // Immediately restore or enforce location on account switch before network resolves
    if (restrictedIds.length === 1) {
      const singleId = String(restrictedIds[0]);
      if (!globalLocation.isLocked || String(globalLocation.id) !== singleId) {
        setGlobalLocationFilter({
          id: singleId,
          name: user?.locationName || user?.location_name || `Location #${singleId}`,
        });
      }
    } else if (userSwitched || hasUserSavedLocationFilter(currentUserId)) {
      const savedForUser = getUserSavedLocationFilter(currentUserId);
      const validSaved =
        savedForUser.isLocked &&
        (allowedSet.size === 0 || allowedSet.has(String(savedForUser.id)))
          ? savedForUser
          : { id: "", name: "All" };
      if (
        String(globalLocation.id || "") !== String(validSaved.id || "") ||
        Boolean(globalLocation.isLocked) !== Boolean(validSaved.isLocked)
      ) {
        setGlobalLocationFilter(validSaved);
      }
    }

    Promise.all([
      api("/marketing-locations", { silent: true }).catch(() => []),
      restrictedIds.length === 1
        ? Promise.resolve(null)
        : api("/me/ui-preferences", { silent: true }).catch(() => null),
    ])
      .then(([res, uiPrefRes]) => {
        if (!active) return;
        const allList = Array.isArray(res) ? res : [];
        const list =
          allowedSet.size > 0
            ? allList.filter((loc) => allowedSet.has(String(loc.id)))
            : allList;
        const effectiveList = list.length > 0 ? list : allList;
        setSettingsLocations(allList);

        if (restrictedIds.length === 1) {
          const singleId = String(restrictedIds[0]);
          const matched =
            effectiveList.find((loc) => String(loc.id) === singleId) ||
            allList.find((loc) => String(loc.id) === singleId);
          const singleName =
            matched?.name ||
            user?.locationName ||
            user?.location_name ||
            `Location #${singleId}`;
          setGlobalLocationFilter({ id: singleId, name: singleName });
          return;
        }

        const serverLocPref = uiPrefRes?.preferences?.globalLocationFilter;
        if (
          !hasUserSavedLocationFilter(currentUserId) &&
          serverLocPref &&
          typeof serverLocPref === "object"
        ) {
          const srvId = String(serverLocPref.id ?? "").trim();
          const srvValid = !srvId || allowedSet.size === 0 || allowedSet.has(srvId);
          if (srvValid) {
            const matchedSrv = srvId
              ? effectiveList.find((loc) => String(loc.id) === srvId)
              : null;
            setGlobalLocationFilter(
              srvId
                ? { id: srvId, name: matchedSrv?.name || serverLocPref.name || `Location #${srvId}` }
                : { id: "", name: "All" },
              { userId: currentUserId },
            );
            return;
          }
        }

        const activeFilter =
          userSwitched || hasUserSavedLocationFilter(currentUserId)
            ? getUserSavedLocationFilter(currentUserId)
            : globalLocation;
        if (activeFilter.isLocked) {
          if (allowedSet.size > 0 && !allowedSet.has(String(activeFilter.id))) {
            setGlobalLocationFilter({ id: "", name: "All" }, { userId: currentUserId });
            return;
          }
          const matched = effectiveList.find(
            (loc) => String(loc.id) === String(activeFilter.id),
          );
          if (matched && matched.name && matched.name !== activeFilter.name) {
            setGlobalLocationFilter(
              { id: String(matched.id), name: matched.name },
              { userId: currentUserId },
            );
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, restrictedIdsKey, settingsOpen]);
  const [collapsibleEnabled, setCollapsibleEnabled] = useState(() => {
    if (IS_LITE_APP) return false;
    try {
      return window.localStorage.getItem("ui:collapsible_enabled") !== "false";
    } catch {
      return true;
    }
  });
  const roleLower = String(user?.role || "").trim().toLowerCase();
  const isAdminOrManager = roleLower === "admin" || roleLower === "manager";
  const pageViewStorageKey = `ui:minimal_pages:${user?.id || "anon"}`;
  const [minimalPages, setMinimalPages] = useState(() => {
    try {
      return window.localStorage.getItem(pageViewStorageKey) === "true";
    } catch {
      return false;
    }
  });
  const isMinimalPagesActive = Boolean(user?.id) && minimalPages;
  const [minimalPagesRules, setMinimalPagesRules] = useState(() => getCachedMinimalPagesRules());
  const [userMinimalPagesRules, setUserMinimalPagesRules] = useState(() =>
    getCachedUserMinimalPagesRules(),
  );

  useEffect(() => {
    const onMinimalChanged = (e) => {
      if (e?.detail?.rules) setMinimalPagesRules(e.detail.rules);
      else setMinimalPagesRules(getCachedMinimalPagesRules());
      if (e?.detail?.userRules) setUserMinimalPagesRules(e.detail.userRules);
      else setUserMinimalPagesRules(getCachedUserMinimalPagesRules());
    };
    window.addEventListener(MINIMAL_PAGES_CHANGED_EVENT, onMinimalChanged);
    return () => window.removeEventListener(MINIMAL_PAGES_CHANGED_EVENT, onMinimalChanged);
  }, []);

  useEffect(() => {
    try {
      setMinimalPages(window.localStorage.getItem(pageViewStorageKey) === "true");
    } catch {
      setMinimalPages(false);
    }
  }, [pageViewStorageKey]);

  useEffect(() => {
    document.documentElement.classList.toggle("minimal-pages", isMinimalPagesActive);
    try {
      if (user?.id) {
        window.localStorage.setItem(pageViewStorageKey, minimalPages ? "true" : "false");
      }
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(
        new CustomEvent("ui:page-view-changed", { detail: { minimal: isMinimalPagesActive } }),
      );
    } catch {
      // ignore
    }
  }, [isMinimalPagesActive, user?.id, minimalPages, pageViewStorageKey]);

  useEffect(() => {
    const onHolidayThemeChanged = (e) => {
      const next =
        typeof e?.detail?.active === "boolean"
          ? e.detail.active
          : document.documentElement.classList.contains("holiday-theme");
      setHolidayActive(next);
    };
    window.addEventListener(HOLIDAY_THEME_CHANGED_EVENT, onHolidayThemeChanged);
    return () => {
      window.removeEventListener(HOLIDAY_THEME_CHANGED_EVENT, onHolidayThemeChanged);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = appliedTheme.id;
    document.documentElement.classList.toggle("dark", appliedTheme.dark);
    try {
      window.localStorage.setItem("ui:theme_preset", activeBaseTheme.id);
      window.localStorage.setItem("ui:holiday_theme_preset", activeHolidayTheme.id);
      window.localStorage.setItem("theme", activeBaseTheme.dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [appliedTheme, activeBaseTheme, activeHolidayTheme]);


  return {
    settingsOpen,
    setSettingsOpen,
    animationsEnabled,
    setAnimationsEnabled,
    rajaVisible,
    setRajaVisible,
    autoUpdateEnabled,
    setAutoUpdateEnabled,
    paginationEnabled,
    setPaginationEnabledState,
    gesturesEnabled,
    setGesturesEnabledState,
    hapticsEnabled,
    setHapticsEnabledState,
    globalLocation,
    settingsLocations,
    collapsibleEnabled,
    setCollapsibleEnabled,
    minimalPages,
    setMinimalPages,
    isMinimalPagesActive,
    minimalPagesRules,
    userMinimalPagesRules,
  };
}
