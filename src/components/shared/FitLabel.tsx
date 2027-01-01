"use client"
import { useLayoutEffect, useRef } from "react"
import { cn } from "@/lib/utils"

/**
 * One-line label that keeps the tile's type size and only steps it down (to 11px at the smallest) for the rare label that
 * still doesn't fit, e.g. a long translation on a 360px phone. Other labels are never touched.
 */
export function FitLabel({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      el.style.fontSize = ""
      let size = parseFloat(getComputedStyle(el).fontSize) || 13
      while (el.scrollWidth > el.clientWidth + 0.5 && size > 11) {
        size -= 0.5
        el.style.fontSize = `${size}px`
      }
    }
    fit()
    const observer = new ResizeObserver(fit)
    if (el.parentElement) observer.observe(el.parentElement)
    return () => observer.disconnect()
  }, [text])
  return (
    <span ref={ref} className={cn("block w-full overflow-hidden", className)}>
      {text}
    </span>
  )
}
