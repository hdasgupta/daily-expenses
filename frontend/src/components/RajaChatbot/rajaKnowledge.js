/**
 * @file frontend/src/components/RajaChatbot/rajaKnowledge.js
 * @description Offline feature knowledge base and smart natural-language Q&A engine for Raja.
 */

const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "with",
  "by",
  "from",
  "about",
  "as",
  "into",
  "like",
  "through",
  "after",
  "over",
  "between",
  "out",
  "against",
  "during",
  "without",
  "before",
  "under",
  "around",
  "among",
  "can",
  "could",
  "will",
  "would",
  "shall",
  "should",
  "may",
  "might",
  "do",
  "does",
  "did",
  "done",
  "has",
  "have",
  "had",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "it",
  "its",
  "this",
  "that",
  "these",
  "those",
  "what",
  "which",
  "who",
  "whom",
  "where",
  "when",
  "why",
  "how",
  "tell",
  "explain",
  "show",
  "give",
  "know",
  "please",
  "pls",
  "kindly",
  "app",
  "application",
  "system",
  "daily",
  "expenses",
  "feature",
  "features",
  "there",
  "any",
  "some",
  "work",
  "works",
  "used",
  "use",
  "using",
  "make",
]);

const SYNONYM_GROUPS = [
  [
    "reminder",
    "reminders",
    "alert",
    "alerts",
    "notification",
    "notifications",
    "notif",
    "notify",
    "push",
    "popup",
    "pop up",
    "bell",
  ],
  ["marketing", "market", "shopping", "purchase", "buy", "bought", "groceries", "grocery", "list"],
  ["expense", "expenses", "spending", "spend", "cost", "entry", "record", "transaction", "bill"],
  [
    "proof",
    "proofs",
    "receipt",
    "receipts",
    "attachment",
    "invoice",
    "dedup",
    "duplicate",
    "unlinked",
    "anomaly",
    "anomalies",
  ],
  [
    "inventory",
    "stock",
    "restock",
    "reorder",
    "low stock",
    "out of stock",
    "stock out",
    "stock in",
    "coverage",
    "on hand",
    "pinned",
  ],
  ["diet", "meal", "meals", "breakfast", "lunch", "dinner", "tiffin", "food", "menu", "chart"],
  [
    "recipe",
    "recipes",
    "cook",
    "cooking",
    "dish",
    "dishes",
    "preparation",
    "ingredient",
    "ingredients",
  ],
  ["mapping", "mappings", "map", "category", "categories", "similar", "match"],
  [
    "report",
    "reports",
    "analytics",
    "dashboard",
    "summary",
    "chart",
    "graph",
    "trend",
    "drilldown",
    "periodical",
    "survivor",
    "monthly",
  ],
  ["audit", "pack", "compliance", "verification", "verify"],
  ["backup", "restore", "database", "db", "clean", "wipe", "pin", "reset pin"],
  ["job", "jobs", "cron", "schedule", "scheduled", "email", "automated", "status"],
  [
    "location",
    "locations",
    "gps",
    "auto gps",
    "branch",
    "center",
    "centre",
    "place",
    "nearest",
    "distance",
  ],
  [
    "update",
    "updates",
    "updater",
    "upgrade",
    "apk",
    "android",
    "release",
    "github",
    "install",
    "version",
  ],
  ["refresh", "reload", "new build", "build", "cache", "stale", "splash", "loading"],
  [
    "theme",
    "dark",
    "light",
    "mode",
    "night",
    "appearance",
    "ui",
    "mobile",
    "responsive",
    "button",
    "wrap",
    "header",
  ],
  [
    "login",
    "logout",
    "signin",
    "sign in",
    "account",
    "switch account",
    "role",
    "roles",
    "admin",
    "manager",
    "staff",
    "permission",
    "permissions",
    "rbac",
    "access",
  ],
  ["export", "download", "excel", "xlsx", "html", "pdf", "share", "save", "offline"],
  [
    "gesture",
    "gestures",
    "swipe",
    "pinch",
    "magnify",
    "magnifier",
    "zoom",
    "lens",
    "double tap",
    "double click",
    "long press",
    "touch",
  ],
  ["api", "swagger", "openapi", "docs", "documentation", "backend", "endpoint", "server"],
  ["raja", "bot", "chatbot", "assistant", "chat", "command", "commands", "filter", "filters"],
  ["timezone", "time", "date", "ist", "kolkata", "today", "yesterday", "tomorrow"],
];

