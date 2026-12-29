/**
 * @file backend/src/utils/recipeMatch.js
 * @description Shared recipe matching helpers for custom (free-text) and Recipe Master guest requests
 *              against Diet Chart entries, plus 3-day inclusive date-window evaluation.
 * @exports normalizeRecipeText, extractRecipeNameParts, doesRequestMatchRecipe, addDaysIso, isWithinThreeDayRequestWindow, doesLocationMatch
 */

export function normalizeRecipeText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff]+/gi, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function extractRecipeNameParts(rawName) {
  const str = String(rawName || "").trim();
  const full = normalizeRecipeText(str);
  const parenIdx = str.indexOf("(");
  const baseRaw = parenIdx >= 0 ? str.slice(0, parenIdx) : str;
  const base = normalizeRecipeText(baseRaw);
  const aliases = [];
  const parenRe = /\(([^)]+)\)/g;
  let m;
  while ((m = parenRe.exec(str)) !== null) {
    const norm = normalizeRecipeText(m[1]);
    if (norm) aliases.push(norm);
  }
  return { full, base, aliases };
}

function hasWholePhrase(haystack, needle) {
  if (!haystack || !needle || needle.length < 3) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

function isSameTokenSet(strA, strB) {
  if (!strA || !strB) return false;
  const aTokens = Array.from(new Set(strA.split(" ").filter((t) => t.length >= 2)));
  const bTokens = Array.from(new Set(strB.split(" ").filter((t) => t.length >= 2)));
  if (aTokens.length < 2 || aTokens.length !== bTokens.length) return false;
  const bSet = new Set(bTokens);
  return aTokens.every((t) => bSet.has(t));
}

export function doesRequestMatchRecipe(requestRec, entryRec) {
  const reqId = String(requestRec?.recipeId ?? requestRec?.recipe_id ?? "").trim();
  const entryId = String(entryRec?.recipeId ?? entryRec?.recipe_id ?? "").trim();
  if (reqId && entryId && reqId === entryId) {
    return true;
  }

  const reqParts = extractRecipeNameParts(requestRec?.recipeName ?? requestRec?.recipe_name ?? "");
  const entryParts = extractRecipeNameParts(entryRec?.recipeName ?? entryRec?.recipe_name ?? "");
  if (!reqParts.full || !entryParts.full) return false;

  // Exact full-name, base-name, or parenthetical alias match (applies to both selected and custom recipes)
  if (reqParts.full === entryParts.full) return true;
  if (reqParts.base && entryParts.base && reqParts.base === entryParts.base) return true;
  if (
    entryParts.aliases.includes(reqParts.full) ||
    (reqParts.base && entryParts.aliases.includes(reqParts.base))
  ) {
    return true;
  }
  if (
    reqParts.aliases.includes(entryParts.full) ||
    (entryParts.base && reqParts.aliases.includes(entryParts.base))
  ) {
    return true;
  }

  const isCustom = !reqId || String(requestRec?.source || "").toLowerCase() === "free_text";
  if (isCustom) {
    if (
      hasWholePhrase(entryParts.full, reqParts.full) ||
      hasWholePhrase(entryParts.base, reqParts.full) ||
      (entryParts.base.length >= 4 && hasWholePhrase(reqParts.full, entryParts.base)) ||
      entryParts.aliases.some(
        (al) =>
          hasWholePhrase(al, reqParts.full) ||
          (al.length >= 4 && hasWholePhrase(reqParts.full, al)),
      )
    ) {
      return true;
    }
    if (
      isSameTokenSet(entryParts.base, reqParts.full) ||
      isSameTokenSet(entryParts.full, reqParts.full) ||
      entryParts.aliases.some((al) => isSameTokenSet(al, reqParts.full))
    ) {
      return true;
    }
  } else if (
    reqParts.base.length >= 4 &&
    entryParts.base.length >= 4 &&
    (hasWholePhrase(entryParts.base, reqParts.base) ||
      hasWholePhrase(reqParts.base, entryParts.base))
  ) {
    return true;
  }

  return false;
}

export function addDaysIso(isoDate, days) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return String(isoDate || "").slice(0, 10);
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
}

export function doesLocationMatch(locA, locB) {
  const a = locA != null && String(locA).trim() !== "" ? String(locA).trim() : "";
  const b = locB != null && String(locB).trim() !== "" ? String(locB).trim() : "";
  return !a || !b || a === b;
}

/**
 * Checks whether a Diet Chart entry date falls within the 3-day inclusive window
 * ([ackDate, ackDate + 2 days] or [requestDate, requestDate + 2 days]) of an acknowledged request.
 */
export function isWithinThreeDayRequestWindow(entryDateIso, { requestDate, ackDate } = {}) {
  const d = String(entryDateIso || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;

  const ack = String(ackDate || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(ack)) {
    if (d >= ack && d <= addDaysIso(ack, 2)) return true;
  }

  const req = String(requestDate || "").slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(req)) {
    if (d >= req && d <= addDaysIso(req, 2)) return true;
  }

  return false;
}
