/**
 * @file backend/src/services/youtubeRecipeSearch/youtubeHelpers.js
 * @description Query builders, HTML ytInitialData extraction, and Indian-channel filtering helpers.
 */

import { q } from "../../db/index.js";

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CHANNEL_COUNTRY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_CACHE_ENTRIES = 500;
export const candidateCache = new Map();
const channelCountryCache = new Map();
let exclusionTableReady = false;

export const NON_INDIA_TEXT_REGEX =
  /\b(bangladesh|bangladeshi|dhaka|sylhet|chittagong|rajshahi|khulna|pakistani|pakistan|lahore|karachi)\b|বাংলাদেশ|ঢাকা/i;

export async function ensureExclusionTable() {
  if (exclusionTableReady) return;
  await q(`
    CREATE TABLE IF NOT EXISTS public.recipe_youtube_exclusions (
      recipe_name_key TEXT NOT NULL,
      video_id TEXT NOT NULL,
      created_by BIGINT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (recipe_name_key, video_id)
    )
  `);
  exclusionTableReady = true;
}

export const LANGUAGE_PREFERENCES = [
  {
    code: "bn",
    label: "Bengali",
    hl: "bn",
    acceptLanguage: "bn-IN,bn;q=0.9,en-IN;q=0.7,en;q=0.6",
    querySuffix: "bengali recipe india",
    alreadyTaggedRegex: /\b(bengali|bangla)\b|[\u0980-\u09FF]/i,
    matchScore: (title = "", channel = "") => {
      const combined = `${title} ${channel}`;
      if (/[\u0980-\u09FF]/.test(combined)) return 10;
      if (/\b(bengali|bangla|bong|rannaghor|ranna|bengoli|kolkata)\b/i.test(combined)) return 7;
      return 1;
    },
  },
  {
    code: "hi",
    label: "Hindi",
    hl: "hi",
    acceptLanguage: "hi-IN,hi;q=0.9,en-IN;q=0.7,en;q=0.6",
    querySuffix: "hindi recipe india",
    alreadyTaggedRegex: /\b(hindi)\b|[\u0900-\u097F]/i,
    matchScore: (title = "", channel = "") => {
      const combined = `${title} ${channel}`;
      if (/[\u0900-\u097F]/.test(combined)) return 10;
      if (
        /\b(hindi|rasoi|tadke|tadka|dhaba|kabita|nishamadhulika|ranveer|sanjeev)\b/i.test(combined)
      ) {
        return 7;
      }
      return 1;
    },
  },
  {
    code: "en",
    label: "English",
    hl: "en",
    acceptLanguage: "en-IN,en;q=0.9",
    querySuffix: "indian recipe",
    alreadyTaggedRegex: /\brecipe\b/i,
    matchScore: (title = "") => {
      const hasBengaliOrHindiScript = /[\u0980-\u09FF\u0900-\u097F]/.test(title);
      return hasBengaliOrHindiScript ? 2 : 6;
    },
  },
];

export function normalizeRecipeKey(recipeName) {
  return String(recipeName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function buildSearchQuery(recipeName, langPref) {
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) return "";
  if (langPref.alreadyTaggedRegex.test(cleanName)) {
    return /\brecipe\b/i.test(cleanName) ? `${cleanName} india` : `${cleanName} recipe india`;
  }
  return `${cleanName} ${langPref.querySuffix}`;
}

export function extractYtInitialData(html) {
  if (!html || typeof html !== "string") return null;
  const markers = ["var ytInitialData = ", 'window["ytInitialData"] = ', "ytInitialData = "];

  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx === -1) continue;
    const start = html.indexOf("{", idx + marker.length);
    if (start === -1) continue;

    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < html.length; i += 1) {
      const ch = html[i];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (ch === "\\") {
          escape = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

export function collectVideoRenderers(node, out = [], limit = 20) {
  if (!node || typeof node !== "object" || out.length >= limit) return out;
  if (node.videoRenderer && typeof node.videoRenderer === "object") {
    out.push(node.videoRenderer);
    if (out.length >= limit) return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectVideoRenderers(item, out, limit);
      if (out.length >= limit) break;
    }
  } else {
    for (const val of Object.values(node)) {
      if (val && typeof val === "object") {
        collectVideoRenderers(val, out, limit);
        if (out.length >= limit) break;
      }
    }
  }
  return out;
}

export function readText(field) {
  if (!field) return "";
  if (typeof field === "string") return field;
  if (typeof field.simpleText === "string") return field.simpleText;
  if (Array.isArray(field.runs)) {
    return field.runs.map((r) => r?.text || "").join("");
  }
  return "";
}

function isIndiaCountry(country) {
  const norm = String(country || "")
    .trim()
    .toLowerCase();
  return norm === "in" || norm === "india";
}

export async function fetchChannelCountriesFromApi(channelIds, apiKey) {
  const missing = channelIds.filter((id) => {
    const cached = channelCountryCache.get(id);
    return !cached || Date.now() - cached.cachedAt >= CHANNEL_COUNTRY_TTL_MS;
  });
  if (!missing.length) return;

  const url = new URL("https://www.googleapis.com/youtube/v3/channels");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("id", missing.slice(0, 50).join(","));
  url.searchParams.set("key", apiKey);

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return;
  const data = await response.json();
  for (const ch of data?.items || []) {
    if (ch?.id) {
      channelCountryCache.set(ch.id, {
        country: String(ch?.snippet?.country || "").trim(),
        cachedAt: Date.now(),
      });
    }
  }
}

async function fetchChannelCountryFromHtml(channelId) {
  if (!channelId) return "";
  const cached = channelCountryCache.get(channelId);
  if (cached && Date.now() - cached.cachedAt < CHANNEL_COUNTRY_TTL_MS) {
    return cached.country;
  }

  try {
    const response = await fetch(
      `https://www.youtube.com/channel/${encodeURIComponent(channelId)}/about?hl=en&gl=IN`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "en-IN,en;q=0.9",
        },
        signal: AbortSignal.timeout(2500),
      },
    );
    if (!response.ok) return "";
    const html = await response.text();
    const match = html.match(/"country"\s*:\s*\{\s*"simpleText"\s*:\s*"([^"]+)"/);
    const country = match ? String(match[1]).trim() : "";
    channelCountryCache.set(channelId, { country, cachedAt: Date.now() });
    return country;
  } catch {
    return "";
  }
}

export async function annotateAndFilterIndiaCandidates(candidates) {
  const uniqueChannelIds = [...new Set(candidates.map((c) => c.channelId).filter(Boolean))].slice(
    0,
    6,
  );

  await Promise.allSettled(uniqueChannelIds.map((id) => fetchChannelCountryFromHtml(id)));

  const withCountry = candidates.map((c) => {
    const cached = c.channelId ? channelCountryCache.get(c.channelId) : null;
    const country = c.country || cached?.country || "";
    const textBlocked = NON_INDIA_TEXT_REGEX.test(`${c.title} ${c.channel}`);
    return {
      ...c,
      country: isIndiaCountry(country) ? "India" : country,
      _isIndia: isIndiaCountry(country) && !textBlocked,
      _isNonIndia: textBlocked || (Boolean(country) && !isIndiaCountry(country)),
    };
  });

  // Exclude videos explicitly from outside India (e.g., Bangladesh, Pakistan, etc.)
  const allowed = withCountry.filter((c) => !c._isNonIndia);
  const confirmedIndia = allowed.filter((c) => c._isIndia);
  const pool = confirmedIndia.length ? confirmedIndia : allowed;

  return pool.map(({ _isIndia, _isNonIndia, ...clean }) => clean);
}

