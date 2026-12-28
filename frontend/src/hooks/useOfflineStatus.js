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
    const onNetworkRestored = () => setIsOffline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("app:network-failure", onNetworkFailure);
    window.addEventListener("app:network-restored", onNetworkRestored);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("app:network-failure", onNetworkFailure);
      window.removeEventListener("app:network-restored", onNetworkRestored);
    };
  }, []);

  return isOffline;
}
