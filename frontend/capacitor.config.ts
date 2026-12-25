import type { CapacitorConfig } from "@capacitor/cli";

const ROLE_CONFIG: Record<string, { appId: string; appName: string }> = {
  admin: {
    appId: "org.wbfmh.dailyexpenses.admin",
    appName: "DE Admin",
  },
  manager: {
    appId: "org.wbfmh.dailyexpenses.manager",
    appName: "DE Manager",
  },
  editor: {
    appId: "org.wbfmh.dailyexpenses.editor",
    appName: "DE Editor",
  },
  guest: {
    appId: "org.wbfmh.dailyexpenses.guest",
    appName: "DE Guest",
  },
  reviewer: {
    appId: "org.wbfmh.dailyexpenses.reviewer",
    appName: "DE Reviewer",
  },
};

const appRole = String(process.env.VITE_APP_ROLE || "")
  .trim()
  .toLowerCase();

const roleConfig = ROLE_CONFIG[appRole];

const config: CapacitorConfig = {
  appId: roleConfig?.appId || "org.wbfmh.dailyexpenses",
  appName: roleConfig?.appName || "DE",
  webDir: "dist",
};

export default config;
