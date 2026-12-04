# ThumbDesk

DIGINOVATE's internal YouTube thumbnail design app. One window, four steps:
Resources → Design → Evaluate → Export. Read `CLAUDE.md` and `docs/` before changing code.

Status: phases 0–4 of `docs/06-build-plan.md` are built. **Every agent is fake**: it returns
plausible results after a delay (`FAKE_AGENT_DELAY_MS`). The A/B test and the channel upload
are simulated and labelled as such in the UI.

## Run locally

Requires Node 22+, pnpm 10 (`corepack enable`), and PostgreSQL 16.

```bash
pnpm install
cp .env.example .env
docker compose up -d postgres   # or point DATABASE_URL at your own PostgreSQL 16
pnpm db:migrate
pnpm db:seed                    # demo project "barn-first-start" with three options
pnpm dev                        # API on :3001, web on :5173 (proxies /api to the API)
```

Open http://localhost:5173. Sign-in is a single temporary user named by `DEV_USER_NAME`
(open decision #4 in `docs/06-build-plan.md`).

Checks:

```bash
pnpm typecheck
pnpm test            # API tests wipe and migrate TEST_DATABASE_URL
pnpm build
```

## Layout

| Path | What |
|---|---|
| `packages/shared` | Zod schemas, inferred types, constants; also the PSD layer plan shared by the export screen and the API manifest |
| `apps/api` | Fastify + Drizzle. `src/modules/<domain>/` with routes, service, queries. Fake agents in `src/modules/agents/<agent>/fake.ts` |
| `apps/web` | React SPA. `src/routes/<screen>/`, the shared Canvas2D renderer in `src/canvas/`, PSD writer in a Web Worker in `src/routes/export/` |
| `spikes/psd` | Phase 0 PSD spike (`pnpm --filter @thumbdesk/spike-psd start`, then `verify [file]`) |
| `prototype/` | Visual and behavioural reference only |

## How the pieces fit

- One renderer (`apps/web/src/canvas/render.ts`) draws the editor canvas, every preview,
  the exported `thumbnail.png`, and each layer's pixels in the PSD, so they cannot drift.
- Manual edits are queued in the browser and saved one at a time against the server's
  document version; each save appends one `design_events` row (hash-chained).
- Agents return proposals. The canvas shows a labelled preview; Keep or Discard is logged.
- The approval gate (score ≥ 75) is enforced by the API on approve; export is refused unless
  the approved version is still the current one.
- The PSD is built in the browser (ag-psd in a worker) and uploaded; the API checks it,
  writes the manifest and evidence files, and zips the package.
