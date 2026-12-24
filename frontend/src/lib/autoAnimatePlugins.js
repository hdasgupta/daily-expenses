/**
 * Shared @formkit/auto-animate custom plugin & Web Animations helper
 * for lazy slide-in-from-left reveals across page sections and drawer items.
 */

export function isAnimationsEnabled() {
  if (typeof document === "undefined") return true;
  return !document.documentElement.classList.contains("no-animations");
}

export const SLIDE_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";

export const STICKY_TOP_BANNER_SELECTOR = [
  ".expense-sticky-date-banner",
  ".report-sticky-filter-banner",
  ".marketing-sticky-date-banner",
  ".diet-sticky-date-banner",
  ".recipe-sticky-filter-banner",
].join(", ");

export function animateSlideFromLeft(
  el,
  { offsetX = -36, duration = 620, delay = 0, easing = SLIDE_EASING } = {},
) {
  if (!isAnimationsEnabled() || !el || typeof el.animate !== "function") return null;
  const anim = el.animate(
    [
      { opacity: 0, transform: `translateX(${offsetX}px)` },
      { opacity: 1, transform: "translateX(0)" },
    ],
    {
      duration,
      delay,
      easing,
      fill: "backwards",
    },
  );
  return anim;
}

export function createSlideFromLeftPlugin({
  offsetX = -36,
  duration = 620,
  easing = SLIDE_EASING,
} = {}) {
  return (el, action, oldCoords, newCoords) => {
    if (!isAnimationsEnabled()) {
      return new KeyframeEffect(el, [], { duration: 0 });
    }
    if (el?.matches?.(STICKY_TOP_BANNER_SELECTOR)) {
      if (action === "add") {
        return new KeyframeEffect(
          el,
          [
            { opacity: 0, transform: "translate(-50%, -22px)" },
            { opacity: 1, transform: "translate(-50%, 0)" },
          ],
          { duration: 240, easing, fill: "backwards" },
        );
      }
      if (action === "remove") {
        return new KeyframeEffect(
          el,
          [
            { opacity: 1, transform: "translate(-50%, 0)" },
            { opacity: 0, transform: "translate(-50%, -18px)" },
          ],
          { duration: 180, easing: "ease-out" },
        );
      }
      return new KeyframeEffect(el, [], { duration: 0 });
    }

    let keyframes;
    let options = { duration, easing };

    if (action === "add") {
      if (el?.dataset?.revealWaitScroll === "true") {
        return new KeyframeEffect(el, [{ opacity: 0 }, { opacity: 0 }], { duration: 1 });
      }
      const delay = Number(el?.dataset?.revealDelay || 0);
      keyframes = [
        { opacity: 0, transform: `translateX(${offsetX}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ];
      options = { duration, delay, easing, fill: "backwards" };
    } else if (action === "remove") {
      keyframes = [{ opacity: 1 }, { opacity: 0 }];
      options = { duration: 160, easing: "ease-out" };
    } else {
      const deltaX = (oldCoords?.left || 0) - (newCoords?.left || 0);
      const deltaY = (oldCoords?.top || 0) - (newCoords?.top || 0);
      if (deltaX === 0 && deltaY === 0) {
        return new KeyframeEffect(el, [], { duration: 0 });
      }
      keyframes = [
        { transform: `translate(${deltaX}px, ${deltaY}px)` },
        { transform: "translate(0, 0)" },
      ];
      options = { duration: 260, easing };
    }

    return new KeyframeEffect(el, keyframes, options);
  };
}
