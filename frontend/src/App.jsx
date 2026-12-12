import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import Layout, { getNavigationItems } from "./components/Layout";
import Loader from "./components/Loader";
import Toast from "./components/Toast";
import ScreenMagnifier from "./components/ScreenMagnifier";
import Modal from "./components/Modal";
import RouteErrorBoundary from "./components/RouteErrorBoundary";
import Login from "./pages/Login";

const CHUNK_RELOAD_KEY = "daily-expenses:chunk-reload-at";

function isChunkLoadError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed") ||
    msg.includes("error loading dynamically imported module") ||
    msg.includes("loading chunk")
  );
}

function lazyWithRetry(importer) {
  return lazy(async () => {
    try {
      const mod = await importer();
      if (!mod || !mod.default) {
        throw new Error("Failed to fetch dynamically imported module: empty module");
      }
      return mod;
    } catch (error) {
      if (isChunkLoadError(error) && typeof window !== "undefined") {
        try {
          const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
          if (!lastReload || Date.now() - lastReload > 60000) {
            sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
            const url = new URL(window.location.href);
            url.searchParams.set("_v", String(Date.now()));
            window.location.replace(url.toString());
            return await new Promise((_, reject) => {
              setTimeout(() => reject(error), 8000);
            });
          }
        } catch {
          // Fall through and let RouteErrorBoundary display Reload button
        }
      }
      throw error;
    }
  });
}

import Expense from "./pages/Expense";
import Inventory from "./pages/Inventory";
import Survivors from "./pages/Survivors";
import CategoriesItems from "./pages/CategoriesItems";
import IngredientMappings from "./pages/IngredientMappings";
import SimilarItems from "./pages/SimilarItems";
import Units from "./pages/Units";
import BulkUpload from "./pages/BulkUpload";
import Reports from "./pages/Reports";
import ReportDrilldown from "./pages/ReportDrilldown";
import SurvivorMonthlyReport from "./pages/SurvivorMonthlyReport";
import Dashboard from "./pages/Dashboard";
import PriceTrend from "./pages/PriceTrend";
import OrderFrequency from "./pages/OrderFrequency";
import RecipeFrequency from "./pages/RecipeFrequency";
import RecipeCostHub from "./pages/RecipeCostHub";
import WeeklyRecipeCost from "./pages/WeeklyRecipeCost";
import WeeklyRecipeCostDrilldown from "./pages/WeeklyRecipeCostDrilldown";
import DashboardDetail from "./pages/DashboardDetail";
import DashboardDrilldown from "./pages/DashboardDrilldown";
import Users from "./pages/Users";
import JobStatus from "./pages/JobStatus";
import MarketingList from "./pages/MarketingList";
import MarketingLocations from "./pages/MarketingLocations";
import StockOutReminderSettings from "./pages/StockOutReminderSettings";
import { fetchLocationsWithGps } from "./lib/locationTracker";
import FoodChart from "./pages/FoodChart";
import MarketingVsRecipe from "./pages/MarketingVsRecipe";
import RecipeMaster from "./pages/RecipeMaster";
import { api } from "./lib/api";
import {
  clearAccounts,
  getAccounts,
  getActiveAccountId,
  migrateLegacyTokenAccount,
  removeAccount,
  setActiveAccountId,
  upsertAccount,
} from "./lib/accountStore";

