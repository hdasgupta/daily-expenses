/**
 * @file frontend/src/components/RajaChatbot/rajaEngine.js
 * @description Text-only intent router and safe UI automation engine for Raja (navigation, role guards, form/filter filling, tab switching, scrolling, pagination, and knowledge Q&A).
 * @exports RAJA_ROUTES, canAccessRoute, executeRajaCommand, syncAndReadSuggestions, selectLiveSuggestion, readSelectedSuggestionChips, removeSelectedSuggestionChip, clearAllPageFilters, collectPageFilterFields
 */

export const RAJA_ROUTES = [
  {
    path: "/marketing-list",
    label: "Marketing list",
    permission: "add-expense",
    synonyms: [
      "marketing list",
      "shopping list",
      "market list",
      "grocery list",
      "buy list",
      "to purchase",
    ],
    sections: ["Marketing List", "Shopping items"],
  },
  {
    path: "/add-expense",
    label: "Add Expense",
    permission: "add-expense",
    synonyms: [
      "add expense",
      "expense",
      "expenses",
      "enter expense",
      "daily expense",
      "bill",
      "receipt",
    ],
    sections: ["Add Expenses", "Expenses for"],
  },
  {
    path: "/inventory",
    label: "Inventory",
    permission: "add-expense",
    managerOrAdminOnly: true,
    synonyms: [
      "inventory",
      "stock",
      "stock on hand",
      "stock out",
      "stock movements",
      "recent stock movements",
    ],
    sections: ["Inventory Management", "Stock On Hand", "Recent Stock Movements"],
    note: "Manual Stock In entry controls are removed; only Stock Out is manual and Stock In shows history.",
  },
  {
    path: "/diet-chart",
    label: "Diet Chart",
    permission: "add-expense",
    synonyms: ["diet chart", "food chart", "meal plan", "daily menu", "menu"],
    sections: ["Diet Chart", "Add Recipe"],
    note: "Entries 1 week old or older are locked. Duplicate recipes are blocked per date, meal, and location.",
  },
  {
    path: "/recipe-master",
    label: "Recipe Master",
    permission: "add-expense",
    synonyms: ["recipe master", "recipes", "recipe book", "search recipe", "youtube recipe"],
    sections: ["Recipe Master", "Add recipe to Diet Chart"],
  },
  {
    path: "/diet-chart-excel",
    label: "Recipe List",
    permission: "add-expense",
    managerOrAdminOnly: true,
    synonyms: [
      "recipe list",
      "recipe list excel",
      "recipe excel",
      "diet chart excel",
      "export recipe",
      "menu excel",
      "excel recipe",
    ],
    sections: ["Recipe List", "Preview"],
    note: "Dates are merged across multiple recipes, blank rows/columns are omitted, alternating dates use alternate colors, and Sundays/Holidays are highlighted in red.",
  },
  {
    path: "/recipe-vs-stock",
    label: "Diet & Stock",
    permission: "add-expense",
    managerOrAdminOnly: true,
    synonyms: [
      "diet & stock",
      "diet and stock",
      "recipe vs stock",
      "marketing vs recipe",
      "shortage",
    ],
    sections: ["Diet & Stock", "Next 7 Days' Diet Chart", "Selected Week's Marketing List"],
  },
  {
    path: "/stock-out-variance",
    label: "Planned vs Actual",
    permission: "add-expense",
    managerOrAdminOnly: true,
    synonyms: ["planned vs actual", "variance", "cooked vs planned", "stock out variance"],
    sections: ["Cooked vs. Planned Variance"],
  },
  {
    path: "/seven-day-stock-coverage",
    label: "Stock Coverage",
    permission: "add-expense",
    managerOrAdminOnly: true,
    synonyms: [
      "week stock coverage",
      "stock coverage",
      "7 day stock coverage",
      "7-day stock coverage",
      "coverage",
    ],
    sections: ["Stock Coverage"],
  },
  {
    path: "/report",
    label: "Reports",
    permission: "report",
    synonyms: ["reports", "report", "expense report", "summary report"],
    sections: ["Reports"],
  },
  {
    path: "/survivor-monthly-report",
    label: "Survivor Monthly",
    permission: "report",
    synonyms: ["survivor monthly", "per survivor cost", "monthly meal report", "survivor report"],
    sections: [
      "Per-Survivor Monthly Cost",
      "Survivor vs Category Total Cost",
      "Monthly Meal Summary",
    ],
  },
  {
    path: "/audit-pack",
    label: "Audit Pack",
    permission: "report",
    synonyms: ["audit pack", "monthly closing", "closing pack", "audit"],
    sections: ["Monthly Closing / Audit Pack"],
  },
  {
    path: "/faq",
    label: "FAQ",
    keywords: [
      "faq",
      "faqs",
      "frequently asked questions",
      "help page",
      "questions and answers",
      "q&a",
    ],
    permission: null,
    alwaysAllowed: true,
  },
  {
    path: "/dashboard",
    label: "Dashboard",
    permission: "dashboard",
    synonyms: ["dashboard", "overview", "analytics", "charts", "home"],
    sections: ["Dashboard"],
  },
  {
    path: "/price-trend",
    label: "Price Trend",
    permission: "dashboard",
    synonyms: ["price trend", "rate trend", "price history", "cost trend"],
    sections: ["Price Trend"],
  },
  {
    path: "/order-frequency",
    label: "Order Usage",
    permission: "dashboard",
    synonyms: ["order usage", "order frequency", "weekly ordered"],
    sections: ["Weekly Ordered Amount"],
  },
  {
    path: "/ingredient-frequency",
    label: "Ingredient Usage",
    permission: "dashboard",
    synonyms: ["ingredient usage", "ingredient frequency", "recipe frequency"],
    sections: ["Last 4 Weeks Usage"],
  },
  {
    path: "/recipe-cost",
    label: "Diet Cost",
    permission: "dashboard",
    synonyms: ["diet cost", "recipe cost", "meal cost"],
    sections: ["Diet Cost"],
  },
  {
    path: "/job-status",
    label: "Job status",
    permission: "job-status",
    synonyms: ["job status", "cron", "scheduled jobs", "email logs"],
    sections: ["Job Status"],
  },
  {
    path: "/add-item",
    label: "Add Items",
    permission: "add-item",
    synonyms: ["add items", "add item", "categories", "items", "categories & items"],
    sections: ["Categories & Items"],
  },
  {
    path: "/add-unit",
    label: "Add units",
    permission: "add-unit",
    synonyms: ["add units", "add unit", "units"],
    sections: ["Add Units"],
  },
  {
    path: "/add-survivor",
    label: "Add Survivor",
    permission: "add-survivor",
    synonyms: ["add survivor", "survivor", "survivors", "members"],
    sections: ["Add Survivors"],
  },
  {
    path: "/marketing-locations",
    label: "Add location",
    permission: "add-expense",
    managerOrAdminOnly: true,
    synonyms: ["add location", "locations", "marketing locations", "branches", "location page"],
    sections: ["Add Location", "Saved locations"],
  },
  {
    path: "/holidays",
    label: "Holidays",
    permission: "add-item",
    adminOnly: true,
    synonyms: ["holidays", "holiday", "mark holiday", "holiday calendar"],
    sections: ["Marked Holidays"],
  },
  {
    path: "/ingredient-mappings",
    label: "Ingredient Mapping",
    permission: "add-item",
    adminOnly: true,
    synonyms: ["ingredient mapping", "ingredient mappings", "map ingredients"],
    sections: [],
  },
  {
    path: "/similar-items",
    label: "Similar Items",
    permission: "add-item",
    adminOnly: true,
    synonyms: ["similar items", "duplicate items", "merge items"],
    sections: [],
  },
  {
    path: "/stock-out-reminder-times",
    label: "Reminder Times",
    permission: "add-expense",
    adminOnly: true,
    synonyms: ["reminder times", "reminders", "stock out reminder"],
    sections: ["Reminder Times", "Configure Reminder Times", "Configured Location Schedules"],
  },
  {
    path: "/bulk-upload-categories-items",
    label: "Bulk Upload Categories/Items",
    permission: "bulk-upload-categories-items",
    synonyms: ["bulk upload items", "bulk upload categories", "upload categories"],
    sections: [],
  },
  {
    path: "/bulk-upload-expenses",
    label: "Bulk Upload Expenses",
    permission: "bulk-upload-expenses",
    synonyms: ["bulk upload expenses", "import expenses", "upload expenses"],
    sections: [],
  },
  {
    path: "/add-user",
    label: "Add users",
    permission: "add-user",
    synonyms: ["add users", "add user", "users", "manage users", "roles"],
    sections: ["Add Users"],
  },
  {
    path: "/database-backup",
    label: "Backup & Restore",
    permission: "add-user",
    adminOnly: true,
    synonyms: [
      "backup & restore",
      "backup",
      "restore",
      "database backup",
      "clean database",
      "reset pin",
    ],
    sections: ["Backup & Restore", "Table Row Counts"],
    note: "Clean Database and Restore require the Admin 4-digit Reset PIN.",
  },
];

