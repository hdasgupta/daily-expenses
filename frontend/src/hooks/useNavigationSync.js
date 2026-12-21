/**
 * @file frontend/src/hooks/useNavigationSync.js
 * @description Custom React hook for Use Navigation Sync.
 * @exports useNavigationSync
 */

import { useEffect } from "react";
import { isAuthenticatedRoute, routeForPath } from "../config/routes";
import { normalizePermissions } from "../lib/permissions";
import {
  currentLocation,
  getStoredAuthenticatedPath,
  isCapacitorNative,
  normalizePath,
  pushNavHistoryEntry,
  readNavHistory,
  storeAuthenticatedPath,
  writeNavHistory,
} from "../lib/navigationHistory";

export function useNavigationSync({ path, user, setPath }) {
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
}