const routes = {
  "/add-expense": {
    component: Expense,
    permission: "add-expense",
  },
  "/inventory": {
    component: Inventory,
    permission: "add-expense",
  },
  "/add-survivor": {
    component: Survivors,
    permission: "add-survivor",
  },
  "/add-item": {
    component: CategoriesItems,
    permission: "add-item",
  },
  "/ingredient-mappings": {
    component: IngredientMappings,
    permission: "add-item",
  },
  "/similar-items": {
    component: SimilarItems,
    permission: "add-item",
  },
  "/add-unit": {
    component: Units,
    permission: "add-unit",
  },
  "/bulk-upload-expenses": {
    component: BulkUpload,
    permission: "bulk-upload-expenses",
    type: "expenses",
  },
  "/bulk-upload-categories-items": {
    component: BulkUpload,
    permission: "bulk-upload-categories-items",
    type: "categories-items",
  },
  "/report": {
    component: Reports,
    permission: "report",
  },
  "/report/drilldown": {
    component: ReportDrilldown,
    permission: "report",
  },
  "/survivor-monthly-report": {
    component: SurvivorMonthlyReport,
    permission: "report",
  },
  "/dashboard": {
    component: Dashboard,
    permission: "dashboard",
  },
  "/price-trend": {
    component: PriceTrend,
    permission: "dashboard",
  },
  "/order-frequency": {
    component: OrderFrequency,
    permission: "dashboard",
  },
  "/ingredient-frequency": {
    component: RecipeFrequency,
    permission: "dashboard",
  },
  "/recipe-frequency": {
    component: RecipeFrequency,
    permission: "dashboard",
  },
  "/recipe-cost": {
    component: RecipeCostHub,
    permission: "dashboard",
  },
  "/recipe-cost/daily": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "daily",
  },
  "/recipe-cost/weekly": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "weekly",
  },
  "/recipe-cost/monthly": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "monthly",
  },
  "/recipe-cost/yearly": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "yearly",
  },
  "/recipe-cost/drilldown": {
    component: WeeklyRecipeCostDrilldown,
    permission: "dashboard",
  },
  "/weekly-recipe-cost": {
    component: WeeklyRecipeCost,
    permission: "dashboard",
    period: "weekly",
  },
  "/weekly-recipe-cost/drilldown": {
    component: WeeklyRecipeCostDrilldown,
    permission: "dashboard",
    period: "weekly",
  },
  "/add-user": {
    component: Users,
    permission: "add-user",
  },
  "/job-status": {
    component: JobStatus,
    permission: "job-status",
  },
  "/marketing-list": { component: MarketingList, permission: "add-expense" },
  "/marketing-locations": { component: MarketingLocations, permission: "add-expense" },
  "/stock-out-reminder-times": { component: StockOutReminderSettings, permission: "add-expense" },
  "/food-chart": { component: FoodChart, permission: "add-expense" },
  "/recipe-vs-stock": { component: MarketingVsRecipe, permission: "add-expense" },
  "/marketing-vs-recipe": { component: MarketingVsRecipe, permission: "add-expense" },
  "/recipe-master": { component: RecipeMaster, permission: "add-expense" },
};

const PERMISSIONS_BY_ROLE = {
  admin: [
    "add-expense",
    "add-survivor",
    "add-item",
    "add-unit",
    "bulk-upload-expenses",
    "bulk-upload-categories-items",
    "report",
    "dashboard",
    "add-user",
    "job-status",
    "marketing-list",
  ],
  manager: [
    "add-expense",
    "add-survivor",
    "add-item",
    "add-unit",
    "report",
    "dashboard",
    "job-status",
    "marketing-list",
  ],
  editor: ["add-expense", "marketing-list"],
};

const LAST_AUTHENTICATED_PATH_KEY = "daily-expenses:last-authenticated-path";
const NAV_HISTORY_KEY = "daily-expenses:nav-history";
const MAX_NAV_HISTORY = 50;

