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

import { isRouteAllowed, useAppAccessSync } from "./hooks/useAppAccessSync";
import NavigationDiagnostic from "./components/NavigationDiagnostic/NavigationDiagnostic";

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


  useAppAccessSync({
    user,
    path,
    setPath,
    setUser,
    setRawMe,
    setChecking,
    setAccounts,
    setAddingAccount,
    setPageAccessRules,
    setUserPageAccessRules,
  });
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

    if (!isRouteAllowed(route, permissions, user?.role, target, pageAccessRules, user?.id, userPageAccessRules)) {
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

    // Refresh /auth/me silently so updated allowedLocationIds / role / permissions apply immediately without page refresh
    if (typeof navigator === "undefined" || navigator.onLine !== false) {
      api("/auth/me", { silent: true })
        .then((freshUser) => {
          if (!freshUser || getActiveAccountId() !== nextAccount.id) return;
          updateAccount(freshUser, nextAccount.token);
          setAccounts(getAccounts());
          setRawMe(freshUser);
          setUser(normalizeUser(freshUser));
        })
        .catch(() => {});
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
      <NavigationDiagnostic
        path={path}
        user={user}
        permissions={permissions}
        allowedItems={allowedItems}
        rawMe={rawMe}
        setUser={setUser}
        setRawMe={setRawMe}
        setPath={setPath}
      />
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
