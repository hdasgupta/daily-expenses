/**
 * @file frontend/src/components/RajaChatbot/rajaVoice.js
 * @description Visual highlight (blink) helper for Raja UI automation. Speech recognition has been discontinued.
 */

export function blinkElement(el, kind = "input") {
  if (!el || typeof el.classList === "undefined") {
    return Promise.resolve();
  }
  const className = kind === "button" ? "raja-blink-button" : "raja-blink-input";
  try {
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  } catch {
    // ignore
  }
  el.classList.remove(className);
  // eslint-disable-next-line no-unused-expressions
  el.offsetWidth;
  el.classList.add(className);

  const waitBeforeActionMs = kind === "button" ? 650 : 0;
  const clearAfterMs = kind === "button" ? 1100 : 1900;

  window.setTimeout(() => {
    try {
      el.classList.remove(className);
    } catch {
      // ignore
    }
  }, clearAfterMs);

  if (waitBeforeActionMs > 0) {
    return new Promise((resolve) => window.setTimeout(resolve, waitBeforeActionMs));
  }
  return Promise.resolve();
}