function getRoleName(user) {
  return String(user?.role || user?.roleName || user?.role_name || "")
    .trim()
    .toLowerCase();
}

export function canAccessRoute(user, route) {
  if (!route) return false;
  const role = getRoleName(user);
  const isAdmin = role === "admin" || Boolean(user?.isAdmin);
  const isManager = role === "manager" || role === "admin" || isAdmin;

  if (route.adminOnly && !isAdmin) return false;
  if (route.managerOrAdminOnly && !isManager) return false;

  const perms = Array.isArray(user?.permissions) ? user.permissions : null;
  if (!isAdmin && perms && route.permission && !perms.includes(route.permission)) {
    return false;
  }
  return true;
}

function getDeniedMessage(route) {
  if (route.adminOnly) {
    return `Sorry, "${route.label}" is restricted to Admins only.`;
  }
  if (route.managerOrAdminOnly) {
    return `Sorry, "${route.label}" is restricted to Managers and Admins only.`;
  }
  return `Sorry, your account doesn't have permission to open "${route.label}".`;
}

function norm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^\w\s&/-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findBestRoute(text) {
  const q = norm(text);
  let best = null;
  let bestScore = 0;

  for (const route of RAJA_ROUTES) {
    const candidates = [route.label, ...(route.synonyms || [])];
    for (const cand of candidates) {
      const c = norm(cand);
      if (!c) continue;
      if (q === c || q.includes(c)) {
        const score = c.length + (q === c ? 50 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = route;
        }
      }
    }
  }
  return best;
}

function setReactControlValue(el, value) {
  const tag = el.tagName.toLowerCase();
  const proto =
    tag === "select"
      ? window.HTMLSelectElement.prototype
      : tag === "textarea"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function getFieldLabelText(el) {
  const parts = [];
  if (el.getAttribute("aria-label")) parts.push(el.getAttribute("aria-label"));
  if (el.getAttribute("placeholder")) parts.push(el.getAttribute("placeholder"));
  if (el.getAttribute("name")) parts.push(el.getAttribute("name"));
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl) parts.push(lbl.textContent || "");
  }
  const wrappingLabel = el.closest("label");
  if (wrappingLabel) {
    parts.push(wrappingLabel.textContent || "");
  }
  return norm(parts.join(" "));
}

function getEffectiveZIndex(el) {
  let node = el;
  let maxZ = 0;
  while (node && node !== document.body && node !== document.documentElement) {
    try {
      const style = window.getComputedStyle(node);
      const z = Number.parseInt(style.zIndex, 10);
      if (Number.isFinite(z) && z > maxZ) maxZ = z;
    } catch {
      // ignore
    }
    node = node.parentElement;
  }
  return maxZ;
}

function getTopmostVisiblePopup() {
  if (typeof document === "undefined") return null;
  const dialogs = [
    ...document.querySelectorAll('[role="dialog"], .modal, .modal-content, .modal-card'),
  ].filter((el) => {
    if (!el || el.closest?.(".raja-widget")) return false;
    if (el.offsetParent === null && (!el.getClientRects || el.getClientRects().length === 0))
      return false;
    return true;
  });
  if (!dialogs.length) return null;

  // Prefer the visible popup with the highest effective z-index; tie-break by DOM order (last-mounted wins)
  let top = dialogs[dialogs.length - 1];
  let topZ = getEffectiveZIndex(top);
  for (let i = dialogs.length - 1; i >= 0; i--) {
    const z = getEffectiveZIndex(dialogs[i]);
    if (z > topZ) {
      topZ = z;
      top = dialogs[i];
    }
  }
  return top;
}

function getPrioritizedScopes(root) {
  const scopes = [];
  const topPopup = getTopmostVisiblePopup();
  if (topPopup) scopes.push(topPopup);
  if (root && !scopes.includes(root)) scopes.push(root);
  if (typeof document !== "undefined" && document.body && !scopes.includes(document.body)) {
    scopes.push(document.body);
  }
  return scopes;
}

async function openDropdownInDom(root, labelHint) {
  const wanted = norm(
    String(labelHint || "")
      .replace(/\b(?:drop\s*down|dropdown|select|menu|list|box|field)\b/gi, "")
      .trim(),
  );
  if (!wanted) return { ok: false };

  const scopes = getPrioritizedScopes(root);
  const selector = 'select, [role="combobox"], [aria-haspopup="listbox"], button.dropdown-toggle';

  for (const scope of scopes) {
    let controls = [];
    try {
      controls = [...scope.querySelectorAll(selector)].filter((el) => {
        if (!el || el.disabled || el.closest?.(".raja-widget")) return false;
        return (
          el.offsetParent !== null ||
          (typeof el.getClientRects === "function" && el.getClientRects().length > 0)
        );
      });
    } catch {
      continue;
    }

    const exact = controls.find((el) => {
      const lbl =
        el.tagName.toLowerCase() === "select" ? getFieldLabelText(el) : norm(getClickableLabel(el));
      return lbl === wanted;
    });
    const match =
      exact ||
      controls.find((el) => {
        const lbl =
          el.tagName.toLowerCase() === "select"
            ? getFieldLabelText(el)
            : norm(getClickableLabel(el));
        return lbl && (lbl.includes(wanted) || (wanted.length >= 4 && wanted.includes(lbl)));
      });

    if (match) {
      await blinkElement(match, "input");
      try {
        match.focus?.();
      } catch {
        // ignore
      }
      if (match.tagName.toLowerCase() === "select") {
        // Modern Chromium / Android WebView supports native showPicker()
        if (typeof match.showPicker === "function") {
          try {
            match.showPicker();
          } catch {
            match.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
            match.click();
          }
        } else {
          match.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
          match.click();
        }
      } else {
        match.click();
      }
      const readable =
        match.tagName.toLowerCase() === "select"
          ? getReadableFieldLabel(match) || labelHint
          : getClickableLabel(match) || labelHint;
      return { ok: true, label: readable };
    }
  }

  return { ok: false };
}

function normalizeSpokenDate(rawValue) {
  const raw = String(rawValue || "")
    .trim()
    .replace(/[.?!]+$/, "");
  if (!raw) return raw;
  const low = raw.toLowerCase();

  const kolkataIso = (offsetDays = 0) => {
    const d = new Date(Date.now() + offsetDays * 86400000);
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  };

  if (low === "today") return kolkataIso(0);
  if (low === "yesterday") return kolkataIso(-1);
  if (low === "tomorrow") return kolkataIso(1);

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;

  // Indian DD/MM/YYYY or DD-MM-YYYY
  const dmy = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  }

  // Spoken dates like "24 December 2026", "24th Dec 2026", "December 24, 2026"
  const months = {
    jan: "01",
    january: "01",
    feb: "02",
    february: "02",
    mar: "03",
    march: "03",
    apr: "04",
    april: "04",
    may: "05",
    jun: "06",
    june: "06",
    jul: "07",
    july: "07",
    aug: "08",
    august: "08",
    sep: "09",
    sept: "09",
    september: "09",
    oct: "10",
    october: "10",
    nov: "11",
    november: "11",
    dec: "12",
    december: "12",
  };
  const cleaned = low
    .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const dm = cleaned.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (dm && months[dm[2]]) {
    return `${dm[3]}-${months[dm[2]]}-${String(dm[1]).padStart(2, "0")}`;
  }
  const md = cleaned.match(/^([a-z]+)\s+(\d{1,2})\s+(\d{4})$/);
  if (md && months[md[1]]) {
    return `${md[3]}-${months[md[1]]}-${String(md[2]).padStart(2, "0")}`;
  }

  return raw;
}

