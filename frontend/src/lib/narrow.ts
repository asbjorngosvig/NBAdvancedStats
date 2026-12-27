import { useSyncExternalStore } from "react"

const query = () => window.matchMedia?.("(max-width: 639px)")
const watch = (changed: () => void) => {
  const list = query()
  list?.addEventListener("change", changed)
  return () => list?.removeEventListener("change", changed)
}
/** Whether the page is as narrow as on a phone, for parts that have another order there. The rest is up to the style sheets. */
export const useNarrow = () => useSyncExternalStore(watch, () => !!query()?.matches)
