/**
 * @file frontend/src/lib/androidRdbmsStorage.js
 * @description On Android Capacitor, transparently backs window.localStorage with the native
 * SQLite RDBMS bridge (window.DailyExpensesLocalRdbms -> app_kv_store table) so all app
 * preferences, auth snapshots, offline flags, and cached UI state persist in SQLite instead of
 * WebView localStorage. Automatically migrates any pre-existing WebView localStorage keys once.
 */

(function installAndroidRdbmsStorage() {
  if (typeof window === "undefined") return;
  const bridge = window.DailyExpensesLocalRdbms;
  if (!bridge || typeof bridge.getItem !== "function" || typeof bridge.setItem !== "function") {
    return;
  }

  // One-time migration from legacy WebView localStorage into SQLite app_kv_store
  try {
    const legacy = window.localStorage;
    if (legacy && typeof legacy.length === "number" && !bridge.getItem("__rdbms_migrated_v1")) {
      for (let i = 0; i < legacy.length; i += 1) {
        const k = legacy.key(i);
        if (!k) continue;
        if (bridge.getItem(k) === null) {
          const v = legacy.getItem(k);
          if (v !== null) bridge.setItem(k, String(v));
        }
      }
      bridge.setItem("__rdbms_migrated_v1", "1");
    }
  } catch {
    // ignore migration errors
  }

  const rdbmsStorage = {
    get length() {
      try {
        return Number(bridge.length()) || 0;
      } catch {
        return 0;
      }
    },
    key(index) {
      try {
        const res = bridge.keyAt(Number(index));
        return res === undefined ? null : res;
      } catch {
        return null;
      }
    },
    getItem(key) {
      try {
        const res = bridge.getItem(String(key));
        return res === undefined ? null : res;
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        bridge.setItem(String(key), String(value));
      } catch {
        // ignore write errors
      }
    },
    removeItem(key) {
      try {
        bridge.removeItem(String(key));
      } catch {
        // ignore delete errors
      }
    },
    clear() {
      try {
        bridge.clear();
      } catch {
        // ignore clear errors
      }
    },
  };

  try {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      enumerable: true,
      get() {
        return rdbmsStorage;
      },
    });
  } catch {
    // Some WebView environments disallow redefining window.localStorage; ignore safely.
  }
})();
