/**
 * @file frontend/src/lib/appVersion.js
 * @description Frontend helper library for App Version.
 * @exports APP_VERSION, REQUIREMENTS_MARKDOWN
 */

import pkg from "../../package.json";

const buildVersion = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "";

export const APP_VERSION = String(
  import.meta.env.VITE_APP_VERSION || buildVersion || pkg.version || "2.0.1",
).trim();

export const REQUIREMENTS_MARKDOWN =
  typeof __REQUIREMENTS_MD__ !== "undefined" ? String(__REQUIREMENTS_MD__) : "";