function fillFieldInDom(root, fieldHint, rawValue) {
  const scopes = getPrioritizedScopes(root);
  if (!scopes.length) return { ok: false, reason: "Page content is not ready yet." };
  const hint = norm(fieldHint);

  let target = null;
  for (const scope of scopes) {
    const controls = [...scope.querySelectorAll("input, select, textarea")].filter((el) => {
      const type = String(el.type || "").toLowerCase();
      if (
        el.disabled ||
        el.closest?.(".raja-widget") ||
        ["hidden", "file", "submit", "button"].includes(type)
      )
        return false;
      return (
        el.offsetParent !== null ||
        (typeof el.getClientRects === "function" && el.getClientRects().length > 0)
      );
    });
    target = controls.find((el) => {
      const lbl = getFieldLabelText(el);
      return hint && lbl.includes(hint);
    });
    if (!target && hint.includes("search")) {
      target = controls.find(
        (el) => el.type === "search" || norm(el.placeholder).includes("search"),
      );
    }
    if (!target && hint.includes("location")) {
      target = controls.find(
        (el) => el.tagName.toLowerCase() === "select" && getFieldLabelText(el).includes("location"),
      );
    }
    if (target) break;
  }

  if (!target) {
    return { ok: false, reason: `I couldn't find a "${fieldHint}" field on this page.` };
  }

  if (target.tagName.toLowerCase() === "select") {
    const wanted = norm(rawValue);
    const option = [...target.options].find(
      (opt) =>
        norm(opt.textContent) === wanted ||
        norm(opt.value) === wanted ||
        norm(opt.textContent).includes(wanted),
    );
    if (!option) {
      return { ok: false, reason: `Option "${rawValue}" wasn't found in "${fieldHint}".` };
    }
    setReactControlValue(target, option.value);
    void blinkElement(target, "input");
    return { ok: true, applied: option.textContent?.trim() || rawValue, label: fieldHint };
  }

  const finalVal =
    String(target.type || "").toLowerCase() === "date" ? normalizeSpokenDate(rawValue) : rawValue;
  setReactControlValue(target, finalVal);
  void blinkElement(target, "input");
  return { ok: true, applied: finalVal, label: fieldHint };
}

function isButtonVisible(el) {
  if (!el || el.disabled) return false;
  if (el.closest && el.closest(".raja-widget")) return false;
  if (el.offsetParent !== null) return true;
  // position: fixed elements have offsetParent === null even when visible
  if (typeof el.getClientRects === "function" && el.getClientRects().length > 0) return true;
  return false;
}

function getClickableLabel(el) {
  return String(
    el.textContent || el.getAttribute?.("aria-label") || el.getAttribute?.("title") || "",
  )
    .replace(/\s+/g, " ")
    .trim();
}

function scoreButtonMatch(candidateNorm, wantedNorm) {
  if (!candidateNorm || !wantedNorm) return 0;
  if (candidateNorm === wantedNorm) return 1.0;
  if (candidateNorm.includes(wantedNorm)) return 0.9;
  if (wantedNorm.length >= 4 && wantedNorm.includes(candidateNorm)) return 0.82;

  const cTokens = candidateNorm.split(" ").filter(Boolean);
  const wTokens = wantedNorm.split(" ").filter(Boolean);
  if (!cTokens.length || !wTokens.length) return 0;

  let hits = 0;
  for (const wt of wTokens) {
    if (
      cTokens.some(
        (ct) =>
          ct === wt ||
          (wt.length >= 3 && (ct.startsWith(wt) || wt.startsWith(ct))) ||
          (Math.abs(ct.length - wt.length) <= 1 &&
            ct.length >= 2 &&
            wt.length >= 2 &&
            ct[0] === wt[0]),
      )
    ) {
      hits++;
    }
  }
  return (hits / Math.max(wTokens.length, cTokens.length)) * 0.8;
}

async function clickButtonOrTabInDom(root, targetText, { tabsOnly = false } = {}) {
  const wanted = norm(String(targetText || "").replace(/[.?!,]+$/g, ""));
  if (!wanted) return { ok: false };

  const selector = tabsOnly
    ? '[role="tab"], .tab-btn, .inventory-tab-btn, .inventory-subtab-btn, .cov-tab, .diet-tab, .report-tab, .dashboard-tab'
    : 'button, [role="tab"], [role="button"], a';

  // Strictly prioritize the topmost visible popup, then active page content, then full document
  const scopes = getPrioritizedScopes(root);

  let best = null;
  let bestScore = 0;
  const seen = new Set();

  for (let sIdx = 0; sIdx < scopes.length; sIdx++) {
    const scope = scopes[sIdx];
    const scopeBonus = sIdx === 0 && scopes.length > 2 ? 0.05 : 0;
    let nodes = [];
    try {
      nodes = [...scope.querySelectorAll(selector)];
    } catch {
      continue;
    }
    for (const el of nodes) {
      if (seen.has(el) || !isButtonVisible(el)) continue;
      seen.add(el);
      const label = getClickableLabel(el);
      const score = scoreButtonMatch(norm(label), wanted) + scopeBonus;
      if (score > bestScore) {
        bestScore = score;
        best = { el, label };
      }
    }
    if (bestScore >= 1.0) break;
  }

  if (!best || bestScore < 0.6) return { ok: false };
  await blinkElement(best.el, "button");
  best.el.click();
  return { ok: true, label: best.label || targetText };
}

function scrollToSectionInDom(root, headingText) {
  if (!root) return { ok: false };
  const wanted = norm(headingText);
  if (wanted === "top") {
    window.scrollTo({ top: 0, behavior: "smooth" });
    return { ok: true, label: "top of page" };
  }
  if (wanted === "bottom") {
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
    return { ok: true, label: "bottom of page" };
  }
  const nodes = [...root.querySelectorAll("h1, h2, h3, summary, .card-title, button")];
  const target = nodes.find((el) => norm(el.textContent).includes(wanted));
  if (!target) return { ok: false };

  const card = target.closest(".card") || target;
  card.scrollIntoView({ behavior: "smooth", block: "start" });
  card.classList.add("raja-section-highlight");
  setTimeout(() => card.classList.remove("raja-section-highlight"), 1600);
  return { ok: true, label: target.textContent?.trim() || headingText };
}

async function paginateInDom(root, action, pageNum = null) {
  if (!root) return { ok: false, reason: "No page content loaded." };
  const buttons = [...root.querySelectorAll("button")].filter((el) => el.offsetParent !== null);

  if (action === "goto" && pageNum != null) {
    const match = buttons.find((el) => norm(el.textContent) === String(pageNum));
    if (match && !match.disabled) {
      await blinkElement(match, "button");
      match.click();
      return { ok: true, text: `Moved to page ${pageNum}.` };
    }
    return { ok: false, reason: `Page ${pageNum} button isn't available right now.` };
  }

  const labelMap = {
    next: ["next", "›", "»"],
    prev: ["prev", "previous", "‹", "«"],
    first: ["first", "«"],
    last: ["last", "»"],
  };
  const keys = labelMap[action] || [];
  const match = buttons.find((el) => {
    const t = norm(`${el.textContent} ${el.getAttribute("aria-label") || ""}`);
    return keys.some((k) => t === k || t.includes(k));
  });

  if (!match) {
    return { ok: false, reason: "No pagination controls found on this page." };
  }
  if (match.disabled) {
    return {
      ok: false,
      reason: `Already at the ${action === "next" || action === "last" ? "last" : "first"} page.`,
    };
  }
  await blinkElement(match, "button");
  match.click();
  return { ok: true, text: `Switched to the ${action} page.` };
}

function parseFieldAssignment(raw) {
  // Matches: "set location to Ajodhya", "fill start date 2026-12-01", "search rice"
  const searchMatch = raw.match(/^(?:search|find)\s+(?:for\s+)?(.+)$/i);
  if (searchMatch) {
    return { field: "search", value: searchMatch[1].trim() };
  }
  const setMatch = raw.match(
    /^(?:set|fill|enter|type|write|put|select|choose|change|filter(?:\s+by)?)\s+([a-z0-9\s/_-]+?)\s+(?:to|as|=|:)\s*(.+)$/i,
  );
  if (setMatch) {
    const field = setMatch[1]
      .replace(/^(?:the|input|field)\s+/i, "")
      .replace(/\s+(?:input|field|value)$/i, "")
      .trim();
    const value = setMatch[2].replace(/[.?!]+$/, "").trim();
    if (field && value) return { field, value };
  }
  return null;
}

function formatControlCurrentValue(el) {
  if (!el) return "";
  if (el.tagName.toLowerCase() === "select") {
    const selected = el.options?.[el.selectedIndex];
    return selected?.textContent?.trim() || el.value || "";
  }
  return String(el.value || "").trim();
}

function getReadableFieldLabel(el) {
  const fromWrap = el.closest("label");
  if (fromWrap) {
    // Exclude option text inside nested <select>
    const clone = fromWrap.cloneNode(true);
    clone.querySelectorAll("select, input, textarea, button").forEach((n) => n.remove());
    const text = clone.textContent?.replace(/\s+/g, " ").trim();
    if (text) return text;
  }
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    const text = lbl?.textContent?.replace(/\s+/g, " ").trim();
    if (text) return text;
  }
  return (
    el.getAttribute("aria-label") ||
    el.getAttribute("placeholder") ||
    el.getAttribute("name") ||
    el.type ||
    "Field"
  ).trim();
}

