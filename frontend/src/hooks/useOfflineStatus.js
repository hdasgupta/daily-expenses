/**
 * @file frontend/src/hooks/useOfflineStatus.js
 * @description Reactive hook tracking browser/WebView online/offline connectivity state.
 * @exports useOfflineStatus
 */

import { useEffect, useState } from "react";

export function useOfflineStatus() {
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    const onNetworkFailure = () => setIsOffline(true);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("app:network-failure", onNetworkFailure);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("app:network-failure", onNetworkFailure);
    };
  }, []);

  return isOffline;
}
