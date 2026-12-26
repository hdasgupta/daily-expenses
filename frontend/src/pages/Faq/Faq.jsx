/**
 * @file frontend/src/pages/Faq/Faq.jsx
 * @description Searchable static Question & Answer FAQ page for Daily Expenses.
 */

import React, { useEffect, useMemo, useState } from "react";
import { isCollapsibilityEnabled } from "../../hooks/useCollapsiblePreference";
import { getNavigationItems } from "../../components/Layout/Layout";
import {
  PAGE_ACCESS_CHANGED_EVENT,
  getCachedPageAccessRules,
  getCachedUserPageAccessRules,
} from "../../lib/pageAccess";
import { ChevronDown, ChevronUp, ChevronsDownUp, Search, X } from "lucide-react";

const CATEGORY_ORDER = [
  "All",
  "Getting Started",
  "Expenses & Proofs",
  "Marketing & Inventory",
  "Diet & Recipes",
  "Reports & Audit",
  "Reminders & Updates",
  "Gestures & UI",
  "Raja Assistant",
  "Admin & System",
];

const FAQ_ITEMS = [
  // Getting Started
  {
    id: "gs-1",
    category: "Getting Started",
    question: "What is Daily Expenses used for?",
    answer:
      "Daily Expenses (West Bengal Forum for Mental Health) helps track daily expenses, allocate costs across survivors, manage marketing lists and inventory, plan diet charts and recipes, generate interactive HTML/Excel reports, send reminders, and manage backups across web and Android.",
  },
  {
    id: "gs-2",
    category: "Getting Started",
    question: "Which timezone do all dates, reminders, and versions follow?",
    answer:
      "All dates, reminder schedules, daily cutoffs, and app version numbers (`YYYY.MM.DD.HH.mm`) follow **Asia/Kolkata (IST)**.",
  },
  {
    id: "gs-3",
    category: "Getting Started",
    question: "How do I switch accounts or see which role I have?",
    answer:
      "Open the account menu in the top-right header to switch between saved accounts, check your role (**Admin**, **Manager**, or **Staff**), or manually check for Android app updates.",
  },

  // Expenses & Proofs
  {
    id: "exp-1",
    category: "Expenses & Proofs",
    question: "Why is the full Add Expenses form hidden when I open the page?",
    answer:
      "The top filter card (**Date of expense**, **Location**, **Category**, and **Reset**) is always visible so you can filter existing entries immediately. The full entry form (**Item** through **Submit**) appears once a Marketing List item is linked or when you edit an existing expense.",
  },
  {
    id: "exp-2",
    category: "Expenses & Proofs",
    question: "How is the Location dropdown selected automatically?",
    answer:
      "The app uses your device's GPS proximity and past selection history via **Auto GPS** to pick the nearest location automatically. There is no blank \"All locations\" option on Add Expenses, and clicking **Reset** restores today's date and the GPS-nearest location.",
  },
  {
    id: "exp-3",
    category: "Expenses & Proofs",
    question: "How do I see the marketing list items linked to an expense?",
    answer:
      "Tap the **Shopping Cart** icon button beside any expense row (also available in **Reports**, **Dashboard Drilldown**, and their interactive HTML exports). A popup shows the expense summary and every linked marketing item with planned/purchased quantity, status, and estimated cost.",
  },
  {
    id: "exp-4",
    category: "Expenses & Proofs",
    question: "Why doesn't the popup show an 'Actual' price for each marketing list item?",
    answer:
      "When **more than one** marketing list item is purchased under a single combined expense, per-item **Actual** price is hidden so the combined bill total isn't misleadingly repeated on each item. The combined total stays visible in the popup header.",
  },
  {
    id: "exp-5",
    category: "Expenses & Proofs",
    question: "Where did the expense comment go on Add Expenses, Reports, and Drilldown?",
    answer:
      "To keep rows compact, comments are shown inside a closeable popup. Tap the **Comment** icon button beside an entry to read the full note.",
  },
  {
    id: "exp-6",
    category: "Expenses & Proofs",
    question: "Why are the icon buttons beside each expense shown in three rows?",
    answer:
      "Stacking the row action buttons into three compact rows frees up horizontal space on mobile screens so the expense title, amount, and shares stay easy to read.",
  },
  {
    id: "exp-7",
    category: "Expenses & Proofs",
    question: "What do Check Anomalies, Dedup Proofs, and Unlinked Proofs do?",
    answer:
      "• **Check Anomalies** flags unusual or inconsistent expense entries for review.\n• **Dedup Proofs** detects duplicate uploaded proof PDFs.\n• **Unlinked Proofs** finds uploaded proof files not attached to any expense and lets Admins review or clean them up.",
  },
  {
    id: "exp-8",
    category: "Expenses & Proofs",
    question: "Can I edit or delete expenses that are older than one week?",
    answer:
      "No. Entries that are **1 week old or older** are locked from editing, deleting, or proof uploads to protect historical records.",
  },

  // Marketing & Inventory
  {
    id: "mkt-1",
    category: "Marketing & Inventory",
    question: "Why are Marketing List entry fields hidden for older dates?",
    answer:
      "For dates **day before yesterday or older**, the new-entry fields (**Known item**, **Item name**, **Quantity**, **Unit**, **Original price**, and **Add to marketing list**) are hidden automatically unless you are editing an existing item.",
  },
  {
    id: "mkt-2",
    category: "Marketing & Inventory",
    question: "How do I turn a Marketing List item into an expense?",
    answer:
      "Mark the item (or multiple items) as **purchased** on the Marketing List page to link them directly into the Add Expenses entry form.",
  },
  {
    id: "inv-1",
    category: "Marketing & Inventory",
    question: "Why can't I add Stock In manually in Inventory?",
    answer:
      "Manual Stock In entry controls were intentionally removed to keep inventory aligned with purchases. You can record **Stock Out** manually and view past Stock In records in the **Stock In history** tab.",
  },
  {
    id: "inv-2",
    category: "Marketing & Inventory",
    question: "What does the Stock Coverage page show?",
    answer:
      "Stock Coverage estimates how long your current on-hand inventory will last compared against planned meal and recipe consumption.",
  },
  {
    id: "inv-3",
    category: "Marketing & Inventory",
    question: "What are Low Stock Alerts and pinned items?",
    answer:
      "Pinned inventory items whose quantity drops to or below their reorder level trigger a **Low Stock** reminder showing **Out** (zero stock) or **Low** status badges.",
  },

  // Diet & Recipes
  {
    id: "diet-1",
    category: "Diet & Recipes",
    question: "How many recipes are included in Recipe Master?",
    answer:
      "Recipe Master includes **1,862 recipes**. Tap any recipe to inspect its **Ingredients**, **Preparation**, and **Notes** in clean popups.",
  },
  {
    id: "diet-2",
    category: "Diet & Recipes",
    question: "What is the difference between Recipe Master, Recipe List, and Diet Chart?",
    answer:
      "• **Diet Chart** plans daily meals by location and date.\n• **Recipe Master** is the searchable catalog of all 1,862 recipes.\n• **Recipe List** (`/diet-chart-excel`) exports planned recipes for periods like *This Week*, *Next Week*, *This Month*, or *Last 30 Days* as Excel or HTML.",
  },
  {
    id: "diet-3",
    category: "Diet & Recipes",
    question: "How do I export Diet & Stock (Marketing vs. Recipe) for offline viewing?",
    answer:
      "Click **Download HTML** on the Diet & Stock page to generate a self-contained, interactive offline HTML report with built-in search and filters.",
  },
  {
    id: "diet-4",
    category: "Diet & Recipes",
    question: "What are Ingredient Mappings, Recipe Categories, and Similar Items?",
    answer:
      "• **Ingredient Mappings** links marketing/inventory item names to recipe ingredients.\n• **Recipe Categories** (formerly *Categories for Recipes*) organizes recipes into categories.\n• **Similar Items** identifies near-duplicate item names so reporting stays accurate.",
  },

  // Reports & Audit
  {
    id: "rep-1",
    category: "Reports & Audit",
    question: "How do I view survivor share amounts and percentages in Reports or Drilldown?",
    answer:
      "Tap the **Users** icon button (with the survivor count badge) in the **Share** column. A closeable popup displays a **Survivor | Amount | %** table, plus a **Total** row when multiple shares exist. This works in **Reports**, **Dashboard Drilldown**, and both interactive HTML exports.",
  },
  {
    id: "rep-2",
    category: "Reports & Audit",
    question: "How do interactive HTML report downloads work?",
    answer:
      "Downloaded HTML reports (for **Reports**, **Dashboard Details**, **Diet & Stock**, and **Audit Pack**) are single self-contained files that work offline in any browser with live search, column sorting, filters, charts, Light/Dark mode, and clickable popups for **Shares**, **Comments**, and **Marketing Items**.",
  },
  {
    id: "rep-3",
    category: "Reports & Audit",
    question: "Where do I download the Audit Pack?",
    answer:
      "Open **Audit Pack** and click **Download HTML** (renamed from *Download Audit Pack HTML*) to export expenses, proof references, and anomaly checks.",
  },
  {
    id: "rep-4",
    category: "Reports & Audit",
    question: "What does Periodical Diet Cost show?",
    answer:
      "Periodical Diet Cost tracks total and daily diet spending over a selected date range, with drilldowns into specific days, meals, and ingredients.",
  },

  // Reminders & Updates
  {
    id: "rem-1",
    category: "Reminders & Updates",
    question: "What does the Reminder popup check for?",
    answer:
      "It checks every 60 seconds for 4 sections: **Stock Out** (missing today's meals), **Marketing** (pending purchases), **Low Stock** (pinned items marked `Out` or `Low`), and **No Recipes** (unplanned dates in the next 7 days).",
  },
  {
    id: "rem-2",
    category: "Reminders & Updates",
    question: "How do I get Reminder pushed notifications on Android or Web?",
    answer:
      "On Android, reminders push automatically through the native notification channel once notification permission is granted. On Web (or Android 13+ before granting), tap **Enable alerts** in the Reminder popup footer. Notifications are deduplicated so the same reminder won't spam you.",
  },
  {
    id: "rem-3",
    category: "Reminders & Updates",
    question: "Where can I change reminder trigger times?",
    answer:
      "Go to **Metadata → Reminder Times** to edit the scheduled time for each reminder type.",
  },
  {
    id: "upd-1",
    category: "Reminders & Updates",
    question: "How does Android app auto-updating work?",
    answer:
      "On startup, the Android app checks GitHub Releases (`hdasgupta/daily-expenses`), **silently pre-downloads** any newer APK in the background, and displays a one-tap **Install Now** prompt when ready. Stale APKs and `.part` files are automatically cleaned up after updating.",
  },
  {
    id: "upd-2",
    category: "Reminders & Updates",
    question: "Can I see what changed in an Android update before installing?",
    answer:
      "Yes. The update dialog fetches all GitHub commit comments between your installed version and the new release and lists them under **What's changed** (falling back to release notes if compare data isn't available).",
  },
  {
    id: "upd-3",
    category: "Reminders & Updates",
    question:
      "Why does the Android updater ask me to tap 'Install Now' instead of installing silently?",
    answer:
      "Standard non-rooted Android devices block completely unattended silent APK installs for security. Pre-downloading in the background makes updating a single tap once the file is ready.",
  },
  {
    id: "upd-4",
    category: "Reminders & Updates",
    question: "How does the web app refresh when a new build is deployed?",
    answer:
      'On startup, when returning to a backgrounded tab, or on bfcache restore, the web app checks `/version.json` with `cache: "no-store"`. If a newer build ID is live, it clears caches and reloads seamlessly with a loop guard.',
  },

  // Gestures & UI
  {
    id: "ges-1",
    category: "Gestures & UI",
    question: "What is the pagination gesture?",
    answer:
      "Tap and hold still for **1 second** on a list or table (so normal scrolling isn't interrupted). Once armed, swipe **left** for the next page or **right** for the previous page.",
  },
  {
    id: "ges-2",
    category: "Gestures & UI",
    question: "What is the date change gesture?",
    answer:
      "On **Add Expenses**, **Marketing List**, **Diet Chart**, and **Diet & Stock**, swipe **right** on empty space for the previous date/week, swipe **left** for the next date/week (capped at Today on Add Expenses), or **double-tap** (mobile) / **double-click** (desktop) empty space to jump back to Today.",
  },
  {
    id: "ges-3",
    category: "Gestures & UI",
    question: "What is the page magnification gesture?",
    answer:
      "Double-tap and hold with one finger for **1 second** anywhere on screen to open a **2.2× circular magnifying lens**. Drag your finger to pan across small text, and lift to close.",
  },
  {
    id: "ges-4",
    category: "Gestures & UI",
    question: "How do I zoom in on receipt proofs or PDFs?",
    answer:
      "Inside the Proof Viewer, use a **two-finger pinch** to zoom in or out, or tap the **Zoom In / Zoom Out** toolbar buttons.",
  },
  {
    id: "ui-1",
    category: "Gestures & UI",
    question: "Why are page header buttons stacked vertically on the right?",
    answer:
      "All authenticated pages use a standardized, non-collapsible two-column header: title and subtitle on the left, action buttons stacked vertically on the right with no text/icon wrapping, keeping mobile screens tidy and unclipped.",
  },
  {
    id: "ui-2",
    category: "Gestures & UI",
    question: "Where is the theme toggle and how do Everyday and Holiday themes work?",
    answer:
      "Tap the **Settings** button in the top header (it replaced the old Sun/Moon toggle). Pick one **Everyday Theme** — **Light** (*Sky Blue*, *Sage Mint*, *Warm Sand*) or **Dark** (*Deep Ocean*, *Midnight Slate*, *Charcoal Forest*) — and one **Holiday & Sunday Theme** (*Crimson Festive*, *Royal Marigold*, or *Holiday Night*). Both groups wrap horizontally side-by-side and use high-contrast text colors. Your holiday theme takes effect **only on Sundays and configured holidays** (`Asia/Kolkata`, including date-filter overrides); regular days stay on your Everyday Theme.",
  },
  {
    id: "ui-3",
    category: "Gestures & UI",
    question: "How do I stop or start animations across the app?",
    answer:
      "Open **Settings** in the top header and choose **Start** or **Stop** under **Animations**. Choosing **Stop** immediately halts CSS transitions, keyframes, page reveals, drawer slides, AutoAnimate transitions, and active Web Animations throughout the app; your choice is saved in browser storage.",
  },
  {
    id: "ui-4",
    category: "Gestures & UI",
    question: "What does the Non-collapsible option in Settings do?",
    answer:
      "Open **Settings** -> **Collapsibility** -> **Non-collapsible** to turn off collapsing everywhere: all collapsible page sections, navigation drawer tree groups/subgroups, and the Requirements popup tree stay expanded, and all collapse arrows/chevrons plus **Expand All / Collapse All** buttons are hidden. Switch back to **Collapsible** anytime to restore them.",
  },

  // Raja Assistant
  {
    id: "raja-1",
    category: "Raja Assistant",
    question: "What can I ask Raja to do?",
    answer:
      "Raja is a read-only **app assistant** that answers questions about how Daily Expenses features, settings, themes, reports, and gestures work. Raja does **not** perform any application events — it will not open pages, fill forms or filters, scroll, paginate, download files, or change data.",
  },
  {
    id: "raja-2",
    category: "Raja Assistant",
    question: "How long is my chat history with Raja saved?",
    answer:
      "Raja saves up to **200 messages** per account for **48 hours** in browser/app storage. Older messages are automatically pruned, and you can clear the chat anytime using the **Trash** icon in Raja's header.",
  },

  // Admin & System
  {
    id: "adm-1",
    category: "Admin & System",
    question: "How do Backup, Restore, and Clean Database stay protected?",
    answer:
      "Only **Admins** can access **Backup & Restore**, and destructive operations (like restore or clean database) require entering your **4-digit Admin Reset PIN**. Raja never runs destructive database actions directly.",
  },
  {
    id: "adm-2",
    category: "Admin & System",
    question: "Where can I monitor automated email reports and scheduled jobs?",
    answer:
      "Open the **Job Status** page to inspect scheduled run history, successes, and failures. Automated email reports are delivered as interactive **HTML emails** instead of legacy PDF attachments.",
  },
  {
    id: "adm-3",
    category: "Admin & System",
    question: "Where is the API documentation (Swagger UI)?",
    answer:
      "Swagger UI is hosted at https://daily-expenses-8pbr.vercel.app/api/docs (OpenAPI JSON at `/api/openapi.json`).",
  },
];

