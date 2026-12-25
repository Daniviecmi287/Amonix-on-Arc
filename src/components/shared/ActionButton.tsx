import Link from "next/link"
import type { LucideIcon } from "lucide-react"
import { ACTION_TILE, FOCUS } from "@/components/amonix/tokens"
import { cn } from "@/lib/utils"
import { FitLabel } from "@/components/shared/FitLabel"

export function ActionButton({
  href,
  onClick,
  icon: Icon,
  label,
  singleLine = false,
}: {
  href?: string
  onClick?: () => void
  icon: LucideIcon
  label: string
  /** Keep a long label (e.g. "Send / Receive", "Payment Request") on one line on narrow phones without shrinking other tiles. */
  singleLine?: boolean
}) {
  const className = cn(ACTION_TILE.root, FOCUS, singleLine && "max-sm:px-1")
  const body = (
    <>
      <div className={ACTION_TILE.iconWrap}>
        <Icon className={ACTION_TILE.icon} aria-hidden="true" />
      </div>
      {singleLine ? (
        <FitLabel text={label} className={cn(ACTION_TILE.label, ACTION_TILE.labelSingleLine)} />
      ) : (
        <span className={ACTION_TILE.label}>{label}</span>
      )}
    </>
  )
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {body}
      </button>
    )
  }
  return (
    <Link href={href ?? "/"} className={className}>
      {body}
    </Link>
  )
}
