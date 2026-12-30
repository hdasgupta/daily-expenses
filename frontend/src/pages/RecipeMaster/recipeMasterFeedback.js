/**
 * @file frontend/src/pages/RecipeMaster/recipeMasterFeedback.js
 * @description Normalizes recipe feedback/like states for RecipeMaster.
 */

export function normalizeRecipeFeedbackState(raw) {
  if (!raw || typeof raw !== "object") return {};
  const out = {};
  for (const [key, val] of Object.entries(raw)) {
    if (key) out[String(key)] = Boolean(val);
  }
  return out;
}
