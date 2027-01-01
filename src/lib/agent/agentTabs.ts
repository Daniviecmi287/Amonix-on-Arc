/**
 * Agent top-level tabs as navigation state. The URL (`/app/agent?tab=live`) is the source of truth, so a tab survives a reload,
 * a copied link opens it, and browser Back / Forward follow tab changes. Pure: no routing, no storage.
 */
export const AGENT_TABS = ["overview", "strategies", "live", "activity"] as const
export type AgentTab = (typeof AGENT_TABS)[number]
export const DEFAULT_AGENT_TAB: AgentTab = "overview"
/** The query parameter that carries the tab. */
export const AGENT_TAB_PARAM = "tab"

const isAgentTab = (value: string): value is AgentTab => (AGENT_TABS as readonly string[]).includes(value)

/** The tab a URL asks for. Absent → `fallback` (Overview). Unknown or malformed → Overview, never an error. */
export function parseAgentTab(value: string | null | undefined, fallback: AgentTab = DEFAULT_AGENT_TAB): AgentTab {
  if (value == null || value === "") return fallback
  const normalized = value.trim().toLowerCase()
  return isAgentTab(normalized) ? normalized : DEFAULT_AGENT_TAB
}

/** The same page with `tab` set, keeping every other parameter (e.g. development `?preview=`). */
export function agentTabHref(pathname: string, search: string, tab: AgentTab): string {
  const params = new URLSearchParams(search)
  params.set(AGENT_TAB_PARAM, tab)
  return `${pathname}?${params.toString()}`
}
