/**
 * @file frontend/src/components/Layout/Layout.jsx
 * @description Shared application Layout shell with header, navigation drawer, offline sync bar, and settings.
 * @exports navItems, getNavigationItems, Layout
 */

import React, { useEffect, useRef, useState } from "react";
import { useAutoCollapsibleSections } from "../../hooks/useAutoCollapsibleSections";
import { useSectionReveal } from "../../hooks/useSectionReveal";
import { useHolidayHighlights } from "../../hooks/useHolidayHighlights";
import { useStickyTableHeaders } from "../../hooks/useStickyTableHeaders";
import { useProgressiveTableScroll } from "../../hooks/useProgressiveTableScroll";
import OfflineSyncBar from "../OfflineSyncBar/OfflineSyncBar";
import { warmOfflineMasterData } from "../../lib/offlineWarmup";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";
import { useDefaultHolidayTheme } from "../../hooks/useHolidayTheme";
import { getCachedPageAccessRules, getCachedUserPageAccessRules } from "../../lib/pageAccess";
import { isPageVisibleInMinimalView } from "../../lib/minimalPages";
import { Menu, WifiOff, X } from "lucide-react";
import RequirementsModal from "../RequirementsModal/RequirementsModal";
import AppUpdatePrompt, { APK_DOWNLOAD_PROGRESS_EVENT } from "../AppUpdatePrompt/AppUpdatePrompt";
import RajaChatbot from "../RajaChatbot/RajaChatbot";
import {
  BASE_THEMES,
  HOLIDAY_THEME_OPTIONS,
  OFFLINE_ALLOWED_PATHS,
  getNavigationItems,
  navItems,
  resolveOrganizationLogoUrl,
} from "./navConfig";
import { useLayoutPreferencesSync } from "./useLayoutPreferencesSync";
import { useLayoutDrawerEffects } from "./useLayoutDrawerEffects";
import LayoutHeader from "./LayoutHeader";
import LayoutDrawer from "./LayoutDrawer";
import LayoutSettingsModal from "./LayoutSettingsModal";
import ThemedDatePicker from "../ThemedDatePicker/ThemedDatePicker";

export { navItems, getNavigationItems };

