/**
 * @file frontend/src/components/Layout/Layout.jsx
 * @description Shared React UI component for Layout.
 * @exports getNavigationItems, Layout
 */

import React, { useEffect, useRef, useState } from "react";
import autoAnimate from "@formkit/auto-animate";
import { useAutoCollapsibleSections } from "../../hooks/useAutoCollapsibleSections";
import { useSectionReveal } from "../../hooks/useSectionReveal";
import { useHolidayHighlights } from "../../hooks/useHolidayHighlights";
import { useStickyTableHeaders } from "../../hooks/useStickyTableHeaders";
import { useProgressiveTableScroll } from "../../hooks/useProgressiveTableScroll";
import OfflineSyncBar from "../OfflineSyncBar/OfflineSyncBar";
import { warmOfflineMasterData } from "../../lib/offlineWarmup";
import { useOfflineStatus } from "../../hooks/useOfflineStatus";

const OFFLINE_ALLOWED_PATHS = new Set([
  "/marketing-list",
  "/add-expense",
  "/inventory",
  "/diet-chart",
  "/food-chart",
  "/recipe-master",
  "/recipe-request",
]);
import { HOLIDAY_THEME_CHANGED_EVENT, useDefaultHolidayTheme } from "../../hooks/useHolidayTheme";
import { isGesturesEnabled, setGesturesEnabled as applyGesturesEnabled } from "../../hooks/useGesturesPreference";
import { isHapticsEnabled, setHapticsEnabled as applyHapticsEnabled } from "../../hooks/useHapticsPreference";
import {
  setGlobalLocationFilter,
  useGlobalLocationFilter,
} from "../../hooks/useGlobalLocationFilter";
import { api } from "../../lib/api";
import { triggerHaptic } from "../../lib/haptics";
import { isPaginationEnabled, setPaginationEnabled as applyPaginationEnabled } from "../../hooks/usePaginationPreference";
import { MAX_ACCOUNTS } from "../../lib/accountStore";
import {
  PAGE_ACCESS_CHANGED_EVENT,
  getCachedPageAccessRules,
  getCachedUserPageAccessRules,
  resolveRolePageOverride,
} from "../../lib/pageAccess";
import {
  MINIMAL_PAGES_CHANGED_EVENT,
  getCachedMinimalPagesRules,
  getCachedUserMinimalPagesRules,
  isPageVisibleInMinimalView,
} from "../../lib/minimalPages";
import { animateSlideFromLeft, createSlideFromLeftPlugin } from "../../lib/autoAnimatePlugins";

const drawerSlidePlugin = createSlideFromLeftPlugin({ offsetX: -28, duration: 300 });
import { APP_VERSION } from "../../lib/appVersion";
import { APP_ROLE_LABEL } from "../../lib/appRole";
import RoleLogoBadge from "../RoleLogoBadge/RoleLogoBadge";
import Modal from "../Modal/Modal";
import RequirementsModal from "../RequirementsModal/RequirementsModal";
import AppUpdatePrompt, {
  APK_DOWNLOAD_PROGRESS_EVENT,
  AUTO_UPDATE_CHANGED_EVENT,
  AUTO_UPDATE_STORAGE_KEY,
  isAutoUpdateEnabled,
} from "../AppUpdatePrompt/AppUpdatePrompt";
import { triggerManualUpdateCheck } from "../../lib/appUpdater";
import RajaChatbot from "../RajaChatbot/RajaChatbot";
import ThemedDatePicker from "../ThemedDatePicker/ThemedDatePicker";

import {
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  BarChart3,
  BookOpen,
  HelpCircle,
  Utensils,
  Activity,
  Database,
  CalendarHeart,
  FileArchive,
  FileBarChart,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderUp,
  Gauge,
  GitCompareArrows,
  IndianRupee,
  KeyRound,
  Layers,
  Link2,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  RefreshCw,
  Minimize2,
  Maximize2,
  PauseCircle,
  PlayCircle,
  Scale,
  Settings,
  Tags,
  TrendingUp,
  ShieldCheck,
  UserRound,
  Users,
  WifiOff,
  X,
} from "lucide-react";

