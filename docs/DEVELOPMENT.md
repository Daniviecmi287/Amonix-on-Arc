# Development

Requirements: Node.js 20+ and npm. No credentials are needed.

```bash
npm ci
npm run dev          # simulated demo on http://127.0.0.1:3010
npm run typecheck    # tsc --noEmit
npm test             # node:test through tsx, tests/*.test.ts
npm run build
```

- Path alias `@/` maps to `src/`.
- Tests use synthetic data. They do not call the network, a wallet, a database or Circle.
- Do not commit `.env*` files. The public `.gitignore` blocks them and no `.env.example` is needed because the demo reads no environment variables.
- Files in `src/lib/` and most of `src/components/` are synchronized from the private repository. Edit them there; direct edits are detected and fail the next sync.

Layout: `src/lib/<module>` (logic), `src/components/` (UI kit), `src/app/demo/` (simulated app), `tests/`, `docs/`, `scripts/` (sync and test tooling).
