/**
 * @file backend/api/index.js
 * @description Source module for Index.
 * @exports handler
 */

import app from "../src/server.js";

export default function handler(req, res) {
  const url = new URL(req.url || "/", "http://localhost");
  const vercelPath = url.searchParams.get("__vercel_path");
  if (vercelPath !== null) {
    url.searchParams.delete("__vercel_path");
    const cleanPath = vercelPath.replace(/^\/+/, "");
    const qs = url.searchParams.toString();
    req.url = `/api/${cleanPath}${qs ? `?${qs}` : ""}`;
  }
  return app(req, res);
}
