/**
 * @file backend/src/services/youtubeRecipeSearchService.js
 * @description Backend business-logic service for Youtube Recipe Search Service.
 * @exports searchRecipeOnYouTube, markRecipeYouTubeVideoUnmatching
 */

import { q } from "../db/index.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CHANNEL_COUNTRY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const candidateCache = new Map();
const channelCountryCache = new Map();
let exclusionTableReady = false;

const NON_INDIA_TEXT_REGEX =
  /\b(bangladesh|bangladeshi|dhaka|sylhet|chittagong|rajshahi|khulna|pakistani|pakistan|lahore|karachi)\b|বাংলাদেশ|ঢাকা/i;

async function ensureExclusionTable() {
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

const LANGUAGE_PREFERENCES = [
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

function normalizeRecipeKey(recipeName) {
  return String(recipeName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function buildSearchQuery(recipeName, langPref) {
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) return "";
  if (langPref.alreadyTaggedRegex.test(cleanName)) {
    return /\brecipe\b/i.test(cleanName) ? `${cleanName} india` : `${cleanName} recipe india`;
  }
  return `${cleanName} ${langPref.querySuffix}`;
}

function extractYtInitialData(html) {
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

function collectVideoRenderers(node, out = [], limit = 20) {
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

function readText(field) {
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

async function fetchChannelCountriesFromApi(channelIds, apiKey) {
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

async function annotateAndFilterIndiaCandidates(candidates) {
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

async function searchViaYouTubeApi(query, langPref) {
  const apiKey = String(process.env.YOUTUBE_API_KEY || "").trim();
  if (!apiKey) return null;

  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.searchParams.set("part", "snippet");
  url.searchParams.set("type", "video");
  url.searchParams.set("maxResults", "15");
  url.searchParams.set("regionCode", "IN");
  url.searchParams.set("relevanceLanguage", langPref.code);
  url.searchParams.set("q", query);
  url.searchParams.set("key", apiKey);

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;
  const data = await response.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  const raw = items
    .map((item) => {
      const videoId = item?.id?.videoId;
      if (!videoId) return null;
      const snippet = item.snippet || {};
      const thumb =
        snippet.thumbnails?.medium?.url ||
        snippet.thumbnails?.high?.url ||
        snippet.thumbnails?.default?.url ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      return {
        videoId,
        channelId: String(snippet.channelId || "").trim(),
        title: String(snippet.title || "").trim(),
        url: `https://www.youtube.com/watch?v=${videoId}`,
        channel: String(snippet.channelTitle || "").trim(),
        duration: "",
        thumbnail: thumb,
        language: langPref.label,
        languageCode: langPref.code,
      };
    })
    .filter((v) => v && v.videoId && v.title);

  const channelIds = [...new Set(raw.map((r) => r.channelId).filter(Boolean))];
  if (channelIds.length) {
    await fetchChannelCountriesFromApi(channelIds, apiKey).catch(() => {});
  }
  return raw;
}

async function searchViaYouTubeHtml(query, langPref) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=${langPref.hl}&gl=IN`;
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      "Accept-Language": langPref.acceptLanguage,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    signal: AbortSignal.timeout(6000),
  });

  if (!response.ok) return [];
  const html = await response.text();
  const initialData = extractYtInitialData(html);
  if (!initialData) return [];

  const renderers = collectVideoRenderers(initialData, [], 20);
  return renderers
    .map((vr) => {
      const videoId = String(vr.videoId || "").trim();
      const title = readText(vr.title).trim();
      const channel = readText(vr.ownerText || vr.longBylineText).trim();
      const channelId = String(
        vr.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
          vr.longBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
          "",
      ).trim();
      const duration = readText(vr.lengthText).trim();
      const thumbnails = vr.thumbnail?.thumbnails;
      const thumbnail =
        (Array.isArray(thumbnails) && thumbnails.length
          ? thumbnails[thumbnails.length - 1]?.url || thumbnails[0]?.url
          : "") || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");

      if (!videoId || !title) return null;
      return {
        videoId,
        channelId,
        title,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        channel,
        duration,
        thumbnail,
        language: langPref.label,
        languageCode: langPref.code,
      };
    })
    .filter(Boolean);
}

async function fetchCandidatesForLanguage(recipeName, langPref) {
  const query = buildSearchQuery(recipeName, langPref);
  if (!query) return [];

  let candidates = await searchViaYouTubeApi(query, langPref).catch(() => null);
  if (!candidates || !candidates.length) {
    candidates = await searchViaYouTubeHtml(query, langPref).catch(() => []);
  }
  if (!candidates.length) return [];

  const sorted = candidates
    .map((candidate, idx) => ({
      candidate,
      score: langPref.matchScore(candidate.title, candidate.channel) + Math.max(0, 10 - idx) * 0.2,
    }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.candidate);

  return annotateAndFilterIndiaCandidates(sorted);
}

async function getCandidatesByLanguage(recipeName) {
  const cacheKey = normalizeRecipeKey(recipeName);
  const cached = candidateCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.byLang;
  }

  const settled = await Promise.allSettled(
    LANGUAGE_PREFERENCES.map((langPref) => fetchCandidatesForLanguage(recipeName, langPref)),
  );

  const byLang = {};
  let hasAny = false;
  LANGUAGE_PREFERENCES.forEach((langPref, idx) => {
    const item = settled[idx];
    const list = item?.status === "fulfilled" && Array.isArray(item.value) ? item.value : [];
    byLang[langPref.code] = list;
    if (list.length) hasAny = true;
  });

  if (hasAny) {
    if (candidateCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = candidateCache.keys().next().value;
      if (oldestKey) candidateCache.delete(oldestKey);
    }
    candidateCache.set(cacheKey, { cachedAt: Date.now(), byLang });
  }

  return byLang;
}

async function loadExcludedVideoIds(recipeKey, extraExcludeIds = []) {
  const excluded = new Set(
    (Array.isArray(extraExcludeIds) ? extraExcludeIds : [])
      .map((id) => String(id || "").trim())
      .filter(Boolean),
  );
  try {
    await ensureExclusionTable();
    const res = await q(
      `SELECT video_id FROM public.recipe_youtube_exclusions WHERE recipe_name_key = $1`,
      [recipeKey],
    );
    for (const row of res.rows || []) {
      if (row.video_id) excluded.add(String(row.video_id).trim());
    }
  } catch (err) {
    console.error("Failed to load recipe YouTube exclusions:", err?.message || err);
  }
  return excluded;
}

export async function searchRecipeOnYouTube(recipeName, extraExcludeIds = []) {
  const cleanName = String(recipeName || "").trim();
  if (!cleanName) {
    return {
      recipeName: "",
      video: null,
      alternatives: [],
      searchUrl: "https://www.youtube.com",
    };
  }

  const recipeKey = normalizeRecipeKey(cleanName);
  const fallbackSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${cleanName} bengali recipe india`,
  )}`;

  const [byLang, excludedSet] = await Promise.all([
    getCandidatesByLanguage(cleanName),
    loadExcludedVideoIds(recipeKey, extraExcludeIds),
  ]);

  const perLanguageMatches = [];
  for (const langPref of LANGUAGE_PREFERENCES) {
    const list = Array.isArray(byLang[langPref.code]) ? byLang[langPref.code] : [];
    const match = list.find((v) => v?.videoId && !excludedSet.has(String(v.videoId)));
    if (match) {
      perLanguageMatches.push(match);
    }
  }

  const primaryVideo = perLanguageMatches[0] || null;
  const alternatives = [];
  const seenVideoIds = new Set();
  for (const match of perLanguageMatches) {
    if (primaryVideo && match.videoId === primaryVideo.videoId) {
      seenVideoIds.add(match.videoId);
      continue;
    }
    if (!seenVideoIds.has(match.videoId)) {
      seenVideoIds.add(match.videoId);
      alternatives.push(match);
    }
  }

  return {
    recipeName: cleanName,
    video: primaryVideo,
    alternatives,
    searchUrl: fallbackSearchUrl,
    excludedCount: excludedSet.size,
  };
}

export async function markRecipeYouTubeVideoUnmatching({ recipeName, videoId, userId = null }) {
  const cleanName = String(recipeName || "").trim();
  const cleanVideoId = String(videoId || "").trim();
  if (!cleanName || !cleanVideoId) {
    const err = new Error("recipeName and videoId are required");
    err.status = 400;
    throw err;
  }

  const recipeKey = normalizeRecipeKey(cleanName);
  await ensureExclusionTable();
  await q(
    `INSERT INTO public.recipe_youtube_exclusions (recipe_name_key, video_id, created_by)
     VALUES ($1, $2, $3)
     ON CONFLICT (recipe_name_key, video_id) DO NOTHING`,
    [recipeKey, cleanVideoId, userId || null],
  );

  return searchRecipeOnYouTube(cleanName, [cleanVideoId]);
}
