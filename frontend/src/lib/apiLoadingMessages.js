/**
 * @file frontend/src/lib/apiLoadingMessages.js
 * @description Frontend helper library for Api Loading Messages.
 * @exports inferLoadingMessage
 */

export function inferLoadingMessage(path, method = "GET") {
  const raw = String(path || "");
  const [pathPart, queryPart = ""] = raw.split("?");
  const cleanPath = pathPart.toLowerCase();
  const queryLower = queryPart.toLowerCase();
  const verb = String(method || "GET").toUpperCase();

  if (cleanPath.startsWith("/auth/login")) return "Verifying credentials & signing in…";
  if (cleanPath.startsWith("/auth/")) return "Updating authentication…";

  if (cleanPath.startsWith("/marketing-list")) {
    if (cleanPath.includes("/purchased")) return "Marking marketing list items as purchased…";
    if (cleanPath.includes("/weekly-acceptances"))
      return "Adding weekly menu items to marketing list…";
    if (cleanPath.includes("/remove-bulk")) return "Removing selected marketing list items…";
    if (cleanPath.includes("/change-date-bulk")) return "Updating purchase date…";
    if (verb === "POST") return "Saving item to marketing list…";
    if (verb === "PUT") return "Updating marketing list item…";
    if (verb === "DELETE") return "Removing marketing list item…";
    return "Fetching marketing list items…";
  }

  if (cleanPath.startsWith("/marketing-locations")) {
    if (verb === "GET") return "Loading shopping locations…";
    if (verb === "DELETE") return "Deleting shopping location…";
    return "Saving shopping location…";
  }

  if (cleanPath.startsWith("/expenses")) {
    if (cleanPath.includes("/proof")) {
      if (cleanPath.includes("/delete-unlinked-pdfs")) return "Deleting unlinked proof PDFs…";
      if (cleanPath.includes("/remap-unlinked-pdfs")) return "Remapping unlinked proof PDFs…";
      if (verb === "GET") return "Loading expense proof…";
      if (verb === "DELETE") return "Removing expense proof…";
      return "Uploading expense proof document…";
    }
    if (verb === "POST") return "Saving expense & survivor shares…";
    if (verb === "PUT") return "Updating expense record…";
    if (verb === "DELETE") return "Deleting expense record…";
    return "Loading expenses for selected date…";
  }

  if (cleanPath.startsWith("/diet-chart")) {
    if (cleanPath.startsWith("/diet-chart/auto-add-week"))
      return "Auto-adding weekly diet chart recipes…";
    if (cleanPath.startsWith("/diet-chart/auto-add")) return "Auto-adding diet chart recipes…";
    if (verb === "POST") return "Adding recipe to diet chart…";
    if (verb === "PUT") return "Updating diet chart servings…";
    if (verb === "DELETE") {
      return /^\/diet-chart\/\d+/.test(cleanPath)
        ? "Removing recipe from diet chart…"
        : "Clearing diet chart entries…";
    }
    return "Loading planned meals for diet chart…";
  }

  if (cleanPath.startsWith("/recipes")) {
    if (cleanPath.includes("/feedback")) return "Saving recipe feedback…";
    if (cleanPath.includes("/youtube")) return "Searching YouTube for recipe video…";
    if (verb === "GET") return "Loading recipe catalogue…";
    return "Saving recipe changes…";
  }

  if (cleanPath.startsWith("/inventory")) {
    if (String(path || "").includes("stock-out-variance"))
      return "Calculating cooked vs. planned variance…";
    if (cleanPath.startsWith("/inventory/pin")) return "Updating pin status…";
    if (verb === "GET") {
      if (queryLower.includes("mode=stock-out-reminder-schedules"))
        return "Loading reminder times…";
      if (queryLower.includes("mode=stock-out-history")) return "Loading stock-out history…";
      return "Loading inventory…";
    }
    return "Updating inventory…";
  }

  if (cleanPath.startsWith("/price-trend")) {
    return "Calculating 1-unit approximate price trend…";
  }
  if (cleanPath.startsWith("/order-frequency")) {
    return "Calculating weekly order usage…";
  }
  if (cleanPath.startsWith("/recipe-frequency")) {
    return "Calculating 4-week recipe ingredient usage…";
  }
  if (cleanPath.startsWith("/weekly-recipe-cost")) {
    return "Calculating weekly recipe costs…";
  }
  if (cleanPath.startsWith("/recipe-cost-hub") || cleanPath.startsWith("/special-meals")) {
    return verb === "GET" ? "Loading recipe cost data…" : "Saving recipe cost settings…";
  }

  if (cleanPath.startsWith("/dashboard/filters-all")) {
    return "Applying filters to all dashboard reports…";
  }
  if (cleanPath.startsWith("/dashboard/filter-presets")) {
    if (verb === "GET") return "Loading dashboard filter presets…";
    if (verb === "DELETE") return "Deleting dashboard filter preset…";
    return "Saving dashboard filter preset…";
  }
  if (cleanPath.startsWith("/dashboard")) {
    return "Aggregating dashboard totals & charts…";
  }

  if (cleanPath.startsWith("/reports/export-pdf")) return "Generating PDF report…";
  if (cleanPath.startsWith("/reports/email-pdf")) return "Generating & emailing report PDF…";
  if (cleanPath.startsWith("/reports/schedule-email")) return "Scheduling report PDF email…";
  if (cleanPath.startsWith("/reports")) {
    return verb === "POST" ? "Running report query…" : "Loading saved report settings…";
  }
  if (cleanPath.startsWith("/scheduled-reports")) {
    return verb === "GET" ? "Loading scheduled report jobs…" : "Updating scheduled report job…";
  }
  if (cleanPath.startsWith("/job-status")) return "Checking scheduled jobs & execution history…";
  if (cleanPath.startsWith("/bulk-upload")) return "Processing bulk upload file…";

  if (cleanPath.startsWith("/meta/categories") || cleanPath.startsWith("/categories")) {
    if (verb === "GET") return "Loading categories…";
    if (verb === "DELETE") return "Removing category…";
    return "Saving category…";
  }
  if (cleanPath.startsWith("/meta/items") || cleanPath.startsWith("/items")) {
    if (verb === "GET") return "Loading items…";
    if (verb === "DELETE") return "Removing item…";
    return "Saving item…";
  }
  if (cleanPath.startsWith("/meta/units") || cleanPath.startsWith("/units")) {
    if (verb === "GET") return "Loading measurement units…";
    if (verb === "DELETE") return "Removing unit…";
    return "Saving unit…";
  }
  if (cleanPath.startsWith("/meta/survivors") || cleanPath.startsWith("/survivors")) {
    if (verb === "GET") return "Loading survivors…";
    if (verb === "DELETE") return "Removing survivor…";
    return "Updating survivor records…";
  }
  if (cleanPath.startsWith("/similar-items")) {
    return verb === "GET" ? "Loading similar items…" : "Updating similar items…";
  }
  if (cleanPath.startsWith("/ingredient-mappings")) {
    return verb === "GET" ? "Loading ingredient mappings…" : "Saving ingredient mapping…";
  }
  if (cleanPath.startsWith("/users")) {
    if (verb === "GET") return "Loading users…";
    if (verb === "DELETE") return "Removing user…";
    return "Saving user account…";
  }

  return verb === "GET" ? "Fetching data from server…" : "Saving changes to server…";
}
