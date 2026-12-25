import { act, renderHook } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"
import { useAddress } from "../lib/address"

// A router that shows changes only when told to, like a slow computer.
const router = { shown: new URLSearchParams(), sent: [] as string[] }
vi.mock("react-router", () => ({ useSearchParams: () => [router.shown, (p: URLSearchParams) => router.sent.push(String(p))] }))
beforeEach(() => { router.shown = new URLSearchParams(); router.sent = [] })

function page() {
  const outside = vi.fn()
  const { result, rerender } = renderHook(() => useAddress(outside))
  return {
    outside,
    set: (changes: Record<string, string | null>) => act(() => result.current[1](changes)),
    show: (address: string) => { router.shown = new URLSearchParams(address); rerender() },
  }
}

it("keeps a choice when an older one is shown after it", () => {
  const { set, show, outside } = page()
  set({ mode: "total" })
  set({ position: "C" })
  show("mode=total") // late
  set({ view: "impact" })
  expect(router.sent.at(-1)).toBe("mode=total&position=C&view=impact")
  show("mode=total&position=C&view=impact") // one was never shown by itself
  set({ mode: null })
  expect(router.sent.at(-1)).toBe("position=C&view=impact")
  expect(outside).not.toHaveBeenCalled()
})

it("follows a link or the back button, also while a choice is on its way", () => {
  const { set, show, outside } = page()
  set({ mode: "total" })
  show("team=3")
  expect(outside).toHaveBeenCalledOnce()
  set({ position: "C" })
  expect(router.sent.at(-1)).toBe("team=3&position=C")
})

it("can go back and forth between two choices", () => {
  const { set, show } = page()
  set({ mode: "total" })
  set({ mode: null })
  set({ mode: "total" })
  show("mode=total")
  show("")
  set({ view: "impact" })
  expect(router.sent.at(-1)).toBe("mode=total&view=impact")
})

it("follows a link back to an address that was chosen here before", () => {
  const { set, show, outside } = page()
  set({ mode: "total" })
  show("mode=total")
  set({ mode: null })
  show("")
  expect(outside).not.toHaveBeenCalled()
  show("mode=total") // a link this time
  expect(outside).toHaveBeenCalledOnce()
  set({ position: "C" })
  expect(router.sent.at(-1)).toBe("mode=total&position=C")
})
