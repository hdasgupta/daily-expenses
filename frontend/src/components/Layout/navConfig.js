/**
 * @file frontend/src/components/Layout/navConfig.js
 * @description Navigation items catalog, permission/role filtering, logo URL resolver, and theme definitions.
 */

import { resolveRolePageOverride } from "../../lib/pageAccess";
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

export const OFFLINE_ALLOWED_PATHS = new Set([
  "/marketing-list",
  "/add-expense",
  "/inventory",
  "/stock-movements",
  "/diet-chart",
  "/food-chart",
  "/recipe-master",
  "/recipe-request",
]);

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
    label: "Daily Diet",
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
    label: "Diet Chart",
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
    subGroup: "Monthly & Audit",
    path: "/approval-queue",
    label: "Approval Queue",
    icon: ShieldCheck,
    permission: "report",
    managerOrAdminOnly: true,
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
    group: "Manipulation",
    path: "/stock-movements",
    label: "Stock Movements",
    icon: Activity,
    permission: "add-expense",
    managerOrAdminOnly: true,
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

export function normalizePermissions(permissions) {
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

export function resolveOrganizationLogoUrl(rawUrl) {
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

export const BASE_THEME_GROUPS = [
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

export const BASE_THEMES = BASE_THEME_GROUPS.flatMap((g) => g.options);

export const HOLIDAY_THEME_OPTIONS = [
  { id: "holiday-crimson", name: "Crimson Festive", dark: false, holiday: true, swatch: "linear-gradient(135deg, #ffe6ea 45%, #b91c3a 55%)" },
  { id: "holiday-marigold", name: "Royal Marigold", dark: false, holiday: true, swatch: "linear-gradient(135deg, #fef0c7 45%, #b45309 55%)" },
  { id: "holiday-night", name: "Holiday Night", dark: true, holiday: true, swatch: "linear-gradient(135deg, #1c0e14 45%, #fb7185 55%)" },
  { id: "holiday-amber", name: "Festive Amber", dark: true, holiday: true, swatch: "linear-gradient(135deg, #1c1306 45%, #fbbf24 55%)" },
];
