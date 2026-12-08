import { useSyncExternalStore } from "react";

/**
 * Desktop with a fine pointer: wide window and not a touch-only device.
 * `max-width: 1100px` covers phones and narrow windows.
 * `(pointer: coarse) and (hover: none)` covers tablets without a mouse.
 * A touch laptop with a trackpad still has hover, so it can open the model.
 */
export const DESKTOP_BLOCKED_QUERY =
  "(max-width: 1100px), ((pointer: coarse) and (hover: none))";

/** Pure mirror of DESKTOP_BLOCKED_QUERY for tests. Width is CSS pixels. */
export function isExplorerBlocked(input: { width: number; coarse: boolean; hover: boolean }) {
  return input.width <= 1100 || (input.coarse && !input.hover);
}

function subscribe(onChange: () => void) {
  const media = matchMedia(DESKTOP_BLOCKED_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function useDesktopExplorer() {
  const blocked = useSyncExternalStore(
    subscribe,
    () => matchMedia(DESKTOP_BLOCKED_QUERY).matches,
    () => true,
  );
  return !blocked;
}
