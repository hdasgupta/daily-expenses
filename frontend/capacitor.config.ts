import type { CapacitorConfig } from "@capacitor/cli";

const ROLE_CONFIG: Record<string, { appId: string; appName: string }> = {
  admin: {
    appId: "org.wbfmh.dailyexpenses.admin",
    appName: "Daily Expenses Admin",
  },
  manager: {
    appId: "org.wbfmh.dailyexpenses.manager",
    appName: "Daily Expenses Manager",
  },
  editor: {
    appId: "org.wbfmh.dailyexpenses.editor",
    appName: "Daily Expenses Editor",
  },
  guest: {
    appId: "org.wbfmh.dailyexpenses.guest",
    appName: "Daily Expenses Guest",
  },
  reviewer: {
    appId: "org.wbfmh.dailyexpenses.reviewer",
    appName: "Daily Expenses Reviewer",
  },
};

const appRole = String(process.env.VITE_APP_ROLE || "")
  .trim()
  .toLowerCase();

const roleConfig = ROLE_CONFIG[appRole];

const config: CapacitorConfig = {
  appId: roleConfig?.appId || "org.wbfmh.dailyexpenses",
  appName: roleConfig?.appName || "Daily Expenses",
  webDir: "dist",
};

export default config;