function expandCollapsedFiltersIfAny(root) {
  if (!root) return;
  const toggles = [...root.querySelectorAll("button, summary")];
  for (const btn of toggles) {
    const t = norm(btn.textContent);
    if (
      (t.includes("filter") || t === "show filters") &&
      btn.getAttribute("aria-expanded") === "false"
    ) {
      btn.click();
    }
  }
}

export function collectPageFilterFields(root) {
  if (!root) return { locationInfo: null, fields: [] };
  const controls = [...root.querySelectorAll("input, select, textarea")].filter((el) => {
    const type = String(el.type || "").toLowerCase();
    if (el.disabled) return false;
    if (el.closest(".raja-widget")) return false;
    if (
      el.closest(
        ".pagination, .pagination-bar, .pagination-pages-row, .pagination-controls, .table-pagination",
      )
    )
      return false;
    if (["hidden", "file", "submit", "button", "radio"].includes(type)) return false;
    // Allow styled checkboxes inside .sliding-toggle whose wrapper <label> is visible
    if (type === "checkbox") {
      const host = el.closest("label") || el.closest(".sliding-toggle") || el;
      return host.offsetParent !== null;
    }
    return el.offsetParent !== null;
  });

  let locationInfo = null;
  const fields = [];
  const seenLabels = new Set();

  const orderedEntries = [];

  // Include visible tab bar anchored at its actual DOM position so sequence matches UI
  const tabSelector =
    '[role="tab"], .tab-btn, .inventory-tab-btn, .inventory-subtab-btn, .cov-tab, .diet-tab, .report-tab, .dashboard-tab';
  const tabButtons = [...root.querySelectorAll(tabSelector)].filter(
    (el) => !el.disabled && el.offsetParent !== null && !el.closest(".raja-widget"),
  );
  if (tabButtons.length >= 2) {
    const seenTabs = new Set();
    const tabOptions = [];
    let activeTab = "";
    for (const btn of tabButtons) {
      const text = (btn.textContent || "").replace(/\s+/g, " ").trim();
      const key = norm(text);
      if (!text || seenTabs.has(key)) continue;
      seenTabs.add(key);
      const isActive =
        btn.getAttribute("aria-selected") === "true" ||
        btn.classList.contains("active") ||
        btn.classList.contains("is-active");
      if (isActive && !activeTab) activeTab = text;
      tabOptions.push({ value: text, label: text, active: isActive });
    }
    if (tabOptions.length >= 2) {
      orderedEntries.push({
        anchor: tabButtons[0],
        field: {
          label: "Tab",
          labelNorm: "tab",
          type: "tabs",
          currentValue: activeTab || tabOptions[0].label,
          rawValue: activeTab || tabOptions[0].value,
          options: tabOptions,
        },
      });
    }
  }

  for (const el of controls) {
    const label = getReadableFieldLabel(el);
    const labelNorm = norm(label);
    const isCheckbox = String(el.type || "").toLowerCase() === "checkbox";
    const pickerEl = el.closest(".diet-ingredient-picker");
    const selectedItems = pickerEl
      ? [...pickerEl.querySelectorAll(".diet-ingredient-chips .diet-ingredient-chip")]
          .map((chip) => {
            const clone = chip.cloneNode(true);
            clone.querySelectorAll("button").forEach((b) => b.remove());
            return (clone.textContent || "").replace(/\s+/g, " ").trim();
          })
          .filter(Boolean)
      : [];
    const currentValue = isCheckbox
      ? el.checked
        ? "On"
        : "Off"
      : selectedItems.length
        ? selectedItems.join(", ")
        : formatControlCurrentValue(el);

    if (
      /\b(rows?\s*per\s*page|page\s*size|per\s*page|go\s*to\s*page|jump\s*to\s*page)\b/.test(
        labelNorm,
      )
    ) {
      continue;
    }

    if (labelNorm.includes("location")) {
      if (!locationInfo) {
        locationInfo = { label, value: currentValue || "Not selected" };
      }
      continue; // Print location, do NOT ask user for input
    }

    const tag = el.tagName.toLowerCase();
    const isLiveSuggestion = Boolean(
      el.closest(".diet-ingredient-picker") ||
      el.getAttribute("aria-autocomplete") === "list" ||
      el.getAttribute("role") === "combobox",
    );
    const inputType = isLiveSuggestion
      ? "suggestion"
      : tag === "select"
        ? "select"
        : tag === "textarea"
          ? "textarea"
          : String(el.type || "text").toLowerCase();
    const key = `${labelNorm}|${inputType}`;
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);

    const options =
      tag === "select"
        ? [...el.options].map((o) => ({
            value: o.value,
            label: (o.textContent || o.value || "").trim(),
          }))
        : [];

    // Preserve datalist / suggestion options when linked via list=""
    let suggestions = [];
    const listId = el.getAttribute("list");
    if (listId) {
      const dl = document.getElementById(listId);
      if (dl) {
        suggestions = [...dl.querySelectorAll("option")]
          .map((o) => (o.value || o.textContent || "").trim())
          .filter(Boolean);
      }
    }

    orderedEntries.push({
      anchor: el,
      field: {
        label,
        labelNorm,
        type: inputType,
        currentValue,
        rawValue: isCheckbox
          ? el.checked
            ? "on"
            : "off"
          : tag === "select"
            ? el.value
            : String(el.value || ""),
        checked: isCheckbox ? Boolean(el.checked) : undefined,
        placeholder: el.getAttribute("placeholder") || "",
        min: el.getAttribute("min") || undefined,
        max: el.getAttribute("max") || undefined,
        step: el.getAttribute("step") || undefined,
        options,
        suggestions,
        selectedItems,
      },
    });
  }

  // Sort strictly by exact UI/DOM order (top-to-bottom, left-to-right)
  orderedEntries.sort((a, b) => {
    if (a.anchor === b.anchor) return 0;
    const pos = a.anchor.compareDocumentPosition(b.anchor);
    if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });

  for (const entry of orderedEntries) {
    fields.push(entry.field);
  }

  return { locationInfo, fields };
}

function findActiveFormSubmitButton(root) {
  if (!root) return null;
  const ignorePattern =
    /^(cancel|reset|clear|close|back|skip|delete|remove|edit|hide|show|filters?|next|prev|previous|today|auto gps)/i;
  const candidates = [
    ...root.querySelectorAll(
      'form button[type="submit"], form input[type="submit"], form button.primary',
    ),
  ].filter((el) => el.offsetParent !== null && !el.closest(".raja-widget"));

  for (const el of candidates) {
    const raw =
      el.tagName.toLowerCase() === "input"
        ? el.value
        : el.textContent || el.getAttribute("aria-label") || "";
    const label = String(raw || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!label || ignorePattern.test(label)) continue;
    return { el, label, disabled: Boolean(el.disabled) };
  }

  // Fallback for non-<form> filter bars with an explicit Apply / Refresh Preview / Generate button
  const fallbackLabels = ["Refresh Preview", "Apply Filters", "Generate", "Submit", "Save"];
  const allButtons = [...root.querySelectorAll("button")].filter(
    (el) => el.offsetParent !== null && !el.closest(".raja-widget"),
  );
  for (const wanted of fallbackLabels) {
    const match = allButtons.find((el) => norm(el.textContent) === norm(wanted));
    if (match) {
      const label = String(match.textContent || wanted)
        .replace(/\s+/g, " ")
        .trim();
      return { el: match, label, disabled: Boolean(match.disabled) };
    }
  }
  return null;
}

function summarizeCurrentPageFields(root) {
  const { locationInfo, fields } = collectPageFilterFields(root);
  const lines = [];
  if (locationInfo?.value) {
    lines.push(`• Location: ${locationInfo.value}`);
  }
  for (const f of fields || []) {
    const val = String(f.currentValue || "").trim();
    if (!val) continue;
    let displayVal = val;
    if (f.type === "select" && Array.isArray(f.options)) {
      const opt = f.options.find((o) => String(o.value) === val || norm(o.label) === norm(val));
      if (opt?.label) displayVal = opt.label;
    }
    lines.push(`• ${f.label}: ${displayVal}`);
  }
  return lines.length ? lines.join("\n") : "• No values entered yet";
}

function promptForFilterStep(fields, index) {
  const f = fields[index];
  const stepNum = index + 1;
  const total = fields.length;
  const currentHint = f.currentValue ? ` (current: ${f.currentValue})` : "";
  return `Filter ${stepNum}/${total} — ${f.label}${currentHint}`;
}

import { answerFeatureQuestion } from "./rajaKnowledge";
import { api } from "../../lib/api";
import { blinkElement } from "./rajaVoice";