export default function Layout({
  user,
  path,
  navigate,
  logout,
  logoutAll,
  accounts = [],
  activeAccountId,
  switchAccount,
  addAccount,
  children,
}) {
  const [open, setOpen] = useState(false);
  const drawerRef = useRef(null);
  const headerRef = useRef(null);
  const mainContentRef = useRef(null);
  const [drawerTop, setDrawerTop] = useState(105);
  const [apkDownload, setApkDownload] = useState({
    downloading: false,
    percent: -1,
    receivedBytes: 0,
    totalBytes: 0,
    version: "",
  });

  useEffect(() => {
    const onApkProgress = (e) => {
      const d = e?.detail || {};
      setApkDownload({
        downloading: Boolean(d.downloading),
        percent: Number.isFinite(Number(d.percent)) ? Number(d.percent) : -1,
        receivedBytes: Number(d.receivedBytes || 0),
        totalBytes: Number(d.totalBytes || 0),
        version: String(d.version || ""),
      });
    };
    window.addEventListener(APK_DOWNLOAD_PROGRESS_EVENT, onApkProgress);
    return () => window.removeEventListener(APK_DOWNLOAD_PROGRESS_EVENT, onApkProgress);
  }, []);
  useAutoCollapsibleSections(mainContentRef, path);
  useSectionReveal(mainContentRef, path);
  useHolidayHighlights(mainContentRef, path);
  useStickyTableHeaders(mainContentRef, path);
  useProgressiveTableScroll(mainContentRef, path);
  useDefaultHolidayTheme(path);
  useEffect(() => {
    void warmOfflineMasterData();
    const onOnline = () => {
      void warmOfflineMasterData({ force: true });
    };
    const onResume = () => {
      if (document.visibilityState === "visible") {
        void warmOfflineMasterData({ force: true });
      }
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onOnline);
    };
  }, []);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [requirementsOpen, setRequirementsOpen] = useState(() => {
    try {
      return window.localStorage.getItem("ui:requirements_modal_open") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (requirementsOpen) {
        window.localStorage.setItem("ui:requirements_modal_open", "true");
      } else {
        window.localStorage.removeItem("ui:requirements_modal_open");
      }
    } catch {
      // ignore storage errors
    }
  }, [requirementsOpen]);
  const [logoSrc, setLogoSrc] = useState(() =>
    resolveOrganizationLogoUrl(import.meta.env.VITE_ORGANIZATION_LOGO_URL),
  );

  const [themeId, setThemeId] = useState(() => {
    try {
      const saved = window.localStorage.getItem("ui:theme_preset");
      if (saved && BASE_THEMES.some((t) => t.id === saved)) return saved;
      return window.localStorage.getItem("theme") === "dark" ? "dark-ocean" : "light-sky";
    } catch {
      return "light-sky";
    }
  });
  const [holidayThemeId, setHolidayThemeId] = useState(() => {
    try {
      const saved = window.localStorage.getItem("ui:holiday_theme_preset");
      if (saved && HOLIDAY_THEME_OPTIONS.some((t) => t.id === saved)) return saved;
      return "holiday-crimson";
    } catch {
      return "holiday-crimson";
    }
  });
  const [holidayActive, setHolidayActive] = useState(() =>
    typeof document !== "undefined" && document.documentElement.classList.contains("holiday-theme"),
  );
  const activeBaseTheme = BASE_THEMES.find((t) => t.id === themeId) || BASE_THEMES[0];
  const compatibleHolidayThemes = HOLIDAY_THEME_OPTIONS.filter(
    (t) => Boolean(t.dark) === Boolean(activeBaseTheme.dark),
  );
  const activeHolidayTheme =
    compatibleHolidayThemes.find((t) => t.id === holidayThemeId) ||
    compatibleHolidayThemes[0] ||
    HOLIDAY_THEME_OPTIONS[0];
  const appliedTheme = holidayActive ? activeHolidayTheme : activeBaseTheme;


  const {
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
  } = useLayoutPreferencesSync({
    user,
    activeBaseTheme,
    activeHolidayTheme,
    appliedTheme,
    compatibleHolidayThemes,
    holidayThemeId,
    setHolidayActive,
    setHolidayThemeId,
  });

  const [pageAccessRules, setPageAccessRules] = useState(() => getCachedPageAccessRules());
  const [userPageAccessRules, setUserPageAccessRules] = useState(() => getCachedUserPageAccessRules());

  useLayoutDrawerEffects({
    animationsEnabled,
    collapsibleEnabled,
    drawerRef,
    headerRef,
    open,
    path,
    setAccountMenuOpen,
    setDrawerTop,
    setOpen,
    setPageAccessRules,
    setUserPageAccessRules,
  });
  const isOffline = useOfflineStatus();

  const pageAccessNavItems = getNavigationItems(
    user?.permissions,
    user?.role,
    pageAccessRules,
    user?.id,
    userPageAccessRules,
  );
  const rawNavigationItems = isMinimalPagesActive
    ? pageAccessNavItems.filter((item) =>
        isPageVisibleInMinimalView(
          item.path,
          user?.role,
          minimalPagesRules,
          user?.id,
          userMinimalPagesRules,
        ),
      )
    : pageAccessNavItems;

  const isReviewerRole = String(user?.role || "").trim().toLowerCase() === "reviewer";

  const navigationItems = isOffline
    ? isReviewerRole
      ? []
      : rawNavigationItems.filter((item) => OFFLINE_ALLOWED_PATHS.has(item.path))
    : rawNavigationItems;

  const showNoOfflinePagesState = isOffline && (isReviewerRole || navigationItems.length === 0);

  useEffect(() => {
    if (!isMinimalPagesActive && !isOffline) return;
    if (showNoOfflinePagesState || navigationItems.length === 0) return;
    const allowedPaths = new Set(navigationItems.map((it) => it.path));
    const isMinimalSubRouteAllowed =
      !isOffline &&
      ((path.startsWith("/dashboard/") && allowedPaths.has("/dashboard")) ||
        ((path === "/report/drilldown" || path.startsWith("/report/drilldown/")) &&
          allowedPaths.has("/report")));
    if (path && !allowedPaths.has(path) && !isMinimalSubRouteAllowed) {
      navigate?.(navigationItems[0].path);
    }
  }, [isMinimalPagesActive, isOffline, path, showNoOfflinePagesState, navigationItems.length]);

  const isNavItemActive = (item) =>
    path === item.path ||
    (item.path === "/dashboard" && path.startsWith("/dashboard")) ||
    (item.path === "/recipe-cost" &&
      (path.startsWith("/recipe-cost") || path.startsWith("/weekly-recipe-cost"))) ||
    (item.path === "/report" && path.startsWith("/report")) ||
    (item.path === "/ingredient-frequency" && path === "/recipe-frequency");

  const activeNavItem = navItems.find((item) => isNavItemActive(item));
  const currentPageName =
    activeNavItem?.label ||
    (() => {
      const clean = String(path || "").split("?")[0].replace(/^\/+|\/+$/g, "");
      if (!clean) return "";
      const last = clean.split("/").pop() || "";
      return last
        .split("-")
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ");
    })();

  const groupedNavigation = [];
  const groupLookup = new Map();
  for (const item of navigationItems) {
    const groupName = item.group || "Other";
    if (!groupLookup.has(groupName)) {
      const entry = { group: groupName, items: [] };
      groupLookup.set(groupName, entry);
      groupedNavigation.push(entry);
    }
    groupLookup.get(groupName).items.push(item);
  }

  const navGroupStorageKey = `nav_collapsed_groups:${user?.id || "anon"}`;
  const [collapsedGroups, setCollapsedGroups] = useState(() => {
    try {
      const raw = localStorage.getItem(navGroupStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(navGroupStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      setCollapsedGroups(parsed && typeof parsed === "object" ? parsed : {});
    } catch {
      setCollapsedGroups({});
    }
  }, [navGroupStorageKey]);

  useEffect(() => {
    const activeGroup = groupedNavigation.find((g) => g.items.some((it) => isNavItemActive(it)));
    const activeItem = activeGroup?.items.find((it) => isNavItemActive(it));
    const activeSubKey =
      activeGroup && activeItem?.subGroup ? `${activeGroup.group}:${activeItem.subGroup}` : null;
    if (
      (activeGroup && collapsedGroups[activeGroup.group]) ||
      (activeSubKey && collapsedGroups[activeSubKey])
    ) {
      setCollapsedGroups((prev) => {
        const next = {
          ...prev,
          ...(activeGroup ? { [activeGroup.group]: false } : {}),
          ...(activeSubKey ? { [activeSubKey]: false } : {}),
        };
        try {
          localStorage.setItem(navGroupStorageKey, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    }
  }, [path]);

  const toggleGroup = (groupName) => {
    if (!collapsibleEnabled) return;
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupName]: !prev[groupName] };
      try {
        localStorage.setItem(navGroupStorageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const fullName = String(
    user?.fullName ||
      user?.full_name ||
      user?.name ||
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
      [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
      "User",
  ).trim();

  return (
    <div className="app-shell" style={{ "--drawer-top": `${drawerTop}px` }}>
      <LayoutHeader
        accountMenuOpen={accountMenuOpen}
        accounts={accounts}
        activeAccountId={activeAccountId}
        addAccount={addAccount}
        apkDownload={apkDownload}
        currentPageName={currentPageName}
        fullName={fullName}
        globalLocation={globalLocation}
        settingsLocations={settingsLocations}
        headerRef={headerRef}
        isOffline={isOffline}
        logoSrc={logoSrc}
        logout={logout}
        logoutAll={logoutAll}
        open={open}
        setAccountMenuOpen={setAccountMenuOpen}
        setLogoSrc={setLogoSrc}
        setOpen={setOpen}
        setRequirementsOpen={setRequirementsOpen}
        setSettingsOpen={setSettingsOpen}
        switchAccount={switchAccount}
        user={user}
      />

      <button
        className="drawer-toggle"
        onClick={() => setOpen((value) => !value)}
        title={open ? "Hide navigation" : "Show navigation"}
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>

      {accountMenuOpen ? (
        <div
          className="account-menu-backdrop"
          onClick={() => setAccountMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}
      {open ? <div className="drawer-backdrop" onClick={() => setOpen(false)} /> : null}

      <LayoutDrawer
        canToggleMinimalPages={Boolean(user?.id)}
        collapsedGroups={collapsedGroups}
        collapsibleEnabled={collapsibleEnabled}
        drawerRef={drawerRef}
        groupedNavigation={groupedNavigation}
        isMinimalPagesActive={isMinimalPagesActive}
        isNavItemActive={isNavItemActive}
        navigate={navigate}
        open={open}
        setMinimalPages={setMinimalPages}
        setOpen={setOpen}
        showNoOfflinePagesState={showNoOfflinePagesState}
        toggleGroup={toggleGroup}
      />

      <main className="main-content" ref={mainContentRef}>
        <OfflineSyncBar />
        {showNoOfflinePagesState ? (
          <section
            className="card"
            role="status"
            style={{
              maxWidth: 480,
              margin: "48px auto",
              padding: "32px 24px",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 12,
            }}
          >
            <WifiOff size={36} style={{ color: "var(--muted)" }} aria-hidden="true" />
            <h2 style={{ margin: 0, fontSize: "1.15rem" }}>
              You have no page to show in offline mode.
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.9rem", lineHeight: 1.5 }}>
              Please reconnect to the internet to view your pages.
            </p>
          </section>
        ) : (
          children
        )}
      </main>

      <AppUpdatePrompt />
      <LayoutSettingsModal
        activeBaseTheme={activeBaseTheme}
        activeHolidayTheme={activeHolidayTheme}
        animationsEnabled={animationsEnabled}
        autoUpdateEnabled={autoUpdateEnabled}
        collapsibleEnabled={collapsibleEnabled}
        compatibleHolidayThemes={compatibleHolidayThemes}
        gesturesEnabled={gesturesEnabled}
        globalLocation={globalLocation}
        hapticsEnabled={hapticsEnabled}
        holidayActive={holidayActive}
        isMinimalPagesActive={isMinimalPagesActive}
        paginationEnabled={paginationEnabled}
        rajaVisible={rajaVisible}
        setAnimationsEnabled={setAnimationsEnabled}
        setAutoUpdateEnabled={setAutoUpdateEnabled}
        setCollapsibleEnabled={setCollapsibleEnabled}
        setGesturesEnabledState={setGesturesEnabledState}
        setHapticsEnabledState={setHapticsEnabledState}
        setHolidayThemeId={setHolidayThemeId}
        setMinimalPages={setMinimalPages}
        setPaginationEnabledState={setPaginationEnabledState}
        setRajaVisible={setRajaVisible}
        setSettingsOpen={setSettingsOpen}
        setThemeId={setThemeId}
        settingsLocations={settingsLocations}
        settingsOpen={settingsOpen}
        themeId={themeId}
        user={user}
      />

      <RequirementsModal open={requirementsOpen} onClose={() => setRequirementsOpen(false)} />
      <ThemedDatePicker />
      {rajaVisible ? (
        <RajaChatbot
          user={user}
          currentPath={path}
          navigate={navigate}
          mainContentRef={mainContentRef}
        />
      ) : null}
    </div>
  );
}
