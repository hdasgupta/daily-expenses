/**
 * @file frontend/src/App.jsx
 * @description Source module for App.
 * @exports App
 */

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Layout, { getNavigationItems } from "./components/Layout/Layout";
import Loader from "./components/Loader/Loader";
import Toast from "./components/Toast/Toast";
import ScreenMagnifier from "./components/ScreenMagnifier/ScreenMagnifier";
import MandatoryFieldFeedback from "./components/MandatoryFieldFeedback/MandatoryFieldFeedback";
import ReminderModal from "./components/ReminderModal/ReminderModal";
import MissingStockOutBlocker from "./components/MissingStockOutBlocker/MissingStockOutBlocker";
import RouteErrorBoundary from "./components/RouteErrorBoundary/RouteErrorBoundary";
import Login from "./pages/Login/Login";
import { api, showToast } from "./lib/api";
import { isAuthenticatedRoute, routeForPath, routes } from "./config/routes";
import {
  PAGE_ACCESS_CHANGED_EVENT,
  getCachedPageAccessRules,
  getCachedRoleApplicablePages,
  getCachedUserPageAccessRules,
  resolveRolePageOverride,
  setCachedPageAccessRules,
  setCachedRoleApplicablePages,
  setCachedUserPageAccessRules,
} from "./lib/pageAccess";
import { normalizePermissions, normalizeUser } from "./lib/permissions";
import {
  setCachedMinimalPagesRules,
  setCachedUserMinimalPagesRules,
} from "./lib/minimalPages";
import {
  clearStoredAuthenticatedPath,
  currentLocation,
  getStoredAuthenticatedPath,
  normalizePath,
  storeAuthenticatedPath,
} from "./lib/navigationHistory";
import { useAuthBootstrap } from "./hooks/useAuthBootstrap";
import { useNavigationSync } from "./hooks/useNavigationSync";
import {
  clearAccounts,
  MAX_ACCOUNTS,
  getAccounts,
  getActiveAccountId,
  removeAccount,
  saveOfflineSessionSnapshot,
  setActiveAccountId,
  upsertAccount,
  getOfflineSessionSnapshot,
} from "./lib/accountStore";
import { getRoleMismatchMessage, isUserAllowedInApp } from "./lib/appRole";

function isRouteAllowed(route, perms, role, pagePath = "", pageAccessRules = null, userId = null, userPageAccessRules = null) {
  if (!route) return false;
  const roleLower = String(role || "")
    .trim()
    .toLowerCase();
  if (route.guestOnly && roleLower !== "guest") return false;
  if (roleLower === "admin") return true;
  if (route.adminOnly) return false;
  if (pagePath) {
    const override = resolveRolePageOverride(pagePath, roleLower, pageAccessRules, userId, userPageAccessRules);
    if (override !== null) return override;
  }
  if (!route.alwaysAllowed && !perms.includes(route.permission)) return false;
  if (route.managerOrAdminOnly && roleLower !== "manager") return false;
  return true;
}