function readNavHistory() {
  try {
    const raw = localStorage.getItem(NAV_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((p) => String(p || "").trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function writeNavHistory(stack) {
  try {
    localStorage.setItem(NAV_HISTORY_KEY, JSON.stringify(stack.slice(-MAX_NAV_HISTORY)));
  } catch {
    // Ignore storage failures
  }
}

function pushNavHistoryEntry(url) {
  const clean = String(url || "").trim();
  if (!clean || clean === "/") return;
  const stack = readNavHistory();
  if (stack[stack.length - 1] !== clean) {
    stack.push(clean);
    writeNavHistory(stack);
  }
}

function normalizePath(pathname) {
  const cleanPath = String(pathname || "/").split("?")[0];
  const result = cleanPath.replace(/\/+/g, "/").replace(/\/$/, "");

  return result || "/";
}

function currentLocation() {
  const pathname = normalizePath(window.location.pathname);

  const search = String(window.location.search || "");

  return `${pathname}${search}`;
}

function isCapacitorNative() {
  if (typeof window === "undefined") {
    return false;
  }

  const capacitor = window.Capacitor;

  if (capacitor) {
    try {
      if (typeof capacitor.isNativePlatform === "function" && capacitor.isNativePlatform()) {
        return true;
      }

      if (typeof capacitor.getPlatform === "function" && capacitor.getPlatform() !== "web") {
        return true;
      }

      if (capacitor.isNativePlatform === true) {
        return true;
      }
    } catch {
      // Continue with fallback detection.
    }
  }

  const userAgent = String(window.navigator?.userAgent || "").toLowerCase();

  if (
    userAgent.includes("android") &&
    (userAgent.includes("wv") || userAgent.includes("capacitor"))
  ) {
    return true;
  }

  const protocol = String(window.location.protocol || "").toLowerCase();

  return protocol === "capacitor:" || protocol === "ionic:";
}

function getStoredAuthenticatedPath() {
  try {
    const value = String(localStorage.getItem(LAST_AUTHENTICATED_PATH_KEY) || "").trim();

    return value || null;
  } catch {
    return null;
  }
}

let lastSyncedServerPath = "";

function syncLastOpenedPageToServer(path) {
  const normalizedPath = String(path || "").trim();
  if (!normalizedPath || normalizedPath === "/" || !localStorage.getItem("token")) {
    return;
  }
  if (lastSyncedServerPath === normalizedPath) {
    return;
  }
  lastSyncedServerPath = normalizedPath;
  api("/me/last-page", {
    method: "PUT",
    body: JSON.stringify({ path: normalizedPath }),
    silent: true,
    silentToast: true,
  }).catch(() => {});
}

function storeAuthenticatedPath(path, syncServer = true) {
  try {
    const normalizedPath = String(path || "").trim();

    if (!normalizedPath || normalizedPath === "/") {
      return;
    }

    localStorage.setItem(LAST_AUTHENTICATED_PATH_KEY, normalizedPath);
    if (syncServer) {
      syncLastOpenedPageToServer(normalizedPath);
    }
  } catch {
    // Ignore storage failures.
  }
}

function clearStoredAuthenticatedPath() {
  try {
    localStorage.removeItem(LAST_AUTHENTICATED_PATH_KEY);
    localStorage.removeItem(NAV_HISTORY_KEY);
  } catch {
    // Ignore storage failures.
  }
}

function normalizePermissions(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizePermissions(item));
  }

  if (typeof value === "string") {
    let text = value.trim();

    if (!text) {
      return [];
    }

    /*
     * PostgreSQL array:
     * {add-expense,add-item,report}
     */
    if (text.startsWith("{") && text.endsWith("}")) {
      text = text.slice(1, -1);
    }

    /*
     * JSON array:
     * ["add-expense","report"]
     */
    if (text.startsWith("[") && text.endsWith("]")) {
      try {
        const parsed = JSON.parse(text);

        if (Array.isArray(parsed)) {
          return normalizePermissions(parsed);
        }
      } catch {
        // Continue with string parsing.
      }
    }

    /*
     * PostgreSQL array values may contain
     * quoted items.
     */
    return text.split(",").flatMap((item) => {
      const cleaned = item
        .trim()
        .replace(/^["']|["']$/g, "")
        .replace(/^\{|\}$/g, "")
        .trim();

      return cleaned ? [cleaned] : [];
    });
  }

  if (value && typeof value === "object") {
    if (Array.isArray(value.permissions)) {
      return normalizePermissions(value.permissions);
    }

    /*
     * Support objects such as:
     * { "add-expense": true, "report": true }
     */
    const enabled = Object.entries(value)
      .filter(([, enabledValue]) => enabledValue === true)
      .map(([permission]) => permission);

    if (enabled.length) {
      return enabled;
    }
  }

  return [];
}

function normalizeUser(rawUser) {
  if (!rawUser || typeof rawUser !== "object") {
    return null;
  }

  const role = String(rawUser.role || "")
    .trim()
    .toLowerCase();

  let permissions = normalizePermissions(rawUser.permissions);

  if (permissions.length === 0 && PERMISSIONS_BY_ROLE[role]) {
    permissions = [...PERMISSIONS_BY_ROLE[role]];
  }

  return {
    ...rawUser,
    role,
    permissions,
  };
}

function routeForPath(path) {
  if (routes[path]) {
    return routes[path];
  }

  if (path.startsWith("/dashboard/report/")) {
    return {
      component: DashboardDetail,
      permission: "dashboard",
    };
  }

  if (path.startsWith("/dashboard/drilldown/")) {
    return {
      component: DashboardDrilldown,
      permission: "dashboard",
    };
  }

  return null;
}

function isAuthenticatedRoute(path) {
  return Boolean(routeForPath(normalizePath(path)));
}

export default function App() {
  const [path, setPath] = useState(() => normalizePath(window.location.pathname));

  const [user, setUser] = useState(null);

  const [accounts, setAccounts] = useState(() => getAccounts());

  const [addingAccount, setAddingAccount] = useState(false);

  const [checking, setChecking] = useState(true);

  const [rawMe, setRawMe] = useState(null);
  const [stockOutReminder, setStockOutReminder] = useState(null);
  const stockOutReminderDismissedSigRef = useRef("");

  useEffect(() => {
    const storedAccounts = getAccounts();
    const activeAccountId = getActiveAccountId();
    const activeAccount = storedAccounts.find((account) => account.id === activeAccountId);

    setAccounts(storedAccounts);

    if (activeAccount?.token) {
      localStorage.setItem("token", activeAccount.token);
    }
  }, []);

  /*
   * Restore the last authenticated
   * application page on Android/native.
   *
   * This is especially important when
   * Android recreates the WebView after
   * the app has been idle/backgrounded.
   */
  useEffect(() => {
    if (!isCapacitorNative()) {
      return;
    }

    const currentPath = normalizePath(window.location.pathname);

    if (currentPath !== "/" && isAuthenticatedRoute(currentPath)) {
      storeAuthenticatedPath(currentLocation());

      return;
    }

    const token = localStorage.getItem("token");

    if (!token) {
      return;
    }

    const savedPath = getStoredAuthenticatedPath();

    if (!savedPath || savedPath === "/") {
      return;
    }

    const [savedRawPath] = savedPath.split("?");

    const normalizedSavedPath = normalizePath(savedRawPath);

    if (!isAuthenticatedRoute(normalizedSavedPath)) {
      return;
    }

    window.history.replaceState({}, "", savedPath);

    setPath(normalizedSavedPath);
  }, []);

  /*
   * Keep the current authenticated
   * location persisted while the app is
   * being used.
   */
  useEffect(() => {
    if (!user) {
      return;
    }

    if (isAuthenticatedRoute(path)) {
      const loc = currentLocation();
      storeAuthenticatedPath(loc);
      pushNavHistoryEntry(loc);
    }
  }, [path, user]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.__dailyExpensesGoBack = () => {
      if (!user) return false;
      const stack = readNavHistory();
      const current = currentLocation();
      while (stack.length && stack[stack.length - 1] === current) {
        stack.pop();
      }
      while (stack.length) {
        const prevUrl = stack.pop();
        const [rawPrevPath] = String(prevUrl || "").split("?");
        const normalizedPrev = normalizePath(rawPrevPath);
        const prevRoute = routeForPath(normalizedPrev);
        if (prevRoute && normalizePermissions(user?.permissions).includes(prevRoute.permission)) {
          writeNavHistory(stack);
          window.history.replaceState({}, "", prevUrl);
          setPath(normalizedPrev);
          storeAuthenticatedPath(prevUrl);
          return true;
        }
      }
      writeNavHistory([]);
      return false;
    };
    return () => {
      try {
        delete window.__dailyExpensesGoBack;
      } catch {
        window.__dailyExpensesGoBack = undefined;
      }
    };
  }, [user]);

  /*
   * Global silent scheduler heartbeat: ensures due one-time report emails,
   * custom scheduled dashboard reports, and system recurring emails execute
   * reliably on serverless deployments even when the user is on /report,
   * /dashboard, /add-expense, or any other page besides /job-status.
   */
  useEffect(() => {
    if (!user) return undefined;

    let active = true;
    let inFlight = false;
    let followUpTimer = null;

    const triggerTick = async () => {
      if (!active || inFlight) return;
      if (normalizePath(window.location.pathname) === "/job-status") return;
      inFlight = true;
      try {
        const res = await api("/scheduler/tick", {
          method: "POST",
          silent: true,
          silentToast: true,
          retryTransient: false,
        });
        if (active && res?.hasMoreDueJobs) {
          followUpTimer = setTimeout(() => {
            void triggerTick();
          }, 1500);
        }
      } catch {
        // Ignore silent background scheduler tick errors.
      } finally {
        inFlight = false;
      }
    };

    const initialTimer = setTimeout(() => {
      void triggerTick();
    }, 1000);

    const interval = setInterval(() => {
      void triggerTick();
    }, 20000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void triggerTick();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      clearTimeout(initialTimer);
      clearInterval(interval);
      if (followUpTimer) clearTimeout(followUpTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [user]);

  useEffect(() => {
    const popState = () => {
      const nextPath = normalizePath(window.location.pathname);

      setPath(nextPath);

      if (isCapacitorNative() && localStorage.getItem("token") && isAuthenticatedRoute(nextPath)) {
        storeAuthenticatedPath(currentLocation());
      }
    };

    const expired = (event) => {
      const eventToken = String(event?.detail?.token || "").trim();
      const currentToken = String(localStorage.getItem("token") || "").trim();

      if (eventToken && currentToken && eventToken !== currentToken) {
        return;
      }

      const activeAccountId = getActiveAccountId();
      const remainingAccounts = activeAccountId ? removeAccount(activeAccountId) : getAccounts();

      localStorage.removeItem("token");
      localStorage.removeItem("daily-expenses:error-user");
      clearStoredAuthenticatedPath();

      if (remainingAccounts.length > 0) {
        const nextAccount = remainingAccounts[0];

        setActiveAccountId(nextAccount.id);
        localStorage.setItem("token", nextAccount.token);
        setAccounts(remainingAccounts);
        setRawMe(nextAccount);
        setUser(normalizeUser(nextAccount));
        setAddingAccount(false);

        return;
      }

      setAccounts([]);
      setUser(null);
      setRawMe(null);
      setAddingAccount(false);
      setPath("/");

      window.history.replaceState({}, "", "/");
    };

    const openDeepLink = (rawPath) => {
      if (!rawPath || typeof rawPath !== "string") return;
      const cleanRaw = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
      const normalized = normalizePath(cleanRaw);
      try {
        window.history.replaceState({}, "", cleanRaw);
      } catch {
        // ignore
      }
      setPath(normalized);
      window.__dailyExpensesPendingDeepLink = null;
    };
    window.__dailyExpensesOpenDeepLink = openDeepLink;
    if (window.__dailyExpensesPendingDeepLink) {
      openDeepLink(window.__dailyExpensesPendingDeepLink);
    }

    window.addEventListener("popstate", popState);

    window.addEventListener("app:auth-expired", expired);

    const token = localStorage.getItem("token");

    if (!token) {
      setChecking(false);
    } else {
      api("/me", {
        loadingMessage: "Checking your session…",
      })
        .then((nextUser) => {
          setRawMe(nextUser);

          const normalized = normalizeUser(nextUser);

          console.log("RAW /me RESPONSE:", nextUser);

          console.log("RAW permissions:", nextUser?.permissions);

          console.log("NORMALIZED permissions:", normalized?.permissions);

          setUser(normalized);

          const activeToken = localStorage.getItem("token");
          if (activeToken && normalized?.email) {
            upsertAccount(normalized, activeToken);
            setAccounts(getAccounts());
          } else if (activeToken && getAccounts().length === 0) {
            migrateLegacyTokenAccount(normalized, activeToken);
            setAccounts(getAccounts());
          }

          try {
            localStorage.setItem(
              "daily-expenses:error-user",
              JSON.stringify({
                fullName: normalized?.fullName || normalized?.full_name || null,
                email: normalized?.email || null,
              }),
            );
          } catch {
            // Ignore storage failures; error reporting can still work without user context.
          }

          /*
           * Once authentication has
           * succeeded, restore the last
           * authenticated route if the
           * application was recreated at /.
           */
          if (normalizePath(window.location.pathname) === "/") {
            const savedPath =
              String(normalized?.lastOpenedPath || "").trim() || getStoredAuthenticatedPath();

            if (savedPath && savedPath !== "/") {
              const [savedRawPath] = savedPath.split("?");

              const normalizedSavedPath = normalizePath(savedRawPath);

              const savedRoute = routeForPath(normalizedSavedPath);

              const savedPermissions = normalizePermissions(normalized?.permissions);

              if (savedRoute && savedPermissions.includes(savedRoute.permission)) {
                lastSyncedServerPath = savedPath;
                window.history.replaceState({}, "", savedPath);

                setPath(normalizedSavedPath);
              }
            }
          }
        })
        .catch((error) => {
          /*
           * Only an actual authentication
           * failure should log the user out.
           *
           * A temporary network/backend
           * failure should not destroy the
           * current page or filled form.
           */
          const message = String(error?.message || "").toLowerCase();

          const authenticationFailure =
            message.includes("invalid or expired token") ||
            message.includes("authentication required") ||
            message.includes("account is unavailable") ||
            message.includes("request failed (401)");

          if (authenticationFailure) {
            expired();
          } else {
            /*
             * Keep the authenticated
             * application state if the
             * backend is temporarily
             * unavailable during resume.
             */
            console.warn(
              "Unable to refresh the session while restoring the app. Keeping the current page.",
              error,
            );
          }
        })
        .finally(() => {
          setChecking(false);
        });
    }

    return () => {
      if (window.__dailyExpensesOpenDeepLink === openDeepLink) {
        delete window.__dailyExpensesOpenDeepLink;
      }
      window.removeEventListener("popstate", popState);

      window.removeEventListener("app:auth-expired", expired);
    };
  }, []);

  /*
   * Save the authenticated page when
   * Android sends the WebView into the
   * background or the document becomes
   * hidden.
   */
  useEffect(() => {
    if (!user) {
      return;
    }

    const rememberCurrentPage = () => {
      if (!isCapacitorNative()) {
        return;
      }

      const token = localStorage.getItem("token");

      if (!token || !isAuthenticatedRoute(window.location.pathname)) {
        return;
      }

      storeAuthenticatedPath(currentLocation());
    };

    document.addEventListener("visibilitychange", rememberCurrentPage);

    window.addEventListener("pagehide", rememberCurrentPage);

    return () => {
      document.removeEventListener("visibilitychange", rememberCurrentPage);

      window.removeEventListener("pagehide", rememberCurrentPage);
    };
  }, [user]);

  const permissions = useMemo(() => normalizePermissions(user?.permissions), [user]);

  const allowedItems = useMemo(() => getNavigationItems(permissions), [permissions]);

  useEffect(() => {
    if (checking || !user) {
      return;
    }

    const route = routeForPath(path);

    const allowed = route && permissions.includes(route.permission);

    if (allowed) {
      if (isCapacitorNative()) {
        storeAuthenticatedPath(currentLocation());
      }

      return;
    }

    const fallback = allowedItems[0]?.path;

    if (fallback) {
      window.history.replaceState({}, "", fallback);

      setPath(fallback);

      if (isCapacitorNative()) {
        storeAuthenticatedPath(fallback);
      }
    }
  }, [allowedItems, checking, path, permissions, user]);

  const handleLogin = async (nextUser) => {
    let normalizedUser = normalizeUser(nextUser);

    try {
      const refreshedUser = await api("/me", {
        loadingMessage: "Loading your account…",
        silent: true,
        silentToast: true,
      });

      if (refreshedUser) {
        setRawMe(refreshedUser);

        normalizedUser = normalizeUser(refreshedUser);

        console.log("LOGIN /me RESPONSE:", refreshedUser);

        console.log("LOGIN normalized permissions:", normalizedUser?.permissions);
      }
    } catch {
      /*
       * Keep the successful login
       * response.
       */
    }

    setUser(normalizedUser);

    const activeToken = localStorage.getItem("token");
    if (activeToken) {
      upsertAccount(normalizedUser, activeToken);
      setAccounts(getAccounts());
      setAddingAccount(false);
    }

    try {
      localStorage.setItem(
        "daily-expenses:error-user",
        JSON.stringify({
          fullName: normalizedUser?.fullName || normalizedUser?.full_name || null,
          email: normalizedUser?.email || null,
        }),
      );
    } catch {
      // Ignore storage failures; error reporting can still work without user context.
    }

    const nextPermissions = normalizePermissions(normalizedUser?.permissions);

    const requestedPath = normalizePath(window.location.pathname);

    const requestedRoute = routeForPath(requestedPath);

    const requestedAllowed = requestedRoute && nextPermissions.includes(requestedRoute.permission);

    const serverSavedPath =
      String(normalizedUser?.lastOpenedPath || "").trim() || getStoredAuthenticatedPath();
    const [serverRawPath] = String(serverSavedPath || "").split("?");
    const normalizedServerPath = normalizePath(serverRawPath);
    const serverSavedRoute =
      serverSavedPath && serverSavedPath !== "/" ? routeForPath(normalizedServerPath) : null;
    const serverSavedAllowed =
      serverSavedRoute && nextPermissions.includes(serverSavedRoute.permission);

    const fallback = getNavigationItems(nextPermissions)[0]?.path;

    const destination = requestedAllowed
      ? requestedPath
      : serverSavedAllowed
        ? serverSavedPath
        : fallback;

    if (destination) {
      window.history.replaceState({}, "", destination);

      setPath(normalizePath(String(destination).split("?")[0]));

      storeAuthenticatedPath(destination);
    }
  };

  const navigate = (next) => {
    const [rawPath, search = ""] = String(next || "/").split("?");

    const target = normalizePath(rawPath);

    const route = routeForPath(target);

    if (!route || !permissions.includes(route.permission)) {
      return;
    }

    const url = search ? `${target}?${search}` : target;

    if (target !== "/report" && target !== "/report/drilldown") {
      try {
        sessionStorage.removeItem("reports_drilldown_active_v1");
        sessionStorage.removeItem("reports_return_state_v1");
      } catch {
        // ignore storage errors
      }
    }
    if (!target.startsWith("/recipe-cost") && target !== "/weekly-recipe-cost" && target !== "/weekly-recipe-cost/drilldown") {
      try {
        sessionStorage.removeItem("weekly_recipe_cost_drilldown_active_v1");
        sessionStorage.removeItem("weekly_recipe_cost_return_state_v1");
      } catch {
        // ignore storage errors
      }
    }

    window.history.pushState({}, "", url);

    setPath(target);

    storeAuthenticatedPath(url);
  };

  const logout = () => {
    const activeAccountId = getActiveAccountId();
    const remainingAccounts = activeAccountId ? removeAccount(activeAccountId) : getAccounts();

    clearStoredAuthenticatedPath();
    setAccounts(remainingAccounts);
    setAddingAccount(false);

    if (remainingAccounts.length > 0) {
      const nextAccount = remainingAccounts[0];
      setActiveAccountId(nextAccount.id);
      localStorage.setItem("token", nextAccount.token);
      setRawMe(nextAccount);
      setUser(normalizeUser(nextAccount));
      return;
    }

    localStorage.removeItem("token");
    setUser(null);
    setRawMe(null);
    window.history.replaceState({}, "", "/");
    setPath("/");
  };

  const logoutAll = () => {
    clearAccounts();
    localStorage.removeItem("token");
    localStorage.removeItem("daily-expenses:error-user");
    clearStoredAuthenticatedPath();
    setAccounts([]);
    setAddingAccount(false);
    setUser(null);
    setRawMe(null);
    window.history.replaceState({}, "", "/");
    setPath("/");
  };

  const switchAccount = (accountId) => {
    const nextAccount = getAccounts().find((account) => account.id === accountId);

    if (!nextAccount) {
      return;
    }

    setActiveAccountId(nextAccount.id);
    localStorage.setItem("token", nextAccount.token);
    setAccounts(getAccounts());
    setRawMe(nextAccount);
    setUser(normalizeUser(nextAccount));
    setAddingAccount(false);

    const nextPermissions = normalizePermissions(nextAccount.permissions);
    const currentRoute = routeForPath(path);

    if (!currentRoute || !nextPermissions.includes(currentRoute.permission)) {
      const fallback = getNavigationItems(nextPermissions)[0]?.path;
      if (fallback) {
        window.history.replaceState({}, "", fallback);
        setPath(fallback);
      }
    }
  };

  const addAccount = () => {
    setAddingAccount(true);
  };

  const cancelAddAccount = () => {
    setAddingAccount(false);
  };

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

  if (checking) {
    return (
      <>
        <Loader />
        <Toast />
      <ScreenMagnifier />

        <div className="auth-loading">
          <div className="card">Checking your session…</div>
        </div>
      </>
    );
  }

  if (!user || addingAccount) {
    return (
      <>
        <Loader />
        <Toast />
      <ScreenMagnifier />

        <Login
          onLogin={handleLogin}
          onCancel={user ? cancelAddAccount : null}
          initialPath={path}
          isAddingAccount={Boolean(user && addingAccount)}
        />
      </>
    );
  }

  const route = routeForPath(path);

  const fallbackPath = allowedItems[0]?.path;

  const Component = route?.component || (fallbackPath ? routes[fallbackPath]?.component : null);

  /*
   * Temporary diagnostic screen.
   *
   * This lets us see exactly what Android
   * received from /me if the permission
   * list is still empty.
   */
  if (!Component) {
    return (
      <>
        <Loader />
        <Toast />
      <ScreenMagnifier />

        <div className="auth-loading">
          <div
            className="card"
            style={{
              maxWidth: "900px",
              margin: "20px auto",
            }}
          >
            <h2>Navigation diagnostic</h2>

            <p>The application received the following user data:</p>

            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                textAlign: "left",
                padding: "12px",
                borderRadius: "8px",
                background: "rgba(127,127,127,0.12)",
              }}
            >
              {JSON.stringify(rawMe, null, 2)}
            </pre>

            <h3>Normalized permissions</h3>

            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                textAlign: "left",
                padding: "12px",
                borderRadius: "8px",
                background: "rgba(127,127,127,0.12)",
              }}
            >
              {JSON.stringify(permissions, null, 2)}
            </pre>

            <h3>Navigation items</h3>

            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                textAlign: "left",
                padding: "12px",
                borderRadius: "8px",
                background: "rgba(127,127,127,0.12)",
              }}
            >
              {JSON.stringify(
                allowedItems.map((item) => ({
                  path: item.path,
                  permission: item.permission,
                })),
                null,
                2,
              )}
            </pre>

            <button
              className="primary"
              type="button"
              onClick={() => {
                localStorage.removeItem("token");

                clearStoredAuthenticatedPath();

                setUser(null);
                setRawMe(null);
                setPath("/");

                window.history.replaceState({}, "", "/");
              }}
            >
              Return to login
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Loader />
      <Toast />
      <ScreenMagnifier />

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

      <Layout
        user={user}
        path={path}
        navigate={navigate}
        logout={logout}
        logoutAll={logoutAll}
        accounts={accounts}
        activeAccountId={getActiveAccountId()}
        switchAccount={switchAccount}
        addAccount={addAccount}
      >
        <RouteErrorBoundary>
          <Suspense
            fallback={
              <div className="card" style={{ padding: "24px", textAlign: "center" }}>
                Loading page…
              </div>
            }
          >
            <Component key={path} type={route?.type} period={route?.period} navigate={navigate} user={user} />
          </Suspense>
        </RouteErrorBoundary>
      </Layout>
    </>
  );
}
