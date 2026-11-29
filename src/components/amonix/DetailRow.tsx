import type { ReactNode } from "react"
import { MetricValue, type MetricTone } from "@/components/amonix/MetricValue"
import { cn } from "@/lib/utils"

export function DetailRow({
  label,
  value,
  hint,
  tone,
  className,
  divide = true,
  labelClassName,
  valueClassName,
  nowrapValue = false,
}: {
  label: ReactNode
  value: ReactNode
  hint?: ReactNode
  /** When set, value uses shared financial MetricValue styling. */
  tone?: MetricTone
  className?: string
  divide?: boolean
  /** Opt-in text treatment for the label (default: the muted label used across the app). */
  labelClassName?: string
  /** Opt-in weight for a plain value (default: font-medium). */
  valueClassName?: string
  /**
   * Opt-in for money: a string value stays on one line (an amount and its unit never split) with aligned digits, and the label
   * wraps instead when space is short. A composed value (several amounts) may wrap only between its own nowrap units, within
   * 70% of the row. Default off: values may wrap as before.
   */
  nowrapValue?: boolean
}) {
  const single = typeof value === "string" || typeof value === "number"
  const shown = nowrapValue && single ? <span className="whitespace-nowrap">{value}</span> : value
  // One amount: it keeps its width and the label wraps. Several amounts: both sides share the room by their natural width,
  // so a long label and a long value each wrap a little (the value only between its own units), neither collapses.
  const valueLayout = !nowrapValue ? "min-w-0 break-all" : single ? "max-w-[70%] shrink-0 tabular-nums" : "min-w-0 flex-auto tabular-nums"
  const labelLayout = !nowrapValue ? "shrink-0" : single ? "min-w-0 flex-1" : "min-w-0 flex-auto"
  return (
    <div
      className={cn(
        "min-h-11 py-2",
        divide && "border-b border-amonix-border/70 last:border-b-0",
        className
      )}
    >
      <div className="flex min-h-7 items-center justify-between gap-4 text-sm">
        <span className={cn(labelLayout, labelClassName ?? "text-amonix-text-muted")}>{label}</span>
        {tone ? (
          <MetricValue tone={tone} className={cn("text-right text-sm", nowrapValue ? valueLayout : "min-w-0 max-w-[70%] break-all")}>
            {shown}
          </MetricValue>
        ) : (
          <span className={cn("text-right text-amonix-text", valueLayout, valueClassName ?? "font-medium")}>{shown}</span>
        )}
      </div>
      {hint ? <p className="mt-0.5 text-xs leading-4 text-amonix-text-muted">{hint}</p> : null}
    </div>
  )
}
