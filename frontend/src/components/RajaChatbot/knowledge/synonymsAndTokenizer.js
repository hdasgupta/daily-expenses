/**
 * @file frontend/src/components/RajaChatbot/knowledge/synonymsAndTokenizer.js
 * @description Stop words, synonym map, stemmer, and query tokenizer for Raja chatbot.
 */

export const STOP_WORDS = new Set([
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

export const SYNONYM_GROUPS = [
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

export const SYNONYM_MAP = new Map();
for (const group of SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const term of group) {
    SYNONYM_MAP.set(term, canonical);
  }
}

export function stemToken(token) {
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

export function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, " ")
    .replace(/[-/]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

export function extractMeaningfulTerms(text) {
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

