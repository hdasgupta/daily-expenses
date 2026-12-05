import { q } from "../db/index.js";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const candidateCache = new Map();
let exclusionTableReady = false;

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
    querySuffix: "bengali recipe",
    alreadyTaggedRegex: /\b(bengali|bangla)\b|[\u0980-\u09FF]/i,
    matchScore: (title = "", channel = "") => {
      const combined = `${title} ${channel}`;
      if (/[\u0980-\u09FF]/.test(combined)) return 10;
      if (/\b(bengali|bangla|bong|rannaghor|ranna|bengoli)\b/i.test(combined)) return 7;
      return 1;
    },
  },
  {
    code: "hi",
    label: "Hindi",
    hl: "hi",
    acceptLanguage: "hi-IN,hi;q=0.9,en-IN;q=0.7,en;q=0.6",
    querySuffix: "hindi recipe",
    alreadyTaggedRegex: /\b(hindi)\b|[\u0900-\u097F]/i,
    matchScore: (title = "", channel = "") => {
      const combined = `${title} ${channel}`;
      if (/[\u0900-\u097F]/.test(combined)) return 10;
      if (/\b(hindi|rasoi|tadke|tadka|dhaba|kabita|nishamadhulika|ranveer|sanjeev)\b/i.test(combined)) {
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
    querySuffix: "recipe",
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
    return /\brecipe\b/i.test(cleanName) ? cleanName : `${cleanName} recipe`;
  }
  return `${cleanName} ${langPref.querySuffix}`;
}

function extractYtInitialData(html) {
  if (!html || typeof html !== "string") return null;
  const markers = [
    "var ytInitialData = ",
    'window["ytInitialData"] = ',
    "ytInitialData = ",
  ];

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
  return items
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
      const duration = readText(vr.lengthText).trim();
      const thumbnails = vr.thumbnail?.thumbnails;
      const thumbnail =
        (Array.isArray(thumbnails) && thumbnails.length
          ? thumbnails[thumbnails.length - 1]?.url || thumbnails[0]?.url
          : "") || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "");

      if (!videoId || !title) return null;
      return {
        videoId,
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

  return candidates
    .map((candidate, idx) => ({
      candidate,
      score: langPref.matchScore(candidate.title, candidate.channel) + Math.max(0, 10 - idx) * 0.2,
    }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.candidate);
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
    `${cleanName} bengali recipe`,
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

export async function markRecipeYouTubeVideoUnmatching({
  recipeName,
  videoId,
  userId = null,
}) {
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
