import { useSyncExternalStore } from "react";

/** Whether the page matches `query` now, kept current: the pointer and hover
 * a phone has, as Matter's own frame reads them. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", changed);
      return () => list?.removeEventListener("change", changed);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}
