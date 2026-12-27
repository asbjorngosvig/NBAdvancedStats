/** Shares the address of this page: with the phone's own menu, or else by copying it. */
export async function share(title: string): Promise<"" | "copied" | "failed"> {
  const url = window.location.href
  if (typeof navigator.share === "function" && window.matchMedia?.("(pointer: coarse)").matches) {
    try {
      await navigator.share({ title, url })
      return ""
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "" // the menu was closed
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return "copied"
  } catch {
    return "failed"
  }
}