function renderInlineFormatted(text, keyPrefix) {
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|https?:\/\/[^\s)]+)/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("*") && token.endsWith("*")) {
      parts.push(<em key={`${keyPrefix}-i-${idx++}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          style={{
            padding: "1px 5px",
            borderRadius: "5px",
            fontSize: "0.86em",
            background: "rgba(23, 105, 170, 0.12)",
          }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("http")) {
      parts.push(
        <a
          key={`${keyPrefix}-a-${idx++}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            color: "var(--primary, #1769aa)",
            textDecoration: "underline",
            wordBreak: "break-all",
          }}
        >
          {token}
        </a>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderAnswer(answer, id) {
  const lines = String(answer || "")
    .split("\n")
    .filter((l) => l.trim().length > 0);
  const bullets = [];
  const paragraphs = [];

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("•")) {
      bullets.push(trimmed.slice(1).trim());
    } else {
      paragraphs.push(
        <p key={`${id}-p-${i}`} style={{ margin: "0 0 8px", lineHeight: 1.55 }}>
          {renderInlineFormatted(trimmed, `${id}-p-${i}`)}
        </p>,
      );
    }
  });

  return (
    <div style={{ fontSize: "0.92rem", color: "var(--text, inherit)" }}>
      {paragraphs}
      {bullets.length > 0 ? (
        <ul
          style={{
            margin: "4px 0 0",
            paddingLeft: "18px",
            display: "grid",
            gap: "6px",
            lineHeight: 1.5,
          }}
        >
          {bullets.map((b, i) => (
            <li key={`${id}-li-${i}`}>{renderInlineFormatted(b, `${id}-li-${i}`)}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}


const FAQ_PAGE_REQUIREMENTS = {
  "Expenses & Proofs": ["/add-expense", "/bulk-upload-expenses"],
  "Diet & Recipes": [
    "/diet-chart",
    "/recipe-master",
    "/diet-chart-excel",
    "/recipe-vs-stock",
    "/recipe-request",
  ],
  "Reports & Audit": [
    "/report",
    "/survivor-monthly-report",
    "/audit-pack",
    "/dashboard",
    "/price-trend",
    "/order-frequency",
    "/ingredient-frequency",
    "/recipe-cost",
  ],
  "Admin & System": [
    "/add-user",
    "/page-access",
    "/database-backup",
    "/holidays",
    "/stock-out-reminder-times",
  ],
};

function isFaqItemAllowed(item, allowedPaths, isAdmin) {
  if (isAdmin) return true;
  if (item.category === "Admin & System") return false;
  if (item.category === "Marketing & Inventory") {
    if (String(item.id || "").startsWith("inv-")) {
      return (
        allowedPaths.has("/inventory") ||
        allowedPaths.has("/seven-day-stock-coverage") ||
        allowedPaths.has("/stock-out-variance")
      );
    }
    return (
      allowedPaths.has("/marketing-list") ||
      allowedPaths.has("/marketing-locations")
    );
  }
  if (item.category === "Reminders & Updates") {
    if (String(item.id || "").startsWith("rem-")) {
      return (
        allowedPaths.has("/add-expense") ||
        allowedPaths.has("/marketing-list") ||
        allowedPaths.has("/inventory") ||
        allowedPaths.has("/stock-out-reminder-times")
      );
    }
    return true; // upd-* (APK updates) always visible
  }
  const reqPaths = FAQ_PAGE_REQUIREMENTS[item.category];
  if (!reqPaths) return true; // Getting Started, Gestures & UI, Raja Assistant
  return reqPaths.some((p) => allowedPaths.has(p));
}

export default function Faq({ user }) {
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [openIds, setOpenIds] = useState(() => new Set(["gs-1", "exp-3", "rem-2", "ges-1"]));
  const [collapsibleEnabled, setCollapsibleEnabled] = useState(() => isCollapsibilityEnabled());
  const [pageAccessRules, setPageAccessRules] = useState(() => getCachedPageAccessRules());
  const [userPageAccessRules, setUserPageAccessRules] = useState(() => getCachedUserPageAccessRules());

  useEffect(() => {
    const onAccessChanged = (e) => {
      if (e?.detail?.rules) setPageAccessRules(e.detail.rules);
      else setPageAccessRules(getCachedPageAccessRules());
      if (e?.detail?.userRules) setUserPageAccessRules(e.detail.userRules);
      else setUserPageAccessRules(getCachedUserPageAccessRules());
    };
    window.addEventListener(PAGE_ACCESS_CHANGED_EVENT, onAccessChanged);
    return () => window.removeEventListener(PAGE_ACCESS_CHANGED_EVENT, onAccessChanged);
  }, []);

  const roleLower = String(user?.role || "")
    .trim()
    .toLowerCase();
  const isAdmin = roleLower === "admin";

  const accessibleItems = useMemo(() => {
    if (isAdmin || !user) return FAQ_ITEMS;
    const allowedNav = getNavigationItems(user?.permissions, user?.role, pageAccessRules, user?.id, userPageAccessRules);
    const allowedPaths = new Set(allowedNav.map((it) => it.path));
    return FAQ_ITEMS.filter((item) => isFaqItemAllowed(item, allowedPaths, false));
  }, [user, isAdmin, pageAccessRules, userPageAccessRules]);

  const visibleCategories = useMemo(() => {
    const present = new Set(accessibleItems.map((it) => it.category));
    return CATEGORY_ORDER.filter((cat) => cat === "All" || present.has(cat));
  }, [accessibleItems]);

  useEffect(() => {
    if (selectedCategory !== "All" && !visibleCategories.includes(selectedCategory)) {
      setSelectedCategory("All");
    }
  }, [selectedCategory, visibleCategories]);

  useEffect(() => {
    const onChanged = (e) => {
      const next =
        typeof e?.detail?.enabled === "boolean" ? e.detail.enabled : isCollapsibilityEnabled();
      setCollapsibleEnabled(next);
    };
    window.addEventListener("ui:collapsible-changed", onChanged);
    return () => {
      window.removeEventListener("ui:collapsible-changed", onChanged);
    };
  }, []);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accessibleItems.filter((item) => {
      if (selectedCategory !== "All" && item.category !== selectedCategory) return false;
      if (!q) return true;
      const hay = `${item.question} ${item.category} ${item.answer}`.toLowerCase();
      return hay.includes(q);
    });
  }, [accessibleItems, search, selectedCategory]);

  const allVisibleOpen =
    filteredItems.length > 0 && filteredItems.every((item) => openIds.has(item.id));

  const toggleItem = (id) => {
    if (!collapsibleEnabled) return;
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (!collapsibleEnabled) return;
    if (allVisibleOpen) {
      setOpenIds(new Set());
    } else {
      setOpenIds(new Set(filteredItems.map((it) => it.id)));
    }
  };

  return (
    <div className="page-stack">
      <div className="page-heading">
        <div>
          <h1>FAQ</h1>
          <p className="subtitle">
            {accessibleItems.length} common questions and answers about Daily Expenses.
          </p>
        </div>
        <div className="page-heading-actions">
          <button type="button" className="secondary collapse-all-btn" onClick={toggleExpandAll}>
            <ChevronsDownUp size={15} />
            <span>{allVisibleOpen ? "Collapse All" : "Expand All"}</span>
          </button>
        </div>
      </div>

      <section className="card" style={{ display: "grid", gap: "12px", padding: "14px" }}>
        <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
          <Search
            size={16}
            style={{
              position: "absolute",
              left: "12px",
              opacity: 0.6,
              pointerEvents: "none",
            }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions (e.g., share percentage, APK update, gestures, stock out)..."
            aria-label="Search FAQ"
            style={{
              width: "100%",
              paddingLeft: "36px",
              paddingRight: search ? "36px" : "12px",
            }}
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear FAQ search"
              onClick={() => setSearch("")}
              style={{
                position: "absolute",
                right: "8px",
                background: "transparent",
                border: "none",
                padding: "4px",
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              <X size={15} />
            </button>
          ) : null}
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          {visibleCategories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                className={active ? "primary" : "secondary"}
                onClick={() => setSelectedCategory(cat)}
                style={{
                  padding: "5px 11px",
                  fontSize: "0.8rem",
                  whiteSpace: "nowrap",
                  borderRadius: "999px",
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </section>

      {filteredItems.length === 0 ? (
        <section className="card" style={{ padding: "24px", textAlign: "center" }}>
          <p style={{ margin: 0, opacity: 0.75 }}>
            No matching questions found for &ldquo;{search}&rdquo;. Try another keyword or ask{" "}
            <strong>Raja</strong> in the chat.
          </p>
        </section>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {filteredItems.map((item) => {
            const isOpen = !collapsibleEnabled || openIds.has(item.id);
            return (
              <article key={item.id} className="card" style={{ padding: 0, overflow: "hidden" }}>
                <button
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  aria-expanded={isOpen}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    padding: "14px 16px",
                    background: "transparent",
                    border: "none",
                    color: "inherit",
                    textAlign: "left",
                    cursor: collapsibleEnabled ? "pointer" : "default",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.04em",
                        color: "var(--primary, #1769aa)",
                        marginBottom: "3px",
                      }}
                    >
                      {item.category}
                    </div>
                    <div style={{ fontSize: "0.96rem", fontWeight: 700, lineHeight: 1.35 }}>
                      Q: {item.question}
                    </div>
                  </div>
                  {collapsibleEnabled ? (
                    <span
                      className="collapsible-chevron"
                      style={{ flexShrink: 0, opacity: 0.75, display: "inline-flex" }}
                    >
                      {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </span>
                  ) : null}
                </button>
                {isOpen ? (
                  <div
                    style={{
                      padding: "12px 16px 16px",
                      borderTop: "1px solid var(--border, rgba(127,127,127,0.18))",
                    }}
                  >
                    {renderAnswer(item.answer, item.id)}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