const SYNONYM_MAP = new Map();
for (const group of SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const term of group) {
    SYNONYM_MAP.set(term, canonical);
  }
}

function stemToken(token) {
  let w = token.toLowerCase().trim();
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("ing") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("tion") && w.length > 6) return w.slice(0, -4) + "t";
  if (w.endsWith("ment") && w.length > 6) return w.slice(0, -4);
  if (w.endsWith("ers") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("ed") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("es") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  return w;
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, " ")
    .replace(/[-/]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function extractMeaningfulTerms(text) {
  const raw = tokenize(text);
  const terms = new Set();
  for (const tok of raw) {
    if (STOP_WORDS.has(tok) && !SYNONYM_MAP.has(tok)) continue;
    terms.add(tok);
    terms.add(stemToken(tok));
    const syn = SYNONYM_MAP.get(tok) || SYNONYM_MAP.get(stemToken(tok));
    if (syn) terms.add(syn);
  }
  return terms;
}

export const FEATURE_KNOWLEDGE = [
  {
    id: "settings_themes",
    title: "Settings, Everyday & Holiday Themes",
    keywords: [
      "settings",
      "theme",
      "themes",
      "everyday theme",
      "holiday theme",
      "sunday theme",
      "light theme",
      "dark theme",
      "sky blue",
      "sage mint",
      "warm sand",
      "deep ocean",
      "midnight slate",
      "charcoal forest",
      "crimson festive",
      "royal marigold",
      "holiday night",
    ],
    answer:
      "Open the Settings button in the top header to choose two independent high-contrast themes:\n• Everyday Theme: pick one Light (Sky Blue, Sage Mint, Warm Sand) or Dark (Deep Ocean, Midnight Slate, Charcoal Forest) preset for regular days.\n• Holiday & Sunday Theme: pick Crimson Festive, Royal Marigold, or Holiday Night — displayed side-by-side and applied automatically only on Sundays and configured holidays (Asia/Kolkata).",
  },
  {
    id: "settings_animations",
    title: "Start / Stop Animations",
    keywords: [
      "animation",
      "animations",
      "stop animation",
      "stop animations",
      "start animations",
      "disable animations",
      "motion",
      "transitions",
    ],
    answer:
      "Open Settings in the top header and toggle Animations between Start and Stop. Choosing Stop immediately disables CSS transitions, keyframes, page reveals, drawer slides, AutoAnimate transitions, and active Web Animations across the app, and saves your preference.",
  },
  {
    id: "settings_collapsible",
    title: "Collapsible / Non-collapsible Mode",
    keywords: [
      "collapsible",
      "non-collapsible",
      "non collapsible",
      "collapsibility",
      "expand all",
      "collapse all",
      "arrows",
      "chevron",
    ],
    answer:
      "Open Settings -> Collapsibility -> Non-collapsible to disable collapsing across all collapsible page sections, navigation drawer trees, FAQ items, and the Requirements popup tree. Everything stays expanded, and collapse arrows plus Expand All / Collapse All buttons are hidden until you switch back to Collapsible.",
  },
  {
    id: "overview",
    title: "Daily Expenses Overview",
    keywords: [
      "overview",
      "about app",
      "what does this app do",
      "all features",
      "main features",
      "purpose",
      "wbffmh",
      "west bengal forum",
    ],
    answer:
      "Daily Expenses (West Bengal Forum for Mental Health) is a web and Android app for tracking daily expenses, marketing lists, inventory & stock coverage, diet charts, 1,862 recipes, survivor monthly reports, audit packs, reminders/notifications, and automated backups.\n• Web: https://daily-expenses-wbffmh.vercel.app\n• API Docs: https://daily-expenses-8pbr.vercel.app/api/docs",
  },
  {
    id: "auth_rbac",
    title: "Login, Multi-Account & Roles (RBAC)",
    keywords: [
      "login",
      "sign in",
      "multi account",
      "switch account",
      "role",
      "roles",
      "admin",
      "manager",
      "staff",
      "permission",
      "permissions",
      "rbac",
      "access control",
      "unauthorized",
      "can't access",
    ],
    answer:
      "Authentication supports multi-account switching and role-based access control (RBAC):\n• Roles: Admin, Manager, and Staff — each page and button respects the user's assigned permissions.\n• Switch or manage accounts and check app updates from the top-right account menu.\n• Admin-only tools include Backup & Restore (with a 4-digit Admin Reset PIN), Reminders management, and User Management.",
  },
  {
    id: "add_expenses",
    title: "Add Expenses & Proof Management",
    keywords: [
      "add expense",
      "add expenses",
      "record expense",
      "filter",
      "date of expense",
      "auto gps",
      "linked marketing",
      "survivor allocation",
      "check anomalies",
      "dedup proofs",
      "unlinked proofs",
      "proof",
      "receipt",
      "allocate",
    ],
    answer:
      'Add Expenses lets you record daily purchases and allocate costs across survivors:\n• The top filter card is always visible with **Date of expense**, **Location** (auto-selected via GPS, no "All locations" option), **Category**, and **Reset**.\n• The full entry form (Item through Submit) appears when a Marketing List item is linked or when editing an entry.\n• The sticky top banner shows the active Date, Location, and Category while scrolling.\n• Action buttons on the right handle **Check Anomalies**, **Dedup Proofs**, and **Unlinked Proofs**.',
  },
  {
    id: "marketing_list",
    title: "Marketing List",
    keywords: [
      "marketing list",
      "shopping list",
      "buy",
      "purchase",
      "mark purchased",
      "old date",
      "day before yesterday",
      "hide fields",
      "plan purchase",
    ],
    answer:
      "Marketing List tracks daily items to purchase before recording them as expenses:\n• You can add known or new items with quantity, unit, and original price, then mark them purchased to link directly to Add Expenses.\n• For dates **day before yesterday or older**, entry fields (Known item, Item name, Quantity, Unit, Original price, and Add button) are automatically hidden unless you're editing an existing item.\n• Swipe left/right on empty space to change dates, or double-tap empty space to jump to Today.",
  },
  {
    id: "locations_gps",
    title: "Locations & GPS Auto-Selection",
    keywords: [
      "location",
      "gps",
      "auto gps",
      "nearest",
      "haversine",
      "distance",
      "branch",
      "centre",
      "center",
      "default location",
    ],
    answer:
      'Locations are auto-selected using GPS proximity and historical selection frequency:\n• On pages like Add Expenses, **Auto GPS** automatically selects your nearest location (no blank "All locations" option).\n• You can still manually switch locations from the dropdown; **Reset** restores today\'s date and the GPS-nearest location.',
  },
  {
    id: "inventory_stock",
    title: "Inventory, Stock Out & Stock Coverage",
    keywords: [
      "inventory",
      "stock",
      "stock out",
      "stock in",
      "manual stock in",
      "low stock",
      "out of stock",
      "pinned",
      "reorder level",
      "stock coverage",
      "on hand",
    ],
    answer:
      "Inventory manages current stock quantities, reorder alerts, and consumption:\n• **Manual Stock In entry controls are intentionally removed** — you can record **Stock Out** manually and inspect past Stock In entries in the **Stock In history** tab.\n• Pinned items with low or zero stock trigger **Low Stock Alerts** with `Out` / `Low` status pills.\n• **Stock Coverage** shows how long current stock will last against planned consumption.",
  },
  {
    id: "diet_chart",
    title: "Diet Chart",
    keywords: [
      "diet chart",
      "meal plan",
      "daily meals",
      "breakfast",
      "lunch",
      "dinner",
      "no recipes",
      "reset diet",
      "copy diet",
    ],
    answer:
      "Diet Chart plans daily meals and assigns recipes by location and date:\n• Add or update meals for each day, copy schedules, and export to HTML/Excel.\n• Missing Stock Out entries for today's meals trigger the **Stock Out** reminder, and upcoming dates without planned meals appear in the **No Recipes** reminder (next 7 days).\n• Swipe left/right to move dates/weeks, or double-tap empty space to return to Today.",
  },
  {
    id: "recipe_master_list",
    title: "Recipe Master & Recipe List",
    keywords: [
      "recipe master",
      "recipe list",
      "1862",
      "recipes",
      "ingredients",
      "preparation",
      "notes",
      "download excel",
      "recipe excel",
      "diet chart excel",
    ],
    answer:
      "The app includes a library of **1,862 recipes**:\n• **Recipe Master** lets you browse and inspect every recipe with Ingredients, Preparation, and Notes modals (plus subtitles for quick scanning).\n• **Recipe List** (`/diet-chart-excel`) exports planned recipes for presets like *This Week*, *Next Week*, *This Month*, or *Last 30 Days* as Excel or HTML.",
  },
  {
    id: "diet_vs_stock",
    title: "Diet & Stock (Marketing vs. Recipe)",
    keywords: [
      "diet and stock",
      "diet & stock",
      "marketing vs recipe",
      "planned vs actual",
      "comparison",
      "html export",
      "interactive html",
      "download html",
    ],
    answer:
      "Diet & Stock (Marketing vs. Recipe) compares planned recipe requirements against actual marketing purchases and stock:\n• Includes a **Download HTML** button that generates a self-contained, interactive offline HTML report with built-in search and filters.\n• Supports date/week swipe navigation and Today double-tap.",
  },
  {
    id: "reports_analytics",
    title: "Dashboard, Reports & Survivor Monthly Report",
    keywords: [
      "dashboard",
      "reports",
      "analytics",
      "survivor monthly report",
      "periodical diet cost",
      "drilldown",
      "cost trend",
      "reset button",
      "export",
    ],
    answer:
      "Analytics pages give financial and dietary breakdowns:\n• **Dashboard & Reports:** Spend summaries, category/location filters, and charts.\n• **Survivor Monthly Report:** Per-survivor monthly cost allocations.\n• **Periodical Diet Cost & Drilldown:** Tracks diet costs across date ranges with item/day drilldowns.\n• Right-side header buttons (like Reset and exports) stay single-line and vertically stacked on mobile.",
  },
  {
    id: "audit_pack",
    title: "Audit Pack",
    keywords: ["audit pack", "audit", "download html", "compliance", "verification", "proof audit"],
    answer:
      "Audit Pack bundles expenses, proof references, and anomaly checks into an auditable package.\n• Click **Download HTML** (renamed from *Download Audit Pack HTML*) to export a self-contained, offline-readable HTML audit pack.",
  },
  {
    id: "ingredient_mappings",
    title: "Ingredient Mappings & Similar Items",
    keywords: [
      "ingredient mapping",
      "ingredient mappings",
      "recipe categories",
      "categories for recipes",
      "similar items",
      "dedup items",
      "alias",
    ],
    answer:
      "**Ingredient Mappings** connects marketing/inventory item names to recipe ingredients and manages **Recipe Categories** (renamed from *Categories for Recipes*).\n• **Similar Items** helps spot and merge near-duplicate item names so reports and stock tracking stay accurate.",
  },
  {
    id: "reminders_notifications",
    title: "Reminders Popup & Push Notifications",
    keywords: [
      "reminder",
      "reminders",
      "push notification",
      "pushed notification",
      "notification",
      "notifications",
      "alert",
      "alerts",
      "enable alerts",
      "mark read",
      "reminder times",
      "stock out reminder",
      "marketing pending",
      "low stock alert",
    ],
    answer:
      "The Reminder system checks every 60 seconds and shows both an in-app popup and a short pushed notification:\n• Covers 4 sections: **Stock Out** (missing today's meals), **Marketing** (pending purchases), **Low Stock** (pinned items with `Out`/`Low` badges), and **No Recipes** (next 7 days).\n• **Short notifications:** Dispatched automatically via native Android notifications (Capacitor `ReminderNotifierPlugin`) and Web Browser Notifications (click **Enable alerts** in the reminder popup footer on Web/Android 13+ if prompted).\n• Notifications are deduplicated per reminder state/day so you won't get spammed.\n• Configure reminder times under **Metadata → Reminder Times**.",
  },
  {
    id: "scheduled_jobs_email",
    title: "Scheduled Jobs, Job Status & Email Reports",
    keywords: [
      "scheduled job",
      "scheduled jobs",
      "job status",
      "email report",
      "automated email",
      "html email",
      "cron",
    ],
    answer:
      "Automated email reports and background tasks are monitored on the **Job Status** page:\n• Reports are sent as clean, interactive **HTML emails** (replacing legacy PDF attachments).\n• Job Status shows run history, successes, failures, and right-aligned action buttons.",
  },
  {
    id: "backup_restore",
    title: "Backup & Restore (Admin PIN)",
    keywords: [
      "backup",
      "restore",
      "clean database",
      "wipe database",
      "database backup",
      "4 digit pin",
      "reset pin",
      "admin pin",
    ],
    answer:
      "Backup & Restore lets Admins export database backups, restore previous snapshots, or clean data.\n• Destructive operations (clean/restore) are protected by a **4-digit Admin Reset PIN**.\n• For safety, Raja never deletes, cleans, or restores data directly — use the buttons on the Backup & Restore page.",
  },
  {
    id: "android_updater",
    title: "Android Auto-Updater (GitHub Releases)",
    keywords: [
      "android update",
      "app update",
      "auto update",
      "auto updater",
      "apk",
      "github release",
      "install now",
      "check for app update",
      "background download",
      "pre download",
      "cleanup apk",
    ],
    answer:
      "The Android app (`org.wbfmh.dailyexpenses`) includes a built-in GitHub Release auto-updater (`hdasgupta/daily-expenses`):\n• On startup, it silently checks GitHub Releases (`vYYYY.MM.DD.HH.mm` IST), **silently pre-downloads** any newer APK in the background, and shows a one-tap **Install Now** prompt when ready.\n• On the next launch after updating, stale APKs and `.part` files are automatically cleaned up.\n• You can also trigger it manually from the account menu: **Check for app update**.\n• Note: Standard non-rooted Android blocks completely unattended silent installs, so one tap on **Install Now** opens the system installer.",
  },
  {
    id: "web_auto_refresh",
    title: "Web Auto-Refresh & Startup Splash",
    keywords: [
      "web refresh",
      "auto refresh",
      "new build",
      "startup splash",
      "splash screen",
      "loading screen",
      "version.json",
      "cache clear",
      "bfcache",
      "hard refresh",
    ],
    answer:
      'The web app checks for new builds automatically:\n• Vite injects the real build version and unique `data-build-id` into `index.html` and emits `version.json`.\n• On startup (`DOMContentLoaded`), when returning to a backgrounded tab (`visibilitychange`), or on bfcache restore (`pageshow`), it checks `/version.json` with `cache: "no-store"` (falling back to HTML script hash checks).\n• If a newer build is live, it clears caches, unregisters any service workers, and reloads seamlessly with a loop guard.\n• A full-screen logo splash screen with Light/Dark theme support displays during initial startup.',
  },
  {
    id: "ui_layout_theme",
    title: "Theme, Mobile Layout & Page Headers",
    keywords: [
      "theme",
      "dark mode",
      "light mode",
      "header",
      "page heading",
      "wrapped button",
      "two column",
      "responsive",
      "mobile layout",
      "sticky banner",
    ],
    answer:
      "The UI supports **Light** and **Dark** themes and a mobile-first responsive layout:\n• All 34 authenticated pages use a standardized, non-collapsible two-column `.page-heading`: title/subtitle on the left, action buttons stacked vertically on the right.\n• Header buttons never wrap their icon and text onto two lines.\n• The sticky top filter banner on pages like Add Expenses lets you see active filters while scrolling.",
  },
  {
    id: "gestures",
    title: "Touch & Desktop Gestures",
    keywords: [
      "gesture",
      "gestures",
      "pagination gesture",
      "date change gesture",
      "magnification gesture",
      "swipe",
      "double tap",
      "double click",
      "pinch",
      "zoom",
      "magnifier",
      "lens",
    ],
    answer:
      "Available gestures in Daily Expenses:\n• **Pagination:** Tap and hold still for 1 second on a list/table, then swipe left (next page) or right (previous page).\n• **Date change:** Swipe right/left on empty space for previous/next date or week (capped at Today on Add Expenses); double-tap (mobile) or double-click (desktop) empty space to jump back to Today.\n• **Page magnification (2.2× lens):** Double-tap and hold with one finger for 1 second anywhere on screen; drag to pan, lift to close.\n• **Proof / PDF zoom:** Two-finger pinch to zoom in/out on receipts and PDFs, or use the Zoom In / Zoom Out toolbar buttons.",
  },
  {
    id: "html_exports",
    title: "Offline HTML & Excel Exports",
    keywords: [
      "html export",
      "interactive html",
      "download html",
      "download excel",
      "export",
      "offline report",
      "email html",
    ],
    answer:
      "Daily Expenses favors fast, self-contained interactive **HTML** and **Excel** exports:\n• Available across Diet Chart, Diet & Stock, Recipe Master, Recipe List, Periodical Diet Cost, Planned vs. Actual, Audit Pack, and automated Email Reports.\n• HTML exports work offline in any browser with built-in search, filters, and clickable links.",
  },
  {
    id: "timezone",
    title: "Timezone & Date Rules (IST)",
    keywords: [
      "timezone",
      "time zone",
      "ist",
      "kolkata",
      "asia/kolkata",
      "date format",
      "today",
      "version format",
    ],
    answer:
      "All dates, reminder schedules, version numbers (`YYYY.MM.DD.HH.mm`), and daily cutoffs follow **Asia/Kolkata (IST)**.",
  },
  {
    id: "swagger_api",
    title: "API Documentation & Live Endpoints",
    keywords: [
      "swagger",
      "openapi",
      "api docs",
      "api documentation",
      "backend url",
      "frontend url",
      "endpoint",
      "rest api",
    ],
    answer:
      "Live endpoints and API documentation:\n• **Frontend:** https://daily-expenses-wbffmh.vercel.app\n• **Backend:** https://daily-expenses-8pbr.vercel.app\n• **Swagger UI:** https://daily-expenses-8pbr.vercel.app/api/docs\n• **OpenAPI JSON:** /api/openapi.json",
  },
  {
    id: "raja_help",
    title: "What Raja Can Do",
    keywords: [
      "raja",
      "what can raja do",
      "how to use raja",
      "open filter",
      "submit form",
      "text only",
      "chatbot",
      "commands",
    ],
    answer:
      'I\'m **Raja**, your text-only Daily Expenses assistant. I can:\n• **Answer questions** about any app feature, workflow, role rule, or gesture.\n• **Navigate pages** (e.g., "Open Diet Chart", "Recipe List", "List pages").\n• **Fill filters step by step** ("Open filter"), summarize your selections, and offer the page\'s original **Submit** button.\n• **Scroll & paginate** ("Scroll to Preview", "Next page", "Page 2").\n• **Trigger safe actions** ("This month", "Download Excel", "Search rice"). Destructive actions always require confirmation.',
  },
];

let parsedRequirementsCache = null;

function getRequirementsSections() {
  if (parsedRequirementsCache) return parsedRequirementsCache;
  parsedRequirementsCache = [];
  let md = "";
  try {
    // Compiled into the frontend bundle by Vite define (__REQUIREMENTS_MD__)
    // eslint-disable-next-line no-undef
    if (typeof __REQUIREMENTS_MD__ === "string") {
      // eslint-disable-next-line no-undef
      md = __REQUIREMENTS_MD__;
    }
  } catch {
    md = "";
  }
  if (!md) return parsedRequirementsCache;

  const lines = md.split(/\r?\n/);
  let currentTitle = "";
  let currentBody = [];

  const flush = () => {
    const body = currentBody
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("---"))
      .join("\n");
    if (currentTitle && body.length > 20) {
      const compact = body.length > 520 ? `${body.slice(0, 517).trimEnd()}...` : body;
      parsedRequirementsCache.push({
        id: `req-${parsedRequirementsCache.length}`,
        title: currentTitle,
        keywords: [],
        answer: `**${currentTitle}**\n${compact}`,
        isFromRequirements: true,
      });
    }
  };

  for (const line of lines) {
    const h = line.match(/^#{2,3}\s+(.+)$/);
    if (h) {
      flush();
      currentTitle = h[1].trim();
      currentBody = [];
    } else if (currentTitle) {
      currentBody.push(line);
    }
  }
  flush();
  return parsedRequirementsCache;
}

function buildSearchIndex(entries) {
  const docTokens = entries.map((e) => {
    const text = `${e.title} ${(e.keywords || []).join(" ")} ${e.answer}`;
    return extractMeaningfulTerms(text);
  });
  const df = new Map();
  for (const s of docTokens) {
    for (const t of s) {
      df.set(t, (df.get(t) || 0) + 1);
    }
  }
  const total = Math.max(1, entries.length);
  const idf = new Map();
  for (const [t, count] of df.entries()) {
    idf.set(t, Math.log((total + 1) / (count + 0.5)) + 1);
  }
  return { docTokens, idf };
}

function isLikelyActionCommand(q) {
  return /^(open|go to|navigate to|take me to|show me page|scroll|jump to|next page|prev page|previous page|first page|last page|page \d+|set |fill |change |search |click |press |tap |download |export |switch to|tab |clear filter|reset filter|open filter|this week|next week|this month|last 30 days|refresh preview)/.test(
    q,
  );
}

export function isLikelyFeatureQuestion(q) {
  if (!q) return false;
  if (q.includes("?")) return true;
  if (
    /^(what|whats|what's|how|why|where|when|who|which|can i|can we|can you|could i|does|do i|do we|is there|is it|are there|will|explain|tell me|describe|difference|compare|list all)\b/.test(
      q,
    )
  ) {
    return true;
  }
  if (
    /\b(how to|how does|how do|what is|what are|why is|why can't|why cannot|where is|where can|can i|does the app|is there a|tell me about|explain)\b/.test(
      q,
    )
  ) {
    return true;
  }
  return false;
}

export function answerFeatureQuestion(rawInput, { allowFallback = false } = {}) {
  const input = String(rawInput || "").trim();
  const q = input.toLowerCase().replace(/\s+/g, " ");
  if (!q) return null;

  const isQuestion = isLikelyFeatureQuestion(q);
  const isAction = isLikelyActionCommand(q);

  // Never hijack obvious action commands unless called in fallback mode
  if (!allowFallback && (isAction || !isQuestion)) {
    return null;
  }

  // Broad overview shortcut
  if (
    /\b(all features|what features|what does (this|the) app do|tell me about (this|the) app|app overview|main features|list features)\b/.test(
      q,
    )
  ) {
    return FEATURE_KNOWLEDGE[0].answer;
  }

  const queryTerms = extractMeaningfulTerms(q);
  if (queryTerms.size === 0) return null;

  const qNorm = q.replace(/[-/]/g, " ");
  const allEntries = [...FEATURE_KNOWLEDGE, ...getRequirementsSections()];
  const { docTokens, idf } = buildSearchIndex(allEntries);

  let bestEntry = null;
  let bestScore = 0;

  for (let i = 0; i < allEntries.length; i++) {
    const entry = allEntries[i];
    const terms = docTokens[i];
    let score = 0;

    // 1. Exact keyword / phrase match boost
    for (const kw of entry.keywords || []) {
      if (qNorm.includes(kw)) {
        score += kw.includes(" ") ? 7.5 : 4.2;
      }
    }

    // 2. Title match boost
    const titleNorm = entry.title.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
    if (qNorm.includes(titleNorm) && titleNorm.length > 4) {
      score += 8;
    }

    // 3. IDF-weighted term overlap
    let matchedTerms = 0;
    for (const qt of queryTerms) {
      if (terms.has(qt)) {
        score += idf.get(qt) || 1;
        matchedTerms += 1;
      }
    }

    // Slight preference for curated concise answers over raw REQUIREMENTS.md chunks
    if (!entry.isFromRequirements && score > 0) {
      score += 1.25;
    }

    // Require meaningful overlap
    if (matchedTerms === 0 && score < 4) continue;

    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  const threshold = allowFallback ? 3.2 : 2.6;
  if (bestEntry && bestScore >= threshold) {
    return bestEntry.answer;
  }

  return null;
}
