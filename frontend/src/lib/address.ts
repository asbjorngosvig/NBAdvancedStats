import { useCallback, useEffect, useRef } from "react"
import { useSearchParams } from "react-router"

/** The settings after the question mark, and a way to change some of them. Empty values are removed.
 *  The router needs a moment to pass on a change, so quick changes build on the newest one and not on what is shown. */
export function useAddress() {
  const [params, setParams] = useSearchParams()
  const newest = useRef(params), send = useRef(setParams)
  useEffect(() => { newest.current = params; send.current = setParams })
  const set = useCallback((changes: Record<string, string | null>) => {
    const next = new URLSearchParams(newest.current)
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k)
    if (String(next) === String(newest.current)) return
    newest.current = next
    send.current(next, { replace: true })
  }, []) // always the same function, so that effects can use it without running again for every change
  return [params, set] as const
}