export default function App() {
  const [path, setPath] = useState(() => normalizePath(window.location.pathname));

  const [user, setUser] = useState(() => {
    try {
      const offlineNow = typeof navigator !== "undefined" && navigator.onLine === false;
      if (!offlineNow) return null;
      const accts = getAccounts();
      const activeId = getActiveAccountId();
      const activeAcct = accts.find((a) => String(a.id) === String(activeId)) || accts[0] || null;
      const snap = getOfflineSessionSnapshot();
      const profile = activeAcct || snap?.user || null;
      if (!profile || (!profile.email && !profile.role)) return null;
      const tok = String(localStorage.getItem("token") || activeAcct?.token || snap?.token || "").trim();
      if (tok) {
        localStorage.setItem("token", tok);
      }
      return normalizeUser(profile);
    } catch {
      return null;
    }
  });

  const [accounts, setAccounts] = useState(() => getAccounts());

  const [addingAccount, setAddingAccount] = useState(false);

  const [checking, setChecking] = useState(() => {
    try {
      const offlineNow = typeof navigator !== "undefined" && navigator.onLine === false;
      if (!offlineNow) return true;
      const accts = getAccounts();
      const snap = getOfflineSessionSnapshot();
      return !(accts.length > 0 || (snap && snap.token && snap.user));
    } catch {
      return true;
    }
  });

  const [rawMe, setRawMe] = useState(null);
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

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    const roleLowerCheck = String(user?.role || "")
      .trim()
      .toLowerCase();

    const syncRules = () => {
      api("/page-access", { silent: true, silentToast: true })
        .then((res) => {
          if (!active || !res?.rules) return;
          let applicableChanged = false;
          if (res.applicablePages && typeof res.applicablePages === "object") {
            const prevApplicableJson = JSON.stringify(getCachedRoleApplicablePages());
            const nextApplicable = setCachedRoleApplicablePages(res.applicablePages, { dispatch: false });
            applicableChanged = JSON.stringify(nextApplicable) !== prevApplicableJson;
          }

          const prevRoleJson = JSON.stringify(getCachedPageAccessRules());
          const nextRole = setCachedPageAccessRules(res.rules, { dispatch: false });
          const roleChanged = JSON.stringify(nextRole) !== prevRoleJson;

          let userChanged = false;
          let nextUser = getCachedUserPageAccessRules();
          if (res.userRules && typeof res.userRules === "object") {
            const prevUserJson = JSON.stringify(nextUser);
            nextUser = setCachedUserPageAccessRules(res.userRules, { dispatch: false });
            userChanged = JSON.stringify(nextUser) !== prevUserJson;
          }

          if (roleChanged) setPageAccessRules(nextRole);
          if (userChanged) setUserPageAccessRules(nextUser);
          if (roleChanged || userChanged || applicableChanged) {
            setCachedPageAccessRules(nextRole, { dispatch: true });
          }
        })
        .catch(() => {});

      api("/minimal-pages", { silent: true, silentToast: true })
        .then((res) => {
          if (!active || !res) return;
          if (res.rules && typeof res.rules === "object") {
            setCachedMinimalPagesRules(res.rules, { dispatch: false });
          }
          if (res.userRules && typeof res.userRules === "object") {
            setCachedUserMinimalPagesRules(res.userRules, { dispatch: false });
          }
          setCachedMinimalPagesRules(res.rules || {}, { dispatch: true });
        })
        .catch(() => {});
    };

    syncRules();

    // Admin has full access (except guest-only Request Recipe) and does not need background polling.
    if (roleLowerCheck === "admin") {
      return () => {
        active = false;
      };
    }

    const interval = window.setInterval(syncRules, 10000);
    const onFocus = () => syncRules();
    const onVisible = () => {
      if (document.visibilityState === "visible") syncRules();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [user?.id, user?.role]);
  useEffect(() => {
    const storedAccounts = getAccounts();
    const activeAccountId = getActiveAccountId();
    const activeAccount = storedAccounts.find((account) => account.id === activeAccountId);

    setAccounts(storedAccounts);

    if (activeAccount?.token) {
      localStorage.setItem("token", activeAccount.token);
    }
  }, []);

  useNavigationSync({ path, user, setPath });

  useAuthBootstrap({ setPath, setAccounts, setAddingAccount, setUser, setChecking, setRawMe });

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

  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isAdmin = roleLower === "admin";
  const isManagerOrAdmin = roleLower === "admin" || roleLower === "manager";

  const allowedItems = useMemo(
    () => getNavigationItems(permissions, user?.role, pageAccessRules, user?.id, userPageAccessRules),
    [permissions, user?.role, pageAccessRules, user?.id, userPageAccessRules],
  );

  useEffect(() => {
    if (checking || !user) {
      return;
    }

    const route = routeForPath(path);

    const allowed = isRouteAllowed(route, permissions, user?.role, path, pageAccessRules, user?.id, userPageAccessRules);

    if (allowed) {
      storeAuthenticatedPath(currentLocation());
      return;
    }

    // Prefer the last opened page (local first, then server) before falling back to allowedItems[0]
    const savedCandidate =
      getStoredAuthenticatedPath() || String(user?.lastOpenedPath || "").trim();
    const [savedRaw] = String(savedCandidate || "").split("?");
    const savedNormalized = normalizePath(savedRaw);
    const savedRoute =
      savedCandidate && savedNormalized !== "/" && savedNormalized !== path
        ? routeForPath(savedNormalized)
        : null;
    const savedAllowed = isRouteAllowed(
      savedRoute,
      permissions,
      user?.role,
      savedNormalized,
      pageAccessRules,
    );

    const fallback = savedAllowed ? savedCandidate : allowedItems[0]?.path;

    if (fallback) {
      const fallbackPath = normalizePath(String(fallback).split("?")[0]);
      window.history.replaceState({}, "", fallback);
      setPath(fallbackPath);
      storeAuthenticatedPath(fallback);
    }
  }, [allowedItems, checking, isAdmin, isManagerOrAdmin, pageAccessRules, userPageAccessRules, path, permissions, user]);

  const handleLogin = async (nextUser) => {
    let normalizedUser = normalizeUser(nextUser);
    try {
      const activeTok = localStorage.getItem("token");
      if (activeTok && normalizedUser) {
        saveOfflineSessionSnapshot(normalizedUser, activeTok);
      }
    } catch {
      // ignore
    }
    try {
      const activeTok = localStorage.getItem("token");
      if (activeTok && normalizedUser) {
        saveOfflineSessionSnapshot(normalizedUser, activeTok);
      }
    } catch {
      // ignore
    }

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

    if (!isUserAllowedInApp(normalizedUser?.role)) {
      const message = getRoleMismatchMessage(normalizedUser?.role);
      localStorage.removeItem("token");
      showToast("error", message);
      throw new Error(message);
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

    const requestedAllowed = isRouteAllowed(requestedRoute, nextPermissions, normalizedUser?.role, requestedPath, pageAccessRules, normalizedUser?.id, userPageAccessRules);

    const serverSavedPath =
      getStoredAuthenticatedPath() || String(normalizedUser?.lastOpenedPath || "").trim();
    const [serverRawPath] = String(serverSavedPath || "").split("?");
    const normalizedServerPath = normalizePath(serverRawPath);
    const serverSavedRoute =
      serverSavedPath && serverSavedPath !== "/" ? routeForPath(normalizedServerPath) : null;
    const serverSavedAllowed = isRouteAllowed(
      serverSavedRoute,
      nextPermissions,
      normalizedUser?.role,
      normalizedServerPath,
      pageAccessRules,
    );

    const fallback = getNavigationItems(nextPermissions, normalizedUser?.role, pageAccessRules, normalizedUser?.id, userPageAccessRules)[0]?.path;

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

    if (!isRouteAllowed(route, permissions, user?.role, path, pageAccessRules, user?.id, userPageAccessRules)) {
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
    if (
      !target.startsWith("/recipe-cost") &&
      target !== "/weekly-recipe-cost" &&
      target !== "/weekly-recipe-cost/drilldown"
    ) {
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

    if (!isRouteAllowed(currentRoute, nextPermissions, nextAccount.role)) {
      const fallback = getNavigationItems(nextPermissions, nextAccount.role)[0]?.path;
      if (fallback) {
        window.history.replaceState({}, "", fallback);
        setPath(fallback);
      }
    }
  };

  const addAccount = () => {
    if (getAccounts().length >= MAX_ACCOUNTS) {
      showToast(
        "error",
        `You can stay logged in to at most ${MAX_ACCOUNTS} accounts at once. Sign out an account to add another.`,
      );
      return;
    }
    setAddingAccount(true);
  };

  const cancelAddAccount = () => {
    setAddingAccount(false);
  };

  if (checking) {
    return (
      <>
        <Loader />
        <Toast />
        <ScreenMagnifier />
        <MandatoryFieldFeedback />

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
        <MandatoryFieldFeedback />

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

  const Component =
    (isRouteAllowed(route, permissions, user?.role, path, pageAccessRules, user?.id, userPageAccessRules) ? route?.component : null) ||
    (fallbackPath ? routes[fallbackPath]?.component : null);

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
        <MandatoryFieldFeedback />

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
      <MandatoryFieldFeedback />

      {isAdmin ? <ReminderModal user={user} navigate={navigate} /> : null}
      {isManagerOrAdmin ? <MissingStockOutBlocker user={user} path={path} /> : null}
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
            <Component
              key={path}
              type={route?.type}
              period={route?.period}
              navigate={navigate}
              user={user}
            />
          </Suspense>
        </RouteErrorBoundary>
      </Layout>
    </>
  );
}
