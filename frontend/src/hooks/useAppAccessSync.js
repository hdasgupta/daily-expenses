/**
 * @file frontend/src/hooks/useAppAccessSync.js
 * @description Route access evaluator and page-access / auth-bootstrap synchronization hook for App.
 */

import { useEffect } from "react";
import { api } from "../lib/api";
import { isAuthenticatedRoute } from "../config/routes";
import {
  PAGE_ACCESS_CHANGED_EVENT,
  getCachedPageAccessRules,
  getCachedRoleApplicablePages,
  getCachedUserPageAccessRules,
  setCachedPageAccessRules,
  setCachedRoleApplicablePages,
  resolveRolePageOverride,
  setCachedUserPageAccessRules,
} from "../lib/pageAccess";
import {
  setCachedMinimalPagesRules,
  setCachedUserMinimalPagesRules,
} from "../lib/minimalPages";
import {
  getAccounts,
  getActiveAccountId,
} from "../lib/accountStore";
import { currentLocation, storeAuthenticatedPath } from "../lib/navigationHistory";
import { useAuthBootstrap } from "./useAuthBootstrap";
import { useNavigationSync } from "./useNavigationSync";

export function isRouteAllowed(route, perms, role, pagePath = "", pageAccessRules = null, userId = null, userPageAccessRules = null) {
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


export function useAppAccessSync({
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
}) {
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

}
