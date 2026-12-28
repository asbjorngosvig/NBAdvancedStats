import { useEffect, useRef } from "react"

/** The choice of a category as tabs in a row. The box around it scrolls sideways when they are wider than the screen. */
export function Tabs({ label, options, value, onChange, className = "" }: {
  label: string; options: (readonly [id: string, name: string])[]; value: string; onChange: (id: string) => void; className?: string
}) {
  const tabs = useRef<HTMLDivElement>(null), names = options.map(([id]) => id).join()
  // On phones the tabs are wider than the screen, so bring the chosen one into view.
  useEffect(() => {
    let gone = false
    const reveal = () => {
      const place = tabs.current?.parentElement, here = tabs.current?.querySelector<HTMLElement>("[aria-selected=true]")
      if (gone || !place || !here) return
      const box = place.getBoundingClientRect(), tab = here.getBoundingClientRect()
      if (tab.left < box.left || tab.right > box.right) place.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2
    }
    reveal()
    void (document.fonts as FontFaceSet | undefined)?.ready.then(reveal) // the names get wider when the font arrives
    return () => { gone = true }
  }, [value, names])
  return (
    <div ref={tabs} role="tablist" aria-label={label} className={`flex gap-6 ${className}`}>
      {options.map(([id, name]) => <button key={id} role="tab" aria-selected={id === value} className="tab" onClick={() => onChange(id)}>{name}</button>)}
    </div>
  )
}
