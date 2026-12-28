/**
 * @file frontend/src/hooks/useAuthBootstrap.js
 * @description Custom React hook for Use Auth Bootstrap.
 * @exports useAuthBootstrap
 */

import { useEffect } from "react";
import { api, showToast } from "../lib/api";
import { getOfflineCache, setOfflineCache } from "../lib/offlineCache";
import { getRoleMismatchMessage, isUserAllowedInApp } from "../lib/appRole";
import { isAuthenticatedRoute, routeForPath } from "../config/routes";
import { normalizePermissions, normalizeUser } from "../lib/permissions";
import {
  clearStoredAuthenticatedPath,
  currentLocation,
  getStoredAuthenticatedPath,
  normalizePath,
  setLastSyncedServerPath,
  storeAuthenticatedPath,
} from "../lib/navigationHistory";
import {
  getAccounts,
  getActiveAccountId,
  getOfflineSessionSnapshot,
  migrateLegacyTokenAccount,
  removeAccount,
  saveOfflineSessionSnapshot,
  setActiveAccountId,
  upsertAccount,
} from "../lib/accountStore";

export function useAuthBootstrap({
  setPath,
  setAccounts,
  setAddingAccount,
  setUser,
  setChecking,
  setRawMe,
}) {
  useEffect(() => {
    const popState = () => {
      const nextPath = normalizePath(window.location.pathname);

      setPath(nextPath);

      if (localStorage.getItem("token") && isAuthenticatedRoute(nextPath)) {
        storeAuthenticatedPath(currentLocation());
      }
    };

    const expired = (event) => {
      const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;
      if (isOfflineNow) {
        return;
      }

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

    const onOfflineAutoLogin = () => {
      try {
        const accts = getAccounts();
        const activeId = getActiveAccountId();
        const activeAcct = accts.find((a) => String(a.id) === String(activeId)) || accts[0] || null;
        const snap = getOfflineSessionSnapshot();
        const profile = activeAcct || snap?.user || null;
        const tok = String(localStorage.getItem("token") || activeAcct?.token || snap?.token || "").trim();
        if (tok) {
          localStorage.setItem("token", tok);
        }
        if (profile && (profile.email || profile.role)) {
          setRawMe(profile);
          setUser(normalizeUser(profile));
          setAddingAccount(false);
          setChecking(false);
        }
      } catch {
        // ignore
      }
    };

    window.addEventListener("popstate", popState);
    window.addEventListener("offline", onOfflineAutoLogin);
    window.addEventListener("app:auth-expired", expired);

    let token = String(localStorage.getItem("token") || "").trim();
    const localAccounts = getAccounts();
    const activeAcctId = getActiveAccountId();
    const localActiveAccount =
      localAccounts.find((a) => String(a.id) === String(activeAcctId)) || localAccounts[0] || null;
    const localSnapshot = getOfflineSessionSnapshot();

    if (!token) {
      const fallbackToken = String(localActiveAccount?.token || localSnapshot?.token || "").trim();
      if (fallbackToken) {
        token = fallbackToken;
        try {
          localStorage.setItem("token", fallbackToken);
        } catch {
          // ignore
        }
      }
    }

    if (!token) {
      setChecking(false);
    } else {
      const isOfflineNow = typeof navigator !== "undefined" && navigator.onLine === false;
      const accountsSnapshot = getAccounts();
      const activeAccountIdSnapshot = getActiveAccountId();
      const activeAccountSnapshot =
        accountsSnapshot.find((a) => String(a.id) === String(activeAccountIdSnapshot)) ||
        accountsSnapshot[0] ||
        null;

      const applyRestoredUser = (rawProfile, { restoreRoute = true } = {}) => {
        setRawMe(rawProfile);
        const normalized = normalizeUser(rawProfile);
        const offlineNowCheck = typeof navigator !== "undefined" && navigator.onLine === false;
        if (!offlineNowCheck && !isUserAllowedInApp(normalized?.role)) {
          const message = getRoleMismatchMessage(normalized?.role);
          localStorage.removeItem("token");
          setUser(null);
          setRawMe(null);
          setAddingAccount(false);
          setPath("/");
          window.history.replaceState({}, "", "/");
          showToast("error", message);
          return false;
        }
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
          // Ignore storage failures
        }
        if (restoreRoute && normalizePath(window.location.pathname) === "/") {
          const savedPath =
            getStoredAuthenticatedPath() || String(normalized?.lastOpenedPath || "").trim();
          if (savedPath && savedPath !== "/") {
            const [savedRawPath] = savedPath.split("?");
            const normalizedSavedPath = normalizePath(savedRawPath);
            const savedRoute = routeForPath(normalizedSavedPath);
            const savedPermissions = normalizePermissions(normalized?.permissions);
            const savedRole = String(normalized?.role || "").trim().toLowerCase();
            const roleOk =
              savedRoute &&
              (!savedRoute.guestOnly || savedRole === "guest") &&
              (!savedRoute.adminOnly || savedRole === "admin") &&
              (!savedRoute.managerOrAdminOnly ||
                savedRole === "admin" ||
                savedRole === "manager");
            if (
              savedRoute &&
              roleOk &&
              (savedRoute.alwaysAllowed ||
                savedRole === "admin" ||
                savedPermissions.includes(savedRoute.permission))
            ) {
              setLastSyncedServerPath(savedPath);
              window.history.replaceState({}, "", savedPath);
              setPath(normalizedSavedPath);
            }
          }
        }
        return true;
      };

      const tryRestoreOfflineSession = async () => {
        try {
          const cacheKey = `auth:me:${token.slice(-16)}`;
          const hit = await getOfflineCache(cacheKey);
          const cachedProfile = hit?.data || activeAccountSnapshot || localSnapshot?.user || null;
          if (cachedProfile && (cachedProfile.email || cachedProfile.role)) {
            applyRestoredUser(cachedProfile);
            return true;
          }
        } catch {
          // ignore
        }
        if (activeAccountSnapshot && (activeAccountSnapshot.email || activeAccountSnapshot.role)) {
          applyRestoredUser(activeAccountSnapshot);
          return true;
        }
        if (localSnapshot?.user && (localSnapshot.user.email || localSnapshot.user.role)) {
          applyRestoredUser(localSnapshot.user);
          return true;
        }
        return false;
      };

      if (isOfflineNow) {
        const immediateProfile = activeAccountSnapshot || localSnapshot?.user || null;
        if (immediateProfile && (immediateProfile.email || immediateProfile.role)) {
          applyRestoredUser(immediateProfile);
          setChecking(false);
          void tryRestoreOfflineSession();
        } else {
          void tryRestoreOfflineSession().finally(() => setChecking(false));
        }
      } else {
      api("/me", {
        loadingMessage: "Checking your session…",
      })
        .then((nextUser) => {
          try {
            const activeToken = localStorage.getItem("token") || token;
            if (activeToken && nextUser) {
              void setOfflineCache(`auth:me:${activeToken.slice(-16)}`, nextUser);
              saveOfflineSessionSnapshot(nextUser, activeToken);
            }
          } catch {
            // ignore
          }
          setRawMe(nextUser);

          const normalized = normalizeUser(nextUser);

          console.log("RAW /me RESPONSE:", nextUser);

          console.log("RAW permissions:", nextUser?.permissions);

          console.log("NORMALIZED permissions:", normalized?.permissions);

          if (!isUserAllowedInApp(normalized?.role)) {
            const message = getRoleMismatchMessage(normalized?.role);
            localStorage.removeItem("token");
            setUser(null);
            setRawMe(null);
            setAddingAccount(false);
            setPath("/");
            window.history.replaceState({}, "", "/");
            showToast("error", message);
            return;
          }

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
              getStoredAuthenticatedPath() || String(normalized?.lastOpenedPath || "").trim();

            if (savedPath && savedPath !== "/") {
              const [savedRawPath] = savedPath.split("?");

              const normalizedSavedPath = normalizePath(savedRawPath);

              const savedRoute = routeForPath(normalizedSavedPath);

              const savedPermissions = normalizePermissions(normalized?.permissions);
              const savedRole = String(normalized?.role || "").trim().toLowerCase();
              const roleOk =
                savedRoute &&
                (!savedRoute.guestOnly || savedRole === "guest") &&
                (!savedRoute.adminOnly || savedRole === "admin") &&
                (!savedRoute.managerOrAdminOnly ||
                  savedRole === "admin" ||
                  savedRole === "manager");

              if (
                savedRoute &&
                roleOk &&
                (savedRoute.alwaysAllowed ||
                  savedRole === "admin" ||
                  savedPermissions.includes(savedRoute.permission))
              ) {
                setLastSyncedServerPath(savedPath);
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
        .catch(async (error) => {
          const msg = String(error?.message || "").toLowerCase();
          const isAuthFail =
            msg.includes("invalid or expired token") ||
            msg.includes("authentication required") ||
            msg.includes("account is unavailable") ||
            msg.includes("request failed (401)");
          if (!isAuthFail) {
            await tryRestoreOfflineSession();
          }
        })
        .finally(() => {
          setChecking(false);
        });
      }
    }

    return () => {
      if (window.__dailyExpensesOpenDeepLink === openDeepLink) {
        delete window.__dailyExpensesOpenDeepLink;
      }
      window.removeEventListener("popstate", popState);
      window.removeEventListener("offline", onOfflineAutoLogin);
      window.removeEventListener("app:auth-expired", expired);
    };
  }, []);
}