const GESTURE_ANSWERS = [
  {
    id: "pagination",
    title: "Pagination Gesture",
    keywords: [
      "pagination",
      "paginate",
      "page change",
      "change page",
      "switch page",
      "turn page",
      "next page",
      "previous page",
      "prev page",
      "page swipe",
      "list swipe",
      "table swipe",
      "move page",
      "flip page",
    ],
    answer:
      "Pagination gesture:\n• Tap and hold still for 1 second on a list or table (don't drag right away so normal scrolling keeps working).\n• Once armed, swipe left for the next page or swipe right for the previous page.",
  },
  {
    id: "date",
    title: "Date Change Gesture",
    keywords: [
      "date",
      "day",
      "week",
      "today",
      "yesterday",
      "tomorrow",
      "jump to today",
      "previous day",
      "next day",
      "prev day",
      "reset date",
      "switch date",
      "change date",
      "date change",
      "double tap",
      "double click",
      "date swipe",
    ],
    answer:
      "Date change gesture (Add Expenses, Marketing List, Diet Chart, Diet & Stock):\n• Swipe right on empty space to go to the previous date/week.\n• Swipe left on empty space to go to the next date/week (capped at Today on Add Expenses).\n• Double-tap (mobile) or double-click (desktop) on empty space to jump back to Today.",
  },
  {
    id: "magnifier",
    title: "Page Magnification Gesture",
    keywords: [
      "magnif",
      "magnifier",
      "magnifying",
      "lens",
      "zoom",
      "enlarge",
      "bigger",
      "read small",
      "small text",
      "close up",
      "closeup",
      "screen zoom",
      "page zoom",
      "zoom in",
      "zoom out",
    ],
    answer:
      "Page magnification gesture (2.2× lens):\n• Double-tap and hold with one finger for 1 second anywhere on the screen to open the circular magnifying lens.\n• Drag your finger to move the lens across the page, and lift your finger to close it.",
  },
  {
    id: "proof_zoom",
    title: "Proof / PDF Zoom Gesture",
    keywords: [
      "proof",
      "pdf",
      "receipt",
      "bill",
      "pinch",
      "two finger",
      "2 finger",
      "image zoom",
      "photo zoom",
      "document zoom",
    ],
    answer:
      "Proof Viewer (PDF / image) gesture:\n• Use a two-finger pinch to zoom in or out on receipts and PDFs, or tap the Zoom In / Zoom Out toolbar buttons.",
  },
];

