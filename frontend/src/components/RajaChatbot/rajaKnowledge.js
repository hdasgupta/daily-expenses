/**
 * @file frontend/src/components/RajaChatbot/rajaKnowledge.js
 * @description Raja chatbot knowledge search index and Q&A responder.
 * @exports FEATURE_KNOWLEDGE, isLikelyFeatureQuestion, answerFeatureQuestion
 */

import {
  SYNONYM_MAP,
  extractMeaningfulTerms,
  stemToken,
  tokenize,
} from "./knowledge/synonymsAndTokenizer";
import { FEATURE_KNOWLEDGE } from "./knowledge/featureKnowledgeData";

export { FEATURE_KNOWLEDGE };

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
