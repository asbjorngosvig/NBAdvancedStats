import { useCallback, useEffect, useRef } from "react"
import { useSearchParams } from "react-router"

/** The settings after the question mark, and a way to change some of them. Empty values are removed.
 *  The page needs a moment to show a change, so quick changes build on the newest one and not on what is shown.
 *  The back button leaves the page, unless a change is made with `undo`, such as by a tab: then it takes that back.
 *  `onOutside` hears of changes made elsewhere, such as by a link or the back button. */
export function useAddress(onOutside?: (params: URLSearchParams) => void) {
  const [params, setParams] = useSearchParams()
  const newest = useRef(params), send = useRef(setParams), outside = useRef(onOutside)
  const coming = useRef<string[]>([]) // our own changes that are not shown yet, oldest first
  useEffect(() => { send.current = setParams; outside.current = onOutside })
  useEffect(() => {
    const own = coming.current.indexOf(String(params))
    coming.current = coming.current.slice(own + 1)
    if (own >= 0 || String(params) === String(newest.current)) return // newer ones of ours may still follow
    newest.current = params
    coming.current = []
    outside.current?.(params)
  }, [params])
  const set = useCallback((changes: Record<string, string | null>, undo = false) => {
    const next = new URLSearchParams(newest.current)
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k)
    if (String(next) === String(newest.current)) return
    newest.current = next
    coming.current.push(String(next))
    send.current(next, { replace: !undo })
  }, []) // always the same function, so that effects can use it without running again for every change
  return [params, set] as const
}