function matchGestureAnswer(q) {
  const norm = q.replace(/-/g, " ");
  const isGestureQuery =
    /\b(gestures?|swiping|swipes?|pinch\w*|magnif\w*|lens|zoom\w*|enlarg\w*|double\s+tap\w*|double\s+click\w*|long\s+press\w*|tap\s+and\s+hold|shortcuts?|touch)\b/.test(
      norm,
    ) ||
    (/\b(how\s+(do|can|to|does)|what\s+(is|are)|which|explain|tell\s+me)\b/.test(norm) &&
      /\b(paginat\w*|date|day|week|today|page|lens|zoom\w*|magnif\w*|proof|pdf|pinch\w*|scroll|hold|small\s+text)\b/.test(
        norm,
      ));

  if (!isGestureQuery) return null;

  let best = null;
  let bestScore = 0;

  for (const item of GESTURE_ANSWERS) {
    let score = 0;
    for (const kw of item.keywords) {
      if (norm.includes(kw)) {
        score += kw.includes(" ") ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  // Tie-break: if user asks about both magnification and proof/pdf, prefer proof zoom
  if (best && bestScore > 0) {
    if (
      best.id === "magnifier" &&
      /\b(proof|pdf|receipt|bill|pinch|two\s*finger|2\s*finger)\b/.test(q)
    ) {
      const proofItem = GESTURE_ANSWERS.find((g) => g.id === "proof_zoom");
      if (proofItem) return proofItem.answer;
    }
    return best.answer;
  }

  // General gesture overview when asking about gestures without specifying which one
  if (/\b(gesture|gestures|shortcuts?|touch|how\s+to\s+swipe)\b/.test(q)) {
    return (
      "Available gestures in Daily Expenses:\n\n" +
      GESTURE_ANSWERS.map((g) => g.answer).join("\n\n")
    );
  }

  return null;
}

export async function executeRajaCommand(
  rawInput,
  { user, currentPath, navigate, mainContentRef, filterSession = null },
) {
  const input = String(rawInput || "").trim();
  const q = norm(input);
  const root = mainContentRef?.current || document.querySelector(".main-content") || document.body;

  if (!input) {
    return { reply: "Type a request and I'll help you navigate, filter, scroll, or paginate." };
  }

  // 0. Active one-by-one filter input wizard
  if (filterSession && Array.isArray(filterSession.fields) && filterSession.fields.length > 0) {
    if (/^(cancel|stop|exit|quit|done)$/.test(q)) {
      return {
        reply: "Stopped filter entry. Any values already entered remain applied.",
        filterSession: null,
      };
    }

    const currentField = filterSession.fields[filterSession.index];
    let stepStatus = "";

    if (/^(skip|keep|next|-)$/.test(q)) {
      stepStatus = `Kept "${currentField.label}" as "${currentField.currentValue || "blank"}".`;
    } else if (currentField.type === "suggestion") {
      const picked = await selectLiveSuggestion(mainContentRef, currentField.label, input);
      if (picked.ok) {
        stepStatus = `Added "${picked.label}" to ${currentField.label}.`;
      } else {
        const filled = fillFieldInDom(root, currentField.label, input);
        if (!filled.ok) {
          return {
            reply: `${picked.reason}\n${promptForFilterStep(filterSession.fields, filterSession.index)}`,
            filterSession,
          };
        }
        stepStatus = `Set "${filled.label}" to "${filled.applied}".`;
      }
    } else if (currentField.type === "checkbox") {
      const el = findControlByLabel(root, currentField.label);
      if (!el) {
        return {
          reply: `I couldn't find the "${currentField.label}" toggle on this page.\n${promptForFilterStep(filterSession.fields, filterSession.index)}`,
          filterSession,
        };
      }
      const wantOn = /^(on|true|yes|1|enable|enabled|checked)$/i.test(input.trim());
      const wantOff = /^(off|false|no|0|disable|disabled|unchecked)$/i.test(input.trim());
      const wantToggle = /^toggle$/i.test(input.trim());
      if (!wantOn && !wantOff && !wantToggle) {
        return {
          reply: `Please choose On or Off for "${currentField.label}".\n${promptForFilterStep(filterSession.fields, filterSession.index)}`,
          filterSession,
        };
      }
      const targetState = wantToggle ? !el.checked : wantOn;
      if (Boolean(el.checked) !== targetState) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.click();
      }
      stepStatus = `Turned "${currentField.label}" ${targetState ? "On" : "Off"}.`;
    } else if (currentField.type === "tabs") {
      const clicked = await clickButtonOrTabInDom(root, input, { tabsOnly: true });
      if (!clicked.ok) {
        return {
          reply: `Tab "${input}" wasn't found.\n${promptForFilterStep(filterSession.fields, filterSession.index)}`,
          filterSession,
        };
      }
      stepStatus = `Switched to "${clicked.label}" tab.`;
    } else {
      const filled = fillFieldInDom(root, currentField.label, input);
      if (!filled.ok) {
        return {
          reply: `${filled.reason}\n${promptForFilterStep(filterSession.fields, filterSession.index)}`,
          filterSession,
        };
      }
      stepStatus = `Set "${filled.label}" to "${filled.applied}".`;
    }

    // Re-scan live UI controls after each step so newly enabled or conditional fields
    // (e.g., Add Expense: Category -> Item -> Other item) are included in exact UI order.
    const prevCurrent = currentField;
    const isCategoryStep = prevCurrent.labelNorm.includes("category");
    let liveFields = [];
    let resolvedNextIndex = -1;
    const maxChecks = isCategoryStep ? 8 : 2;

    for (let attempt = 0; attempt < maxChecks; attempt += 1) {
      await waitMs(attempt === 0 ? 120 : 180);
      liveFields = collectPageFilterFields(root).fields;
      const liveCurrIdx = liveFields.findIndex(
        (f) => f.labelNorm === prevCurrent.labelNorm && f.type === prevCurrent.type,
      );
      if (liveCurrIdx >= 0 && liveCurrIdx + 1 < liveFields.length) {
        resolvedNextIndex = liveCurrIdx + 1;
        const upcoming = liveFields[resolvedNextIndex];
        // For Category -> Item, wait briefly for async /meta/items/:id options to arrive
        if (!isCategoryStep || upcoming.type !== "select" || (upcoming.options?.length || 0) > 2) {
          break;
        }
      } else if (liveCurrIdx >= 0) {
        resolvedNextIndex = -1;
        if (!isCategoryStep) break;
      }
    }

    if (resolvedNextIndex >= 0 && resolvedNextIndex < liveFields.length) {
      return {
        reply: `${stepStatus}\n\n${promptForFilterStep(liveFields, resolvedNextIndex)}`,
        filterSession: { ...filterSession, fields: liveFields, index: resolvedNextIndex },
      };
    }

    // All inputs finished — summarize entered values and offer the original form's submit button
    const summaryText = summarizeCurrentPageFields(root);
    const submitInfo = findActiveFormSubmitButton(root);

    if (submitInfo && !submitInfo.disabled) {
      return {
        reply: `${stepStatus}\n\nSummary:\n${summaryText}\n\nReady to submit?`,
        filterSession: null,
        showMinimize: true,
        pendingAction: {
          confirmLabel: submitInfo.label,
          cancelLabel: "Cancel",
          action: async () => {
            if (!submitInfo.el || !submitInfo.el.isConnected) {
              const retryBtn = findActiveFormSubmitButton(
                mainContentRef?.current || document.querySelector(".main-content") || document.body,
              );
              if (!retryBtn || retryBtn.disabled) {
                return {
                  reply: `Couldn't click "${submitInfo.label}" right now. Please submit directly on the form.`,
                };
              }
              retryBtn.el.click();
              await waitMs(120);
              return { reply: `Submitted using "${retryBtn.label}".` };
            }
            submitInfo.el.click();
            await waitMs(120);
            return { reply: `Submitted using "${submitInfo.label}".` };
          },
        },
      };
    }

    if (submitInfo && submitInfo.disabled) {
      return {
        reply: `${stepStatus}\n\nSummary:\n${summaryText}\n\n"${submitInfo.label}" is currently disabled. Please complete any remaining required field on the form.`,
        filterSession: null,
        showMinimize: true,
      };
    }

    return {
      reply: `${stepStatus}\n\nSummary:\n${summaryText}\n\nAll fields updated.`,
      filterSession: null,
      showMinimize: true,
    };
  }

  // 0b. Open "Filter" dropdown inside topmost popup if open; otherwise start one-by-one filter wizard
  if (/^(open|show|fill|set|start)?\s*filters?$/.test(q)) {
    const topPopup = getTopmostVisiblePopup();
    if (topPopup && /^(open|show)\s+filters?$/.test(q)) {
      const ddRes = await openDropdownInDom(topPopup, "filter");
      if (ddRes.ok) {
        return { reply: `Opened "${ddRes.label}" dropdown.` };
      }
    }
    expandCollapsedFiltersIfAny(root);
    await waitMs(120);
    const { locationInfo, fields } = collectPageFilterFields(root);
    const locLine = locationInfo
      ? `Location: ${locationInfo.value} (auto-shown, no input needed).`
      : null;

    if (!fields.length) {
      return {
        reply: locLine
          ? `${locLine}\nNo other editable filter inputs found on this page.`
          : "No editable filter inputs were found on this page.",
        filterSession: null,
      };
    }

    const header = locLine ? `${locLine}\n\n` : "";
    return {
      reply: `${header}${promptForFilterStep(fields, 0)}`,
      filterSession: { fields, index: 0 },
    };
  }

  // 0b2. Navigation pane open/close ("Hey Raja open", "open navigation pane", "open menu", etc.)
  const wantsOpenNav =
    /^open$/.test(q) ||
    /^(?:open|show)\s+(?:the\s+)?(?:nav|navigation|navigation\s+pane|nav\s+pane|navigation\s+drawer|drawer|menu|sidebar|side\s+bar)$/.test(
      q,
    );
  const wantsCloseNav =
    /^(?:close|hide)\s+(?:the\s+)?(?:nav|navigation|navigation\s+pane|nav\s+pane|navigation\s+drawer|drawer|menu|sidebar|side\s+bar)$/.test(
      q,
    );
  if (wantsOpenNav || wantsCloseNav) {
    const toggleBtn = document.querySelector(".drawer-toggle");
    const drawer = document.querySelector(".navigation-drawer");
    if (!toggleBtn) {
      return { reply: "I couldn't find the navigation menu button on this screen." };
    }
    const isOpen = Boolean(drawer && drawer.classList.contains("open"));
    if (wantsOpenNav && isOpen) {
      return { reply: "The navigation pane is already open." };
    }
    if (wantsCloseNav && !isOpen) {
      return { reply: "The navigation pane is already closed." };
    }
    await blinkElement(toggleBtn, "button");
    toggleBtn.click();
    return {
      reply: wantsOpenNav ? "Opened the navigation pane." : "Closed the navigation pane.",
    };
  }

  // 0c. Gesture Q&A (pagination, date change, magnification, proof zoom)
  const gestureReply = matchGestureAnswer(q);
  if (gestureReply) {
    return { reply: gestureReply };
  }

  // 0d. Smart Feature Q&A (understands natural questions about any app feature)
  const featureReply = answerFeatureQuestion(input, { allowFallback: false });
  if (featureReply) {
    return { reply: featureReply };
  }

  // 1. Strictly text-only refusal for voice/audio/image requests
  if (
    /\b(voice|mic|microphone|speak|audio|read aloud|tts|stt|photo|camera|upload image|attach)\b/.test(
      q,
    )
  ) {
    return {
      reply:
        "I'm a text-only assistant. Please type your request and I'll open pages, fill filters, scroll sections, or paginate for you.",
    };
  }

  // 2. Help / capabilities / greeting
  if (
    /^(hi|hello|hey|namaste|help|what can you do|commands)$/.test(q) ||
    q.includes("what can you do")
  ) {
    const allowedCount = RAJA_ROUTES.filter((r) => canAccessRoute(user, r)).length;
    return {
      reply:
        `Hi! I'm Raja, your text-only Daily Expenses assistant. You have access to ${allowedCount} pages. Try:\n` +
        `• "Open Diet Chart" or "Open Recipe List"\n` +
        `• "This month" / "Download Excel"\n` +
        `• "Open filter" (walks through page filters one by one)\n• "Search rice"\n` +
        `• "Scroll to Preview" / "Scroll to top"\n` +
        `• "Next page" / "Page 2"`,
    };
  }

  // 3. List accessible pages
  if (q.includes("list pages") || q.includes("all pages") || q.includes("which pages")) {
    const names = RAJA_ROUTES.filter((r) => canAccessRoute(user, r)).map((r) => r.label);
    return {
      reply: `Pages available for your role:\n${names.join(", ")}.`,
    };
  }

  // 4. Domain Q&A shortcuts
  if (q.includes("swagger") || q.includes("api docs") || q.includes("openapi")) {
    return {
      reply:
        "API documentation (Swagger UI) is at https://daily-expenses-8pbr.vercel.app/api/docs (OpenAPI JSON at /api/openapi.json).",
    };
  }
  if (q.includes("manual stock in") || (q.includes("stock in") && q.includes("add"))) {
    return {
      reply:
        "Manual Stock In entry controls are intentionally removed from Inventory. You can record Stock Out manually, and view past entries in the Stock In history tab.",
    };
  }

  // 5. Safety confirmation gate for destructive intents
  if (
    /\b(delete|remove|clean database|wipe database|restore database|reset diet chart)\b/.test(q)
  ) {
    return {
      reply: "That action modifies or removes data. Are you sure you want me to proceed?",
      pendingAction: {
        summary: input,
        action: async () => ({
          reply:
            "For safety, please click the exact Delete / Clean / Restore button on the page (and enter your Admin 4-digit Reset PIN if on Backup & Restore).",
        }),
      },
    };
  }

  // 6. Pagination commands
  const gotoMatch = q.match(/^(?:go to\s+)?page\s+(\d+)$/);
  if (gotoMatch) {
    const res = await paginateInDom(root, "goto", Number(gotoMatch[1]));
    return { reply: res.ok ? res.text : res.reason };
  }
  if (/\b(next page|go next)\b/.test(q)) {
    const res = await paginateInDom(root, "next");
    return { reply: res.ok ? res.text : res.reason };
  }
  if (/\b(prev page|previous page|go back page)\b/.test(q)) {
    const res = await paginateInDom(root, "prev");
    return { reply: res.ok ? res.text : res.reason };
  }
  if (/\b(first page)\b/.test(q)) {
    const res = await paginateInDom(root, "first");
    return { reply: res.ok ? res.text : res.reason };
  }
  if (/\b(last page)\b/.test(q)) {
    const res = await paginateInDom(root, "last");
    return { reply: res.ok ? res.text : res.reason };
  }

  // 7. Quick scroll commands
  const scrollMatch = input.match(
    /^(?:scroll(?:\s+to|\s+down\s+to|\s+up\s+to)?|jump\s+to)\s+(.+)$/i,
  );
  if (scrollMatch) {
    const target = scrollMatch[1].trim();
    const res = scrollToSectionInDom(root, target);
    return {
      reply: res.ok
        ? `Scrolled to "${res.label}".`
        : `I couldn't find a "${target}" section on the current page.`,
    };
  }
  if (q === "scroll down") {
    window.scrollBy({ top: Math.round(window.innerHeight * 0.75), behavior: "smooth" });
    return { reply: "Scrolled down." };
  }
  if (q === "scroll up") {
    window.scrollBy({ top: -Math.round(window.innerHeight * 0.75), behavior: "smooth" });
    return { reply: "Scrolled up." };
  }

  // 8. Period presets & Excel/PDF button actions on current page (or route directly to Recipe List)
  if (
    /\b(download excel|export excel|recipe excel)\b/.test(q) &&
    (q.includes("recipe") || currentPath === "/diet-chart-excel")
  ) {
    const excelRoute = RAJA_ROUTES.find((r) => r.path === "/diet-chart-excel");
    if (!canAccessRoute(user, excelRoute)) {
      return { reply: getDeniedMessage(excelRoute) };
    }
    if (currentPath !== "/diet-chart-excel") {
      navigate("/diet-chart-excel");
      await waitMs(350);
    }
    const freshRoot =
      mainContentRef?.current || document.querySelector(".main-content") || document.body;
    const presetHit = q.includes("this month")
      ? "This Month"
      : q.includes("next week")
        ? "Next Week"
        : q.includes("last 30")
          ? "Last 30 Days"
          : q.includes("this week")
            ? "This Week"
            : null;
    if (presetHit) {
      await clickButtonOrTabInDom(freshRoot, presetHit);
      await waitMs(180);
    }
    const clicked = await clickButtonOrTabInDom(freshRoot, "Download Excel");
    return {
      reply: clicked.ok
        ? `Opened Recipe List${presetHit ? ` (${presetHit})` : ""} and started downloading the Excel file.`
        : "Opened Recipe List. Click Download Excel when ready.",
    };
  }

  // 9. Form / filter filling on active page
  const assignment = parseFieldAssignment(input);
  if (assignment) {
    const res = fillFieldInDom(root, assignment.field, assignment.value);
    return {
      reply: res.ok ? `Set "${res.label}" to "${res.applied}".` : res.reason,
    };
  }

  // 10. Switch tab explicitly
  const tabMatch = input.match(/^(?:switch to|open tab|go to tab|tab)\s+(.+)$/i);
  if (tabMatch) {
    const label = tabMatch[1].replace(/\s+tab$/i, "").trim();
    const res = await clickButtonOrTabInDom(root, label, { tabsOnly: true });
    return {
      reply: res.ok
        ? `Switched to the "${res.label}" tab.`
        : `I couldn't find a "${label}" tab on this page.`,
    };
  }

  // 11. Click button / preset chip directly on active page (tolerates common STT variants)
  const clickMatch =
    input.match(
      /^(?:click|klick|clic|quick|clip|clock|press|tap|hit|push|download|export)(?:\s+(?:on|the|at|button|btn))+\s+(.+)$/i,
    ) ||
    input.match(
      /^(?:click|klick|clic|quick|clip|clock|press|tap|hit|push|download|export)\s+(.+)$/i,
    );
  if (clickMatch) {
    const label = clickMatch[1]
      .replace(/^(?:on|the|at)\s+/i, "")
      .replace(/\s+(?:button|btn|link|icon|chip)[.?!]*$/i, "")
      .replace(/[.?!]+$/g, "")
      .trim();
    const res = await clickButtonOrTabInDom(root, label);
    if (res.ok) {
      return { reply: `Clicked "${res.label}".` };
    }
    return { reply: `I couldn't find a "${label}" button on this screen.` };
  }
  if (
    /^(this week|next week|this month|last 30 days|refresh preview|download excel|download pdf)$/.test(
      q,
    )
  ) {
    const res = await clickButtonOrTabInDom(root, q);
    if (res.ok) return { reply: `Clicked "${res.label}".` };
  }

  // 11b. Open a dropdown (<select> / combobox) on the topmost visible popup or active page
  const openDropdownMatch = input.match(
    /^open\s+(?:the\s+)?(.+?)(?:\s+(?:drop\s*down|dropdown|select|list))?$/i,
  );
  if (openDropdownMatch) {
    const rawTarget = openDropdownMatch[1].replace(/[.?!]+$/g, "").trim();
    const wantsExplicitDropdown = /\b(?:drop\s*down|dropdown|select)\b/i.test(input);
    const matchingRoute = !wantsExplicitDropdown ? findBestRoute(rawTarget) : null;
    if (!matchingRoute) {
      const ddRes = await openDropdownInDom(root, rawTarget);
      if (ddRes.ok) {
        return { reply: `Opened "${ddRes.label}" dropdown.` };
      }
    }
  }

  // 12. Navigate to matching route (with strict role check)
  const route = findBestRoute(input);
  if (route) {
    if (!canAccessRoute(user, route)) {
      return { reply: getDeniedMessage(route) };
    }
    navigate(route.path);
    return {
      reply: `Opened **${route.label}** (${route.path}).${route.note ? ` ${route.note}` : ""}`,
    };
  }

  // 13. Fallback feature knowledge match for short phrases without question words
  const fallbackFeatureReply = answerFeatureQuestion(input, { allowFallback: true });
  if (fallbackFeatureReply) {
    return { reply: fallbackFeatureReply };
  }

  // 14. Optional Gemini AI intent interpreter (resolves natural phrasing & noisy speech typos)
  const aiResult = await tryInterpretWithAi(input, { user, currentPath, navigate, root });
  if (aiResult) {
    return aiResult;
  }

  return {
    reply:
      'I didn\'t quite catch that. Try asking about any app feature (like "How do reminders work?" or "How to update the Android app?"), typing a page name ("Diet Chart", "Inventory"), a filter ("Set location to Ajodhya"), "Scroll to Preview", or "Next page". Type "Help" to see all commands.',
  };
}

function findControlByLabel(root, fieldLabel) {
  if (!root) return null;
  const hint = norm(fieldLabel);
  const controls = [...root.querySelectorAll("input, select, textarea")].filter((el) => {
    const type = String(el.type || "").toLowerCase();
    if (el.disabled) return false;
    if (["hidden", "file", "submit", "button"].includes(type)) return false;
    if (el.closest(".raja-widget")) return false;
    if (type === "checkbox") {
      const host = el.closest("label") || el.closest(".sliding-toggle") || el;
      return host.offsetParent !== null;
    }
    return el.offsetParent !== null;
  });
  return (
    controls.find((el) => norm(getReadableFieldLabel(el)) === hint) ||
    controls.find((el) => norm(getReadableFieldLabel(el)).includes(hint)) ||
    controls.find((el) => getFieldLabelText(el).includes(hint)) ||
    null
  );
}

export async function syncAndReadSuggestions(mainContentRef, fieldLabel, queryText = "") {
  const root = mainContentRef?.current || document.querySelector(".main-content") || document.body;
  const el = findControlByLabel(root, fieldLabel);
  if (!el) return [];

  // Open the page's React dropdown (focusin bubbles to React) without stealing cursor/focus
  el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
  setReactControlValue(el, queryText);

  // Wait briefly for React to re-render matching suggestions
  await waitMs(80);

  const picker = el.closest(".diet-ingredient-picker") || el.parentElement?.parentElement || root;
  const optionEls = [
    ...picker.querySelectorAll(
      ".diet-ingredient-dropdown .diet-ingredient-option, [role='option'], .suggestion-item, .autocomplete-option",
    ),
  ].filter((opt) => opt.offsetParent !== null);

  const seen = new Set();
  const labels = [];
  for (const opt of optionEls) {
    const text = (opt.textContent || "").replace(/\s+/g, " ").trim();
    const key = norm(text);
    if (!text || seen.has(key)) continue;
    seen.add(key);
    labels.push(text);
    if (labels.length >= 12) break;
  }
  return labels;
}

export async function selectLiveSuggestion(mainContentRef, fieldLabel, optionLabel) {
  const root = mainContentRef?.current || document.querySelector(".main-content") || document.body;
  const el = findControlByLabel(root, fieldLabel);
  if (!el) return { ok: false, reason: `Couldn't find "${fieldLabel}" on this page.` };

  const picker = el.closest(".diet-ingredient-picker") || el.parentElement?.parentElement || root;
  const getOptions = () =>
    [
      ...picker.querySelectorAll(
        ".diet-ingredient-dropdown .diet-ingredient-option, [role='option'], .suggestion-item, .autocomplete-option",
      ),
    ].filter((opt) => opt.offsetParent !== null);

  let optionEls = getOptions();
  if (!optionEls.length) {
    // Open React dropdown without moving focus/cursor away from Raja
    el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    el.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
    const prevVal = String(el.value || "");
    setReactControlValue(el, optionLabel);
    await waitMs(90);
    optionEls = getOptions();
    if (!optionEls.length && prevVal !== optionLabel) {
      setReactControlValue(el, prevVal);
      await waitMs(60);
      optionEls = getOptions();
    }
  }

  const wanted = norm(optionLabel);
  const match =
    optionEls.find((opt) => norm(opt.textContent) === wanted) ||
    optionEls.find((opt) => norm(opt.textContent).includes(wanted));

  if (!match) {
    return { ok: false, reason: `Suggestion "${optionLabel}" wasn't found.` };
  }

  const pickedLabel = (match.textContent || optionLabel).replace(/\s+/g, " ").trim();
  match.click();
  await waitMs(90);

  const selectedItems = readSelectedSuggestionChips(mainContentRef, fieldLabel);
  return { ok: true, label: pickedLabel, selectedItems };
}

export function readSelectedSuggestionChips(mainContentRef, fieldLabel) {
  const root = mainContentRef?.current || document.querySelector(".main-content") || document.body;
  const el = findControlByLabel(root, fieldLabel);
  const picker = el?.closest(".diet-ingredient-picker") || null;
  if (!picker) return [];
  return [...picker.querySelectorAll(".diet-ingredient-chips .diet-ingredient-chip")]
    .map((chip) => {
      const clone = chip.cloneNode(true);
      clone.querySelectorAll("button").forEach((b) => b.remove());
      return (clone.textContent || "").replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}

export async function removeSelectedSuggestionChip(mainContentRef, fieldLabel, chipLabel) {
  const root = mainContentRef?.current || document.querySelector(".main-content") || document.body;
  const el = findControlByLabel(root, fieldLabel);
  const picker = el?.closest(".diet-ingredient-picker") || null;
  if (!picker) return { ok: false };
  const wanted = norm(chipLabel);
  const chip = [...picker.querySelectorAll(".diet-ingredient-chips .diet-ingredient-chip")].find(
    (node) => {
      const clone = node.cloneNode(true);
      clone.querySelectorAll("button").forEach((b) => b.remove());
      return norm(clone.textContent) === wanted;
    },
  );
  const removeBtn = chip?.querySelector("button");
  if (!removeBtn) return { ok: false };
  removeBtn.click();
  await waitMs(60);
  return { ok: true };
}

export async function clearAllPageFilters(mainContentRef) {
  const root = mainContentRef?.current || document.querySelector(".main-content") || document.body;

  // Prefer the page's own Clear / Reset filters button when present
  const buttons = [...root.querySelectorAll("button")].filter(
    (el) => !el.disabled && el.offsetParent !== null && !el.closest(".raja-widget"),
  );
  const clearBtn = buttons.find((el) => {
    const t = norm(el.textContent);
    return (
      t === "clear filters" ||
      t === "clear all filters" ||
      t === "reset filters" ||
      t === "reset all" ||
      t === "clear all" ||
      /^clear\s*\(\d+\)$/.test(t) ||
      t === "clear"
    );
  });

  if (clearBtn) {
    await blinkElement(clearBtn, "button");
    clearBtn.click();
    await waitMs(80);
    return { ok: true, reply: "Cleared all filters on this page." };
  }

  // Fallback: remove selected suggestion chips, uncheck toggle filters, clear non-location text/search inputs
  let clearedCount = 0;
  for (const removeBtn of root.querySelectorAll(
    ".diet-ingredient-chips .diet-ingredient-chip button",
  )) {
    removeBtn.click();
    clearedCount += 1;
  }

  const controls = [...root.querySelectorAll("input, select, textarea")].filter((el) => {
    const type = String(el.type || "").toLowerCase();
    if (el.disabled || el.closest(".raja-widget")) return false;
    if (["hidden", "file", "submit", "button", "radio"].includes(type)) return false;
    if (norm(getReadableFieldLabel(el)).includes("location")) return false; // Never clear auto-selected location
    return type === "checkbox"
      ? Boolean(el.closest("label")?.offsetParent)
      : el.offsetParent !== null;
  });

  for (const el of controls) {
    const type = String(el.type || "").toLowerCase();
    if (type === "checkbox" && el.checked) {
      el.click();
      clearedCount += 1;
    } else if (el.tagName.toLowerCase() === "select") {
      const allOpt = [...el.options].find((o) => o.value === "" || norm(o.textContent) === "all");
      if (allOpt && el.value !== allOpt.value) {
        setReactControlValue(el, allOpt.value);
        clearedCount += 1;
      }
    } else if (["text", "search", "textarea"].includes(type) && el.value) {
      setReactControlValue(el, "");
      clearedCount += 1;
    }
  }

  if (clearedCount === 0) {
    return { ok: true, reply: "All filters are already cleared." };
  }
  return {
    ok: true,
    reply: `Cleared ${clearedCount} filter${clearedCount === 1 ? "" : "s"} on this page.`,
  };
}

function collectVisibleUiContext(root) {
  const buttons = [];
  const fields = [];
  const seenBtn = new Set();
  const seenField = new Set();

  if (root && typeof root.querySelectorAll === "function") {
    for (const el of root.querySelectorAll("button, [role='button'], [role='tab']")) {
      if (el.disabled || el.closest(".raja-widget")) continue;
      if (el.offsetParent === null) continue;
      const text = String(
        el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || "",
      )
        .replace(/\s+/g, " ")
        .trim();
      if (!text || text.length > 60) continue;
      const key = text.toLowerCase();
      if (seenBtn.has(key)) continue;
      seenBtn.add(key);
      buttons.push(text);
      if (buttons.length >= 35) break;
    }

    for (const el of root.querySelectorAll("input, select, textarea")) {
      const type = String(el.type || "").toLowerCase();
      if (el.disabled || ["hidden", "file", "submit", "button"].includes(type)) continue;
      if (el.closest(".raja-widget") || el.offsetParent === null) continue;
      const label = getReadableFieldLabel(el);
      if (!label || label.length > 60) continue;
      const key = label.toLowerCase();
      if (seenField.has(key)) continue;
      seenField.add(key);
      fields.push(label);
      if (fields.length >= 25) break;
    }
  }

  return { buttons, fields };
}

async function tryInterpretWithAi(command, { user, currentPath, navigate, root }) {
  try {
    const allowedRoutes = RAJA_ROUTES.filter((r) => canAccessRoute(user, r)).map((r) => ({
      path: r.path,
      label: r.label,
    }));
    const { buttons, fields } = collectVisibleUiContext(root);
    const resp = await api("/raja/interpret", {
      method: "POST",
      body: JSON.stringify({
        command,
        currentPath,
        routes: allowedRoutes,
        buttons,
        fields,
      }),
    });
    const action = resp?.action;
    if (!action || typeof action !== "object") return null;

    if (action.type === "open_nav" || action.type === "close_nav") {
      const toggleBtn = document.querySelector(".drawer-toggle");
      const drawer = document.querySelector(".navigation-drawer");
      if (!toggleBtn) return null;
      const isOpen = Boolean(drawer && drawer.classList.contains("open"));
      if (action.type === "open_nav" && isOpen)
        return { reply: "The navigation pane is already open." };
      if (action.type === "close_nav" && !isOpen)
        return { reply: "The navigation pane is already closed." };
      await blinkElement(toggleBtn, "button");
      toggleBtn.click();
      return {
        reply:
          action.type === "open_nav"
            ? "Opened the navigation pane."
            : "Closed the navigation pane.",
      };
    }
    if (action.type === "navigate" && action.path) {
      const target = RAJA_ROUTES.find((r) => r.path === action.path);
      if (!target || !canAccessRoute(user, target)) return null;
      navigate(target.path);
      return { reply: `Opened **${target.label}** (${target.path}).` };
    }
    if (action.type === "change_input" && action.field && action.value) {
      const res = fillFieldInDom(root, action.field, action.value);
      return res.ok ? { reply: `Set "${res.label}" to "${res.applied}".` } : { reply: res.reason };
    }
    if (action.type === "click_button" && action.label) {
      const res = await clickButtonOrTabInDom(root, action.label);
      return res.ok ? { reply: `Clicked "${res.label}".` } : null;
    }
    if (action.type === "answer" && action.reply) {
      return { reply: action.reply };
    }
    return null;
  } catch {
    return null;
  }
}
