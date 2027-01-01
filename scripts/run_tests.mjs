// Runs every tests/*.test.ts with Node's built-in runner (tsx resolves the "@/" alias).
// Deterministic: synthetic fixtures only, no network, no credentials, no database.
import { readdirSync } from "node:fs"
import { spawnSync } from "node:child_process"
const files = readdirSync("tests").filter((f) => f.endsWith(".test.ts")).sort().map((f) => `tests/${f}`)
if (files.length === 0) { console.error("No tests found."); process.exit(1) }
const run = spawnSync(process.execPath, ["--import", "tsx", "--test", ...files], { stdio: "inherit" })
process.exit(run.status ?? 1)
