/**
 * @file backend/src/services/youtubeRecipeSearchService.js
 * @description YouTube recipe video lookup and unmatching-video exclusion service.
 */

import { q } from "../db/index.js";
import {
  CACHE_TTL_MS,
  LANGUAGE_PREFERENCES,
  MAX_CACHE_ENTRIES,
  NON_INDIA_TEXT_REGEX,
  annotateAndFilterIndiaCandidates,
  buildSearchQuery,
  collectVideoRenderers,
  candidateCache,
  ensureExclusionTable,
  extractYtInitialData,
  fetchChannelCountriesFromApi,
  normalizeRecipeKey,
  readText,
} from "./youtubeRecipeSearch/youtubeHelpers.js";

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
