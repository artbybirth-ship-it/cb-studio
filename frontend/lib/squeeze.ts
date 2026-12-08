import { useLayoutEffect, type RefObject } from "react";

/**
 * A bar that gives up its least needed parts only while it is short of room: each of `levels` is tried in turn as the element's
 * data-squeeze (the CSS says what each number hides), until everything fits.
 */
export function useSqueeze(ref: RefObject<HTMLElement | null>, levels: readonly string[]) {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      for (const level of levels) {
        bar.dataset.squeeze = level;
        if (bar.scrollWidth <= bar.clientWidth + 1) break;
      }
    };
    const later = () => requestAnimationFrame(fit);
    const sizes = new ResizeObserver(later);
    const watch = () => { sizes.observe(bar); Array.from(bar.children).forEach((child) => sizes.observe(child)); };
    watch();
    const content = new MutationObserver(() => { watch(); later(); });
    content.observe(bar, { childList: true, subtree: true });
    fit();
    return () => { sizes.disconnect(); content.disconnect(); };
  }, [ref, levels]);
}
