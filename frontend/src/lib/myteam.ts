import { useSyncExternalStore } from "react"

// The team that the visitor has chosen. It is only kept in this browser, and never sent anywhere.
const TEAM = "my-team", DISMISSED = "my-team-dismissed"
const listeners = new Set<() => void>()
/** What the browser would not store. It counts until the page is closed. */
const kept = new Map<string, string | null>()

function read(key: string): string | null {
  if (kept.has(key)) return kept.get(key)!
  try { return localStorage.getItem(key) } catch { return null }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    kept.delete(key)
  } catch { kept.set(key, value) }
  listeners.forEach((changed) => changed())
}

/** Another tab has chosen, or the visitor has cleared the storage, which has no key. */
function fromOtherTab({ key }: StorageEvent) {
  if (key === null) kept.clear()
  else if (key === TEAM || key === DISMISSED) kept.delete(key)
  else return
  listeners.forEach((changed) => changed())
}

function listen(changed: () => void) {
  if (!listeners.size) window.addEventListener("storage", fromOtherTab)
  listeners.add(changed)
  return () => {
    listeners.delete(changed)
    if (!listeners.size) window.removeEventListener("storage", fromOtherTab)
  }
}

/** The id of the team, or null without one or with something stored that can't be one. It is there from the first drawing of the page. */
export const useMyTeam = () => useSyncExternalStore(listen, () => {
  const saved = read(TEAM)
  return saved && /^[1-9]\d{0,9}$/.test(saved) ? Number(saved) : null
}, () => null)
export const setMyTeam = (id: number | null) => write(TEAM, id === null ? null : String(id))

/** Whether the visitor does not want to be asked for a team. */
export const useDismissed = () => useSyncExternalStore(listen, () => read(DISMISSED) === "yes", () => false)
export const dismiss = () => write(DISMISSED, "yes")

/** For the tests. */
export function forgetMyTeam() {
  kept.clear()
  try { [TEAM, DISMISSED].forEach((key) => localStorage.removeItem(key)) } catch { /* nothing is stored */ }
}
