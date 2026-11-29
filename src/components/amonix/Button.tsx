"use client"
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react"
import { LoaderCircle } from "lucide-react"
import { BUTTON_SIZE, BUTTON_VARIANT } from "@/components/amonix/buttonStyles"
import { cn } from "@/lib/utils"
export type AmonixButtonVariant = keyof typeof BUTTON_VARIANT
export type AmonixButtonSize = keyof typeof BUTTON_SIZE
export type AmonixButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  variant?: AmonixButtonVariant
  size?: AmonixButtonSize
  /** Stretch to container width when the layout needs a full-bleed CTA. */
  fullWidth?: boolean
  /**
   * Pending state. Passing it (even `false`) makes the button loadable: its idle and loading content share one
   * reserved footprint, so it never resizes when the state changes. While loading the button is disabled.
   */
  loading?: boolean
  /** Label while loading, e.g. "Saving...". Defaults to the idle label. Not used with `loadingIndicator="icon"`. */
  loadingText?: ReactNode
  /**
   * How loading is shown. Exactly one indicator, always in the leading-icon slot:
   * - "spinner" (default): a spinner replaces the leading icon (or takes the reserved slot when there is none).
   * - "icon": the button's own icon rotates in place (Refresh / Sync controls). No extra spinner.
   */
  loadingIndicator?: "spinner" | "icon"
  children?: ReactNode
}
const LAYER = "inline-flex items-center justify-center gap-1.5 [grid-area:1/1]"
/**
 * Rotating-icon controls (Refresh / Sync / Check now) turn once per 500 ms, and a click always shows at least one full
 * turn. A cached refresh can finish in a few milliseconds; without this the icon would twitch and look like nothing
 * happened. Visual only: the request, the data and the caller's own loading flag are never delayed.
 */
const ICON_TURN_MS = 500
/** Never spin on after this if no animation runs (reduced motion, hidden element). */
const ICON_TAIL_MAX_MS = 2_000
/**
 * AMONIX product action button.
 * Prefer this over raw `<button className="h-12 rounded-full…">` for normal CTAs.
 * Segmented controls and icon-only chrome use their own primitives.
 */
export function Button({
  variant = "primary",
  size = "md",
  fullWidth = false,
  loading,
  loadingText,
  loadingIndicator = "spinner",
  disabled,
  className,
  children,
  type = "button",
  onClick,
  ...props
}: AmonixButtonProps) {
  const spins = loading !== undefined && loadingIndicator === "icon"
  // A click on a rotating-icon control keeps the icon turning until the end of a full turn after loading has ended.
  const [tail, setTail] = useState(false)
  const tailTimer = useRef<number | null>(null)
  useEffect(() => () => {
    if (tailTimer.current != null) window.clearTimeout(tailTimer.current)
  }, [])
  const busy = loading === true || (spins && tail)
  let content: ReactNode = children
  if (spins) {
    // The existing icon rotates in place. Same element, same slot, same size. No second spinner.
    content = (
      <span
        className={cn("inline-flex items-center justify-center gap-1.5", busy && "[&>svg]:motion-safe:animate-[spin_500ms_linear_infinite]")}
        onAnimationIteration={() => {
          // Stop only on a turn boundary, so the icon comes to rest upright instead of snapping back.
          if (loading !== true) setTail(false)
        }}
      >
        {children}
      </span>
    )
  } else if (loading !== undefined) {
    // Idle and loading layers are stacked in one grid cell: the button is as wide as the wider of the two at all times.
    // The loading layer hides the original leading icon(s) and puts the spinner in that slot, so there is never spinner + icon.
    content = (
      <span className="inline-grid items-center justify-items-center">
        <span className={cn(LAYER, busy && "invisible")} aria-hidden={busy || undefined}>
          {children}
        </span>
        <span className={cn(LAYER, "[&>svg:not([data-button-spinner])]:hidden", !busy && "invisible")} aria-hidden={!busy || undefined}>
          <LoaderCircle data-button-spinner="" className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          {loadingText ?? children}
        </span>
      </span>
    )
  }
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn(BUTTON_VARIANT[variant], BUTTON_SIZE[size], fullWidth && "w-full", className)}
      onClick={(event) => {
        if (spins) {
          setTail(true)
          if (tailTimer.current != null) window.clearTimeout(tailTimer.current)
          const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
          // Without animation there are no turn boundaries: hold the busy state for one turn, then always release.
          tailTimer.current = window.setTimeout(() => setTail(false), reduced ? ICON_TURN_MS : ICON_TAIL_MAX_MS)
        }
        onClick?.(event)
      }}
      {...props}
    >
      {content}
    </button>
  )
}