export const navItems = [
  {
    group: "Add Data",
    path: "/marketing-list",
    label: "Marketing list",
    icon: ClipboardList,
    permission: "add-expense",
  },
  {
    group: "Add Data",
    path: "/add-expense",
    label: "Add Expense",
    icon: IndianRupee,
    permission: "add-expense",
  },
  {
    group: "Add Data",
    path: "/inventory",
    label: "Inventory",
    icon: Package,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  {
    group: "Diet Chart",
    path: "/diet-chart",
    label: "Diet Chart",
    icon: Utensils,
    permission: "add-expense",
  },
  {
    group: "Diet Chart",
    path: "/recipe-master",
    label: "Recipe Master",
    icon: BookOpen,
    permission: "add-expense",
  },
  {
    group: "Diet Chart",
    path: "/recipe-request",
    label: "Request Recipe",
    icon: Utensils,
    permission: "recipe-request",
    guestOnly: true,
  },
  {
    group: "Diet Chart",
    path: "/diet-chart-excel",
    label: "Recipe List",
    icon: FileSpreadsheet,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  {
    group: "Diet Chart",
    subGroup: "Stock Analysis",
    path: "/recipe-vs-stock",
    label: "Diet & Stock",
    icon: Scale,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  {
    group: "Diet Chart",
    subGroup: "Stock Analysis",
    path: "/stock-out-variance",
    label: "Planned vs Actual",
    icon: GitCompareArrows,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  {
    group: "Diet Chart",
    subGroup: "Stock Analysis",
    path: "/seven-day-stock-coverage",
    label: "Stock Coverage",
    icon: BarChart3,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  {
    group: "Manipulation",
    path: "/report",
    label: "Reports",
    icon: FileBarChart,
    permission: "report",
  },
  {
    group: "Manipulation",
    subGroup: "Monthly & Audit",
    path: "/survivor-monthly-report",
    label: "Survivor Monthly",
    icon: Users,
    permission: "report",
  },
  {
    group: "Manipulation",
    subGroup: "Monthly & Audit",
    path: "/audit-pack",
    label: "Audit Pack",
    icon: FileArchive,
    permission: "report",
  },
  {
    group: "Manipulation",
    path: "/dashboard",
    label: "Dashboard",
    icon: Gauge,
    permission: "dashboard",
  },
  {
    group: "Manipulation",
    subGroup: "Analytics",
    path: "/price-trend",
    label: "Price Trend",
    icon: TrendingUp,
    permission: "dashboard",
  },
  {
    group: "Manipulation",
    subGroup: "Analytics",
    path: "/order-frequency",
    label: "Order Usage",
    icon: BarChart3,
    permission: "dashboard",
  },
  {
    group: "Manipulation",
    subGroup: "Analytics",
    path: "/ingredient-frequency",
    label: "Ingredient Usage",
    icon: Utensils,
    permission: "dashboard",
  },
  {
    group: "Manipulation",
    path: "/recipe-cost",
    label: "Diet Cost",
    icon: IndianRupee,
    permission: "dashboard",
  },
  {
    group: "Job",
    path: "/job-status",
    label: "Job status",
    icon: RefreshCw,
    permission: "job-status",
  },
  { group: "Metadata", path: "/add-item", label: "Add Items", icon: Tags, permission: "add-item" },
  {
    group: "Metadata",
    path: "/add-unit",
    label: "Add units",
    icon: Database,
    permission: "add-unit",
  },
  {
    group: "Metadata",
    path: "/add-survivor",
    label: "Add Survivor",
    icon: Users,
    permission: "add-survivor",
  },
  {
    group: "Metadata",
    path: "/marketing-locations",
    label: "Add location",
    icon: MapPin,
    permission: "add-expense",
    managerOrAdminOnly: true,
  },
  {
    group: "Metadata",
    subGroup: "Configuration",
    path: "/holidays",
    label: "Holidays",
    icon: CalendarHeart,
    permission: "add-item",
    adminOnly: true,
  },
  {
    group: "Metadata",
    subGroup: "Configuration",
    path: "/ingredient-mappings",
    label: "Ingredient Mapping",
    icon: Link2,
    permission: "add-item",
    adminOnly: true,
  },
  {
    group: "Metadata",
    subGroup: "Configuration",
    path: "/similar-items",
    label: "Similar Items",
    icon: Layers,
    permission: "add-item",
    adminOnly: true,
  },
  {
    group: "Metadata",
    subGroup: "Configuration",
    path: "/stock-out-reminder-times",
    label: "Reminder Times",
    icon: Clock,
    permission: "add-expense",
    adminOnly: true,
  },
  {
    group: "Bulk upload",
    path: "/bulk-upload-categories-items",
    label: "Categories/Items",
    icon: FolderUp,
    permission: "bulk-upload-categories-items",
  },
  {
    group: "Bulk upload",
    path: "/bulk-upload-expenses",
    label: "Expenses",
    icon: FileSpreadsheet,
    permission: "bulk-upload-expenses",
  },
  {
    group: "Administration",
    subGroup: "Users",
    path: "/add-user",
    label: "Add users",
    icon: UserRound,
    permission: "add-user",
  },
  {
    group: "Administration",
    subGroup: "Users",
    path: "/roles",
    label: "Roles",
    icon: KeyRound,
    permission: "add-user",
    adminOnly: true,
  },
  {
    group: "Administration",
    subGroup: "Users",
    path: "/page-access",
    label: "Page Access",
    icon: ShieldCheck,
    permission: "add-user",
    adminOnly: true,
  },
  {
    group: "Administration",
    subGroup: "Users",
    path: "/minimal-pages",
    label: "Minimal Pages",
    icon: Minimize2,
    permission: "add-user",
    adminOnly: true,
  },
  {
    group: "Administration",
    path: "/database-backup",
    label: "Backup & Restore",
    icon: Database,
    permission: "add-user",
    adminOnly: true,
  },
  {
    group: "Administration",
    path: "/activities",
    label: "Activities",
    icon: Activity,
    permission: "add-user",
    adminOnly: true,
  },
  {
    group: "Help",
    path: "/faq",
    label: "FAQ",
    icon: HelpCircle,
    permission: null,
    alwaysAllowed: true,
  },
];

function normalizePermissions(permissions) {
  if (Array.isArray(permissions)) {
    return permissions
      .flatMap((permission) => {
        if (typeof permission !== "string") {
          return [];
        }

        return permission
          .replace(/^\{|\}$/g, "")
          .split(",")
          .map((value) => value.replace(/^"|"$/g, ""));
      })
      .map((permission) => permission.trim())
      .filter(Boolean);
  }

  if (typeof permissions === "string") {
    let value = permissions.trim();

    /*
     * PostgreSQL text[] representation:
     * {add-expense,add-item,report}
     */
    if (value.startsWith("{") && value.endsWith("}")) {
      value = value.slice(1, -1);
    }

    /*
     * JSON array representation:
     * ["add-expense","report"]
     */
    if (value.startsWith("[") && value.endsWith("]")) {
      try {
        const parsed = JSON.parse(value);

        if (Array.isArray(parsed)) {
          return normalizePermissions(parsed);
        }
      } catch {
        // Continue with normal parsing.
      }
    }

    return value
      .split(/[,\s]+/)
      .map((permission) =>
        permission
          .trim()
          .replace(/^\{|\}$/g, "")
          .replace(/^"|"$/g, ""),
      )
      .filter(Boolean);
  }

  if (permissions && typeof permissions === "object") {
    if (Array.isArray(permissions.permissions)) {
      return normalizePermissions(permissions.permissions);
    }

    return Object.entries(permissions)
      .filter(([, enabled]) => enabled === true)
      .map(([permission]) => permission.trim())
      .filter(Boolean);
  }

  return [];
}

export function getNavigationItems(permissions, role = "", pageAccessRules = null, userId = null, userPageAccessRules = null) {
  const normalized = normalizePermissions(permissions);
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  const isAdmin = roleLower === "admin";
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";

  return navItems.filter((item) => {
    if (item.guestOnly && roleLower !== "guest") return false;
    if (item.adminOnly && !isAdmin) return false;
    if (isAdmin) return true;
    const override = resolveRolePageOverride(item.path, roleLower, pageAccessRules, userId, userPageAccessRules);
    if (override !== null) return override;
    return (
      (item.alwaysAllowed || normalized.includes(item.permission)) &&
      (!item.managerOrAdminOnly || isManagerOrAdmin)
    );
  });
}

function resolveOrganizationLogoUrl(rawUrl) {
  const cleaned = String(rawUrl || "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
  if (!cleaned || cleaned === "undefined" || cleaned === "null") {
    return "/logo.png";
  }
  const driveMatch =
    cleaned.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i) || cleaned.match(/[?&]id=([^&#]+)/i);
  if (driveMatch && cleaned.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=view&id=${driveMatch[1]}`;
  }
  if (
    /^(https?:)?\/\//i.test(cleaned) ||
    cleaned.startsWith("data:") ||
    cleaned.startsWith("blob:") ||
    cleaned.startsWith("/")
  ) {
    return cleaned;
  }
  return `/${cleaned.replace(/^\.?\//, "")}`;
}

const BASE_THEME_GROUPS = [
  {
    mode: "light",
    label: "Light",
    options: [
      { id: "light-sky", name: "Sky Blue", dark: false, holiday: false, swatch: "linear-gradient(135deg, #eef7ff 45%, #1769aa 55%)" },
      { id: "light-sage", name: "Sage Mint", dark: false, holiday: false, swatch: "linear-gradient(135deg, #f1f7f3 45%, #166534 55%)" },
      { id: "light-sand", name: "Warm Sand", dark: false, holiday: false, swatch: "linear-gradient(135deg, #faf5ec 45%, #9a4a12 55%)" },
    ],
  },
  {
    mode: "dark",
    label: "Dark",
    options: [
      { id: "dark-ocean", name: "Deep Ocean", dark: true, holiday: false, swatch: "linear-gradient(135deg, #052026 45%, #22d3ee 55%)" },
      { id: "dark-slate", name: "Midnight Slate", dark: true, holiday: false, swatch: "linear-gradient(135deg, #111322 45%, #a78bfa 55%)" },
      { id: "dark-forest", name: "Charcoal Forest", dark: true, holiday: false, swatch: "linear-gradient(135deg, #0b1712 45%, #4ade80 55%)" },
    ],
  },
];

const BASE_THEMES = BASE_THEME_GROUPS.flatMap((g) => g.options);

const HOLIDAY_THEME_OPTIONS = [
  { id: "holiday-crimson", name: "Crimson Festive", dark: false, holiday: true, swatch: "linear-gradient(135deg, #ffe6ea 45%, #b91c3a 55%)" },
  { id: "holiday-marigold", name: "Royal Marigold", dark: false, holiday: true, swatch: "linear-gradient(135deg, #fef0c7 45%, #b45309 55%)" },
  { id: "holiday-night", name: "Holiday Night", dark: true, holiday: true, swatch: "linear-gradient(135deg, #1c0e14 45%, #fb7185 55%)" },
  { id: "holiday-amber", name: "Festive Amber", dark: true, holiday: true, swatch: "linear-gradient(135deg, #1c1306 45%, #fbbf24 55%)" },
];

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

  useEffect(() => {
    if (!compatibleHolidayThemes.some((t) => t.id === holidayThemeId)) {
      const next = compatibleHolidayThemes[0];
      if (next) setHolidayThemeId(next.id);
    }
  }, [activeBaseTheme.dark, compatibleHolidayThemes, holidayThemeId]);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(() => {
    try {
      return window.localStorage.getItem("ui:animations_enabled") !== "false";
    } catch {
      return true;
    }
  });
  const [rajaVisible, setRajaVisible] = useState(() => {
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

  const [autoUpdateEnabled, setAutoUpdateEnabled] = useState(() => isAutoUpdateEnabled());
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

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    api("/marketing-locations", { silent: true })
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : [];
        setSettingsLocations(list);
        if (globalLocation.isLocked) {
          const matched = list.find((loc) => String(loc.id) === String(globalLocation.id));
          if (matched && matched.name && matched.name !== globalLocation.name) {
            setGlobalLocationFilter({ id: String(matched.id), name: matched.name });
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, settingsOpen]);
  const [collapsibleEnabled, setCollapsibleEnabled] = useState(() => {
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

  useEffect(() => {
    document.documentElement.classList.toggle("no-animations", !animationsEnabled);
    try {
      window.localStorage.setItem("ui:animations_enabled", animationsEnabled ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    if (!animationsEnabled) {
      // Immediately complete/cancel any running Web Animations so stopping takes effect right away
      try {
        document.getAnimations?.({ subtree: true })?.forEach((anim) => {
          try {
            anim.finish();
          } catch {
            try {
              anim.cancel();
            } catch {
              // ignore
            }
          }
        });
      } catch {
        // ignore
      }
      document.querySelectorAll(".drawer-item-pending").forEach((el) => {
        el.classList.remove("drawer-item-pending");
        delete el.dataset.revealWaitScroll;
        delete el.dataset.revealDelay;
      });
    }
    try {
      window.dispatchEvent(new CustomEvent("ui:animations-changed", { detail: { enabled: animationsEnabled } }));
    } catch {
      // ignore
    }
  }, [animationsEnabled]);

  useEffect(() => {
    document.documentElement.classList.toggle("no-collapsible", !collapsibleEnabled);
    try {
      window.localStorage.setItem("ui:collapsible_enabled", collapsibleEnabled ? "true" : "false");
    } catch {
      // ignore storage errors
    }
    try {
      window.dispatchEvent(new CustomEvent("ui:collapsible-changed", { detail: { enabled: collapsibleEnabled } }));
    } catch {
      // ignore
    }
  }, [collapsibleEnabled]);

  useEffect(() => {
    setOpen(false);
    setAccountMenuOpen(false);
  }, [path]);

  useEffect(() => {
    const updateDrawerTop = () => {
      const headerEl = headerRef.current;
      if (!headerEl) return;
      const rect = headerEl.getBoundingClientRect();
      setDrawerTop(Math.max(0, Math.round(rect.bottom)));
    };
    updateDrawerTop();
    window.addEventListener("resize", updateDrawerTop);
    window.addEventListener("scroll", updateDrawerTop, { passive: true });
    let ro;
    if (typeof window.ResizeObserver === "function" && headerRef.current) {
      ro = new window.ResizeObserver(updateDrawerTop);
      ro.observe(headerRef.current);
    }
    return () => {
      window.removeEventListener("resize", updateDrawerTop);
      window.removeEventListener("scroll", updateDrawerTop);
      if (ro) ro.disconnect();
    };
  }, [open, path]);

  useEffect(() => {
    const drawerEl = drawerRef.current;
    if (!drawerEl) return undefined;

    if (animationsEnabled && !drawerEl.dataset.drawerAutoAnimated) {
      drawerEl.dataset.drawerAutoAnimated = "true";
      autoAnimate(drawerEl, drawerSlidePlugin);
    }

    const getDrawerItems = () =>
      Array.from(drawerEl.querySelectorAll(".drawer-group button, .drawer-foot"));

    if (!open) {
      getDrawerItems().forEach((el) => {
        el.classList.remove("drawer-item-pending");
        delete el.dataset.revealWaitScroll;
        delete el.dataset.revealDelay;
      });
      return undefined;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return undefined;

    let cancelled = false;
    let observer = null;

    const revealDrawerItem = (el, delayMs = 0) => {
      if (!el || cancelled) return;
      delete el.dataset.revealWaitScroll;
      el.dataset.revealDelay = String(delayMs);
      el.classList.remove("drawer-item-pending");
      const anim = animateSlideFromLeft(el, {
        offsetX: -28,
        duration: 300,
        delay: delayMs,
      });
      const clearDelay = () => {
        delete el.dataset.revealDelay;
      };
      if (anim && typeof anim.finished?.then === "function") {
        anim.finished.then(clearDelay).catch(clearDelay);
      } else {
        setTimeout(clearDelay, delayMs + 340);
      }
    };

    const items = getDrawerItems();
    items.forEach((el) => {
      el.dataset.revealWaitScroll = "true";
      el.classList.add("drawer-item-pending");
    });

    const startTimer = setTimeout(() => {
      if (cancelled) return;
      const drawerRect = drawerEl.getBoundingClientRect();
      const visibleCutoff = drawerRect.bottom - 12;
      let visibleIdx = 0;

      if (typeof window.IntersectionObserver === "function") {
        observer = new window.IntersectionObserver(
          (entries) => {
            const entering = entries
              .filter((entry) => entry.isIntersecting)
              .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            entering.forEach((entry, idx) => {
              observer?.unobserve(entry.target);
              revealDrawerItem(entry.target, idx * 35);
            });
          },
          { root: drawerEl, threshold: 0.15, rootMargin: "0px 0px -8% 0px" },
        );
      }

      for (const el of items) {
        const rect = el.getBoundingClientRect();
        if (rect.top < visibleCutoff && rect.bottom > drawerRect.top) {
          revealDrawerItem(el, visibleIdx * 35);
          visibleIdx += 1;
        } else if (observer) {
          observer.observe(el);
        } else {
          revealDrawerItem(el, 0);
        }
      }
    }, 45);

    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      if (observer) observer.disconnect();
    };
  }, [open, animationsEnabled]);

  const [pageAccessRules, setPageAccessRules] = useState(() => getCachedPageAccessRules());
  const [userPageAccessRules, setUserPageAccessRules] = useState(() => getCachedUserPageAccessRules());
  useEffect(() => {
    const onChanged = (e) => {
      if (e?.detail?.rules) setPageAccessRules(e.detail.rules);
      else setPageAccessRules(getCachedPageAccessRules());
      if (e?.detail?.userRules) setUserPageAccessRules(e.detail.userRules);
      else setUserPageAccessRules(getCachedUserPageAccessRules());
    };
    window.addEventListener(PAGE_ACCESS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PAGE_ACCESS_CHANGED_EVENT, onChanged);
  }, []);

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
    if (path && !allowedPaths.has(path)) {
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
      <header ref={headerRef} className="site-header">
        <div className="top-header">
          <div className="top-header-badges">
            <button
              type="button"
              className="app-version-badge app-version-button"
              onClick={() => setRequirementsOpen(true)}
              title={`App version ${APP_VERSION} · View REQUIREMENTS.md`}
            >
              v{APP_VERSION}
            </button>
            <button
              type="button"
              className={`app-version-badge app-version-button app-location-badge${globalLocation.isLocked ? " is-locked" : ""}`}
              onClick={() => setSettingsOpen(true)}
              title={
                globalLocation.isLocked
                  ? `Location locked to ${globalLocation.name} · Click to change in Settings`
                  : "Location filter: All · Click to change in Settings"
              }
            >
              <MapPin size={11} />
              <span>{globalLocation.isLocked ? globalLocation.name : "All"}</span>
            </button>
          </div>
          <div className="user-header">
            <div className="account-switcher">
              <button
                className="account-switcher-button"
                type="button"
                onClick={() => setAccountMenuOpen((value) => !value)}
                aria-expanded={accountMenuOpen}
                aria-label="Switch account"
              >
                <span className="account-avatar">{fullName.charAt(0).toUpperCase() || "U"}</span>
                <span className="account-switcher-text">
                  <strong>{fullName}</strong>
                  <small>{user?.email || "Current account"}</small>
                </span>
                <ChevronDown size={16} />
              </button>

              {accountMenuOpen ? (
                <>
                  <div className="account-menu" role="menu">
                  <div className="account-menu-title">Accounts</div>

                  {accounts.map((account) => {
                    const accountName = String(
                      account.fullName ||
                        account.full_name ||
                        account.name ||
                        account.email ||
                        "User",
                    ).trim();

                    const isActive = account.id === activeAccountId;

                    return (
                      <button
                        key={account.id}
                        className={`account-menu-item ${isActive ? "active" : ""}`}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          switchAccount?.(account.id);
                        }}
                      >
                        <span className="account-avatar small">
                          {accountName.charAt(0).toUpperCase() || "U"}
                        </span>
                        <span className="account-menu-details">
                          <strong>{accountName}</strong>
                          <small>{account.email}</small>
                        </span>
                        {isActive ? <span className="account-check">✓</span> : null}
                      </button>
                    );
                  })}

                  <div className="account-menu-divider" />

                  <button
                    className="account-menu-action"
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      triggerManualUpdateCheck();
                    }}
                  >
                    <Download size={16} />
                    Check for app update
                  </button>

                  <button
                    className="account-menu-action"
                    type="button"
                    disabled={accounts.length >= MAX_ACCOUNTS}
                    title={
                      accounts.length >= MAX_ACCOUNTS
                        ? `Maximum of ${MAX_ACCOUNTS} logged-in accounts reached`
                        : undefined
                    }
                    onClick={() => {
                      if (accounts.length >= MAX_ACCOUNTS) return;
                      setAccountMenuOpen(false);
                      addAccount?.();
                    }}
                  >
                    <Plus size={16} />
                    {accounts.length >= MAX_ACCOUNTS
                      ? `Max ${MAX_ACCOUNTS} accounts reached`
                      : "Add another account"}
                  </button>

                  <button
                    className="account-menu-action"
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      logout?.();
                    }}
                  >
                    <LogOut size={16} />
                    Sign out this account
                  </button>

                  {accounts.length > 1 ? (
                    <button
                      className="account-menu-action danger"
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        logoutAll?.();
                      }}
                    >
                      <LogOut size={16} />
                      Sign out all accounts
                    </button>
                  ) : null}
                  </div>
                </>
              ) : null}
            </div>

            <span className="role-pill">{user?.role || ""}</span>

            <button
              className="header-button"
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={17} />
            </button>

            <button className="header-button" onClick={logout} title="Logout" aria-label="Logout">
              <LogOut size={17} />
            </button>
          </div>
        </div>

        <div
          className="brand-row"
          style={{
            position: "relative",
            zIndex: 2,
            paddingLeft: "64px",
          }}
        >
          <div className="brand-mark">
            <img
              src={logoSrc || "/logo.png"}
              width="36"
              height="36"
              alt="Organization"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith("/logo.png")) {
                  setLogoSrc("/logo.png");
                }
              }}
            />
                      <RoleLogoBadge size="sm" />
          </div>

          <div className="brand-copy">
            <strong
              title={
                import.meta.env.VITE_ORGANIZATION_NAME || "West Bengal Forum for Mental Health"
              }
            >
              {import.meta.env.VITE_ORGANIZATION_NAME || "West Bengal Forum for Mental Health"}
            </strong>

            <span>
              {(() => {
                const baseTitle = APP_ROLE_LABEL ? `Daily Expenses ${APP_ROLE_LABEL}` : "Daily Expenses";
                const appTitle = isOffline ? `${baseTitle} (Offline)` : baseTitle;
                return currentPageName ? `${appTitle} · ${currentPageName}` : appTitle;
              })()}
            </span>
          </div>
        </div>
        {apkDownload.downloading ? (
          <div
            className="header-apk-progress"
            role="progressbar"
            aria-label={
              apkDownload.version
                ? `Downloading app update v${apkDownload.version}`
                : "Downloading app update"
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={
              apkDownload.percent >= 0
                ? Math.min(100, Math.max(0, Math.round(apkDownload.percent)))
                : undefined
            }
            title={
              apkDownload.percent >= 0
                ? `Downloading update${apkDownload.version ? ` v${apkDownload.version}` : ""} (${Math.round(apkDownload.percent)}%)`
                : `Downloading update${apkDownload.version ? ` v${apkDownload.version}` : ""}…`
            }
          >
            <div
              className={`header-apk-progress-fill${apkDownload.percent < 0 ? " is-indeterminate" : ""}`}
              style={
                apkDownload.percent >= 0
                  ? { width: `${Math.min(100, Math.max(0, apkDownload.percent))}%` }
                  : undefined
              }
            />
          </div>
        ) : null}
      </header>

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

      <aside ref={drawerRef} className={`navigation-drawer ${open ? "open" : ""}`}>
        <div className="drawer-title">Navigation</div>

        <div className="drawer-tree-root">
          {showNoOfflinePagesState ? (
            <div
              className="muted"
              style={{
                padding: "16px 12px",
                fontSize: "0.88rem",
                lineHeight: 1.5,
                textAlign: "center",
              }}
            >
              You have no page to show in offline mode.
            </div>
          ) : null}
          {groupedNavigation.map((groupEntry) => {
            const isCollapsed = collapsibleEnabled && Boolean(collapsedGroups[groupEntry.group]);
            return (
              <div key={groupEntry.group} className="drawer-group">
                <button
                  type="button"
                  className="drawer-section-toggle drawer-folder-row"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleGroup(groupEntry.group)}
                >
                  <span className="drawer-folder-label">
                    <ChevronRight
                      size={14}
                      className={`drawer-chevron${!isCollapsed ? " is-open" : ""}`}
                    />
                    {isCollapsed ? (
                      <Folder size={15} className="drawer-folder-icon" />
                    ) : (
                      <FolderOpen size={15} className="drawer-folder-icon" />
                    )}
                    <span>{groupEntry.group}</span>
                  </span>
                </button>
                <div
                  className={`drawer-collapse${!isCollapsed ? " is-open" : ""}`}
                  aria-hidden={isCollapsed}
                >
                  <div className="drawer-collapse-inner">
                    {(() => {
                      const directItems = groupEntry.items.filter((it) => !it.subGroup);
                      const subGroupMap = new Map();
                      for (const it of groupEntry.items) {
                        if (!it.subGroup) continue;
                        if (!subGroupMap.has(it.subGroup)) subGroupMap.set(it.subGroup, []);
                        subGroupMap.get(it.subGroup).push(it);
                      }
                      return (
                        <div className="drawer-tree-children">
                          {directItems.map((item) => {
                            const Icon = item.icon;
                            return (
                              <button
                                key={item.path}
                                type="button"
                                className={`drawer-tree-leaf${isNavItemActive(item) ? " active" : ""}`}
                                tabIndex={isCollapsed ? -1 : 0}
                                onClick={() => navigate(item.path)}
                              >
                                <Icon size={16} className="drawer-leaf-icon" />
                                <span>{item.label}</span>
                              </button>
                            );
                          })}
                          {Array.from(subGroupMap.entries()).map(([subName, subItems]) => {
                            const subKey = `${groupEntry.group}:${subName}`;
                            const isSubCollapsed = collapsibleEnabled && Boolean(collapsedGroups[subKey]);
                            return (
                              <div key={subKey} className="drawer-subgroup">
                                <button
                                  type="button"
                                  className="drawer-section-toggle drawer-subsection-toggle drawer-folder-row"
                                  aria-expanded={!isSubCollapsed}
                                  onClick={() => toggleGroup(subKey)}
                                >
                                  <span className="drawer-folder-label">
                                    <ChevronRight
                                      size={13}
                                      className={`drawer-chevron${!isSubCollapsed ? " is-open" : ""}`}
                                    />
                                    {isSubCollapsed ? (
                                      <Folder size={14} className="drawer-folder-icon" />
                                    ) : (
                                      <FolderOpen size={14} className="drawer-folder-icon" />
                                    )}
                                    <span>{subName}</span>
                                  </span>
                                </button>
                                <div
                                  className={`drawer-collapse${!isSubCollapsed ? " is-open" : ""}`}
                                  aria-hidden={isSubCollapsed}
                                >
                                  <div className="drawer-collapse-inner">
                                    <div className="drawer-tree-children is-sub">
                                      {subItems.map((item) => {
                                        const Icon = item.icon;
                                        return (
                                          <button
                                            key={item.path}
                                            type="button"
                                            className={`drawer-tree-leaf drawer-subitem${isNavItemActive(item) ? " active" : ""}`}
                                            tabIndex={isCollapsed || isSubCollapsed ? -1 : 0}
                                            onClick={() => navigate(item.path)}
                                          >
                                            <Icon size={15} className="drawer-leaf-icon" />
                                            <span>{item.label}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="drawer-foot">
          <KeyRound size={15} />
          Permission-based access
        </div>
      </aside>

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
      <Modal
        open={settingsOpen}
        title="Settings"
        onClose={() => setSettingsOpen(false)}
        footer={
          <button
            className="primary"
            type="button"
            onClick={() => setSettingsOpen(false)}
          >
            Done
          </button>
        }
      >
        <div className="settings-modal-list">
          <div className="settings-row settings-theme-section">
            <div className="settings-row-info">
              <strong>Location Filter</strong>
              <span>
                Select a location to lock all pages to that location (disables page location
                dropdowns, tabs, and GPS), or choose All.
              </span>
            </div>
            <div className="settings-location-tabs" role="tablist" aria-label="Location Filter">
              <button
                type="button"
                role="tab"
                aria-selected={!globalLocation.isLocked}
                className={`settings-location-tab${!globalLocation.isLocked ? " active" : ""}`}
                onClick={() => {
                  setGlobalLocationFilter({ id: "", name: "All" });
                  triggerHaptic("light");
                }}
              >
                <MapPin size={13} />
                <span>All</span>
              </button>
              {settingsLocations.map((loc) => {
                const locIdStr = String(loc.id);
                const isSelected = globalLocation.isLocked && globalLocation.id === locIdStr;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    className={`settings-location-tab${isSelected ? " active" : ""}`}
                    onClick={() => {
                      setGlobalLocationFilter({ id: locIdStr, name: loc.name });
                      triggerHaptic("light");
                    }}
                  >
                    <MapPin size={13} />
                    <span>{loc.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="settings-row settings-theme-section">
            <div className="settings-row-info">
              <strong>Everyday Theme</strong>
              <span>Choose one high-contrast Light or Dark theme for regular days.</span>
            </div>
            <div className="settings-theme-groups" role="radiogroup" aria-label="Everyday theme">
              {BASE_THEME_GROUPS.map((group) => (
                <div key={group.mode} className="settings-theme-group">
                  <span className="settings-theme-group-label">{group.label}</span>
                  <div className="settings-theme-grid">
                    {group.options.map((opt) => {
                      const active = themeId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`settings-theme-chip${active ? " active" : ""}`}
                          onClick={() => setThemeId(opt.id)}
                        >
                          <span
                            className="settings-theme-swatch"
                            style={{ background: opt.swatch }}
                            aria-hidden="true"
                          />
                          <span>{opt.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="settings-row settings-theme-section">
            <div className="settings-row-info">
              <strong>Holiday &amp; Sunday Theme</strong>
              <span>
                {holidayActive
                  ? "Active today — applied automatically on Sundays and holidays."
                  : "Applies automatically on Sundays and holidays only."}
              </span>
            </div>
            <div className="settings-theme-groups" role="radiogroup" aria-label="Holiday and Sunday theme">
              <div className="settings-theme-group">
                <span className="settings-theme-group-label">
                  {activeBaseTheme.dark ? "Dark Holiday" : "Light Holiday"}
                </span>
                <div className="settings-theme-grid">
                  {compatibleHolidayThemes.map((opt) => {
                    const active = activeHolidayTheme.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`settings-theme-chip${active ? " active" : ""}`}
                        onClick={() => setHolidayThemeId(opt.id)}
                      >
                        <span
                          className="settings-theme-swatch"
                          style={{ background: opt.swatch }}
                          aria-hidden="true"
                        />
                        <span>{opt.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Animations</strong>
              <span>Start or stop UI transitions and motion effects.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Animations">
              <button
                type="button"
                className={animationsEnabled ? "active" : ""}
                onClick={() => setAnimationsEnabled(true)}
                aria-pressed={animationsEnabled}
              >
                <PlayCircle size={15} />
                <span>Start</span>
              </button>
              <button
                type="button"
                className={!animationsEnabled ? "active" : ""}
                onClick={() => setAnimationsEnabled(false)}
                aria-pressed={!animationsEnabled}
              >
                <PauseCircle size={15} />
                <span>Stop</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Collapsibility</strong>
              <span>Allow or disable collapsing sections and menus across the app.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Collapsibility">
              <button
                type="button"
                className={collapsibleEnabled ? "active" : ""}
                onClick={() => setCollapsibleEnabled(true)}
                aria-pressed={collapsibleEnabled}
              >
                <Minimize2 size={15} />
                <span>Collapsible</span>
              </button>
              <button
                type="button"
                className={!collapsibleEnabled ? "active" : ""}
                onClick={() => setCollapsibleEnabled(false)}
                aria-pressed={!collapsibleEnabled}
              >
                <Maximize2 size={15} />
                <span>Non-collapsible</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Gestures</strong>
              <span>Enable or pause swipe, long-press pagination, pinch zoom, and magnifier gestures.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Gestures">
              <button
                type="button"
                className={gesturesEnabled ? "active" : ""}
                onClick={() => setGesturesEnabledState(true)}
                aria-pressed={gesturesEnabled}
              >
                <PlayCircle size={15} />
                <span>Active</span>
              </button>
              <button
                type="button"
                className={!gesturesEnabled ? "active" : ""}
                onClick={() => setGesturesEnabledState(false)}
                aria-pressed={!gesturesEnabled}
              >
                <PauseCircle size={15} />
                <span>Paused</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Haptic Feedback</strong>
              <span>
                Trigger subtle vibration on Android for key actions like purchases, stock-outs, and
                Undo.
              </span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Haptic Feedback">
              <button
                type="button"
                className={hapticsEnabled ? "active" : ""}
                onClick={() => {
                  setHapticsEnabledState(true);
                  applyHapticsEnabled(true);
                  triggerHaptic("light");
                }}
                aria-pressed={hapticsEnabled}
              >
                <PlayCircle size={15} />
                <span>On</span>
              </button>
              <button
                type="button"
                className={!hapticsEnabled ? "active" : ""}
                onClick={() => {
                  setHapticsEnabledState(false);
                  applyHapticsEnabled(false);
                }}
                aria-pressed={!hapticsEnabled}
              >
                <PauseCircle size={15} />
                <span>Off</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Pagination</strong>
              <span>Paginate lists or show all items at once without pagination.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Pagination">
              <button
                type="button"
                className={paginationEnabled ? "active" : ""}
                onClick={() => setPaginationEnabledState(true)}
                aria-pressed={paginationEnabled}
              >
                <Minimize2 size={15} />
                <span>Paginated</span>
              </button>
              <button
                type="button"
                className={!paginationEnabled ? "active" : ""}
                onClick={() => setPaginationEnabledState(false)}
                aria-pressed={!paginationEnabled}
              >
                <Maximize2 size={15} />
                <span>Show all</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Raja Chatbot</strong>
              <span>Show or hide the floating Raja assistant button.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Raja Chatbot">
              <button
                type="button"
                className={rajaVisible ? "active" : ""}
                onClick={() => setRajaVisible(true)}
                aria-pressed={rajaVisible}
              >
                <PlayCircle size={15} />
                <span>Show</span>
              </button>
              <button
                type="button"
                className={!rajaVisible ? "active" : ""}
                onClick={() => setRajaVisible(false)}
                aria-pressed={!rajaVisible}
              >
                <PauseCircle size={15} />
                <span>Hide</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Auto Update</strong>
              <span>Automatically check for and download new Android APK updates on startup.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Auto Update">
              <button
                type="button"
                className={autoUpdateEnabled ? "active" : ""}
                onClick={() => setAutoUpdateEnabled(true)}
                aria-pressed={autoUpdateEnabled}
              >
                <PlayCircle size={15} />
                <span>Active</span>
              </button>
              <button
                type="button"
                className={!autoUpdateEnabled ? "active" : ""}
                onClick={() => setAutoUpdateEnabled(false)}
                aria-pressed={!autoUpdateEnabled}
              >
                <PauseCircle size={15} />
                <span>Stopped</span>
              </button>
            </div>
          </div>

          {user?.id ? (
            <div className="settings-row">
              <div className="settings-row-info">
                <strong>Page View</strong>
                <span>
                  {isMinimalPagesActive
                    ? "Showing configured minimal pages. Switch to All pages to restore normal view."
                    : "Switch between configured minimal pages or all pages for your role."}
                </span>
              </div>
              <div className="settings-segmented" role="group" aria-label="Page View">
                <button
                  type="button"
                  className={isMinimalPagesActive ? "active" : ""}
                  onClick={() => setMinimalPages(true)}
                  aria-pressed={isMinimalPagesActive}
                >
                  <Minimize2 size={15} />
                  <span>Minimal pages</span>
                </button>
                <button
                  type="button"
                  className={!isMinimalPagesActive ? "active" : ""}
                  onClick={() => setMinimalPages(false)}
                  aria-pressed={!isMinimalPagesActive}
                >
                  <Maximize2 size={15} />
                  <span>All pages</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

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
