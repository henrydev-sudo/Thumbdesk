# ThumbDesk

DIGINOVATE's internal YouTube thumbnail design app. One window, four steps:
Resources → Design → Evaluate → Export. Read `CLAUDE.md` and `docs/` before changing code.

Status: phases 0–4 of `docs/06-build-plan.md` are built, and phase 5 is partly built. By default
**every agent is fake**: it returns plausible results after a delay (`FAKE_AGENT_DELAY_MS`).
Real agents are switched on one by one with `REAL_AGENTS` (see below). The A/B test's Take turns
method stays simulated and is labelled as such in the UI; so are the fake research agent's
sample benchmarks. The YouTube
test is real: ThumbDesk prepares the images, you run Test & compare in YouTube Studio and type
the results in. ThumbDesk does not post
to the channel: Export makes images sized and compressed for YouTube, and you upload them in
YouTube Studio.

## Run locally

Requires Node 22+, pnpm 10 (`corepack enable`), and PostgreSQL 16.

```bash
pnpm install
cp .env.example .env
docker compose up -d postgres   # or point DATABASE_URL at your own PostgreSQL 16
pnpm db:migrate
pnpm db:seed                    # demo project "barn-first-start" with three options
pnpm dev                        # API on :3001, web on :5280 (proxies /api to the API)
```

Open http://localhost:5280. Ports are `API_PORT` and `WEB_PORT` in `.env`; if a port is taken,
the server stops with an error instead of moving elsewhere. Sign-in is a single temporary user named by `DEV_USER_NAME`
(open decision #4 in `docs/06-build-plan.md`).

Checks:

```bash
pnpm typecheck
pnpm test            # API tests wipe and migrate TEST_DATABASE_URL
pnpm build
```

## Real agents (phase 5)

| Agent | Real implementation | Needs |
|---|---|---|
| brief, idea, layout, text, retouch, color, critic, chat router | Claude (text and vision) | `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` |
| cutout | fal.ai background removal (`FAL_CUTOUT_MODEL`); step-by-step setup in `docs/guide-fal-cutout.md`, check the key with `pnpm check:fal` | `FAL_KEY` |
| research | TubeIQ read through the MCP model bridge, thumbnails from YouTube's image host, scored by Claude | a Claude Code session with the TubeIQ tools; development only |
| test | YouTube test: real, run by you in YouTube Studio. Take turns: not yet, waits for the Google OAuth decision | — |

Turn them on in `.env`, e.g. `REAL_AGENTS=brief,critic,chat` or `REAL_AGENTS=all`. The API
refuses to start if a key or the model id it needs is missing; it logs which agents are still
simulated. Keep keys in the environment, never in the repository.

How a real agent works (`apps/api/src/modules/agents/<agent>/real.ts`):

- `prepare` runs outside the database transaction and calls the model. Vision agents see the
  design rendered on the server (`apps/api/src/lib/render/`, a twin of the browser renderer
  using the bundled fonts in `apps/api/assets/fonts/render/`) at full and at phone size.
- The model answers with structured data, never with a document. Code checks every value
  (layer ids exist and are unlocked, colours are hex, word limit from the brief, positions and
  sizes clamped) and builds the patch, which the user then keeps or discards.
- `run` writes inside the transaction and fails if the design changed while the model worked.
- Idea references reach models as the user's written notes only, never as pictures.

Tests use stub providers (`src/test/real-agents.test.ts`); no test calls a model.

### Trying the real agents without an API key: the MCP model bridge

`.env.example` starts in this mode, with the Claude agents switched on. Empty `REAL_AGENTS`
to try the app with fake agents only.

With `TEXT_PROVIDER=mcp-bridge` (development only) the API does not call the Claude API.
Each agent request waits in a queue until a Claude session answers it through the
ThumbDesk MCP server (`apps/api/src/mcp/model-bridge-server.ts`, registered in `.mcp.json`
as `thumbdesk-model-bridge`).

Run `pnpm dev`, then open Claude Code in this repository (it offers to enable the server from `.mcp.json`),
start an agent in the app, and ask Claude to answer the ThumbDesk requests. Its tools:
`wait_for_model_request`, `get_model_request` (system text, pictures of the design, prompt and
the answer's JSON Schema), `answer_model_request` (a wrong answer is refused with the reasons
and the request keeps waiting), `list_model_requests`. A request nobody answers within
`MODEL_BRIDGE_TIMEOUT_MS` fails the run. The answers come from whichever Claude session is
connected; this is for trying the agents, not for production.

### Real research through TubeIQ

TubeIQ has no API address for ThumbDesk yet, so with `research` in `REAL_AGENTS` the research
agent always asks through the model bridge, whatever `TEXT_PROVIDER` says. The Claude Code
session that answers must have the TubeIQ tools (`list_topics`, `list_videos`). It picks 6–8
videos in the same niche that beat their channel's usual views, and copies each video's id,
title, channel and view count, plus the view counts of the channel's recent videos.

Code then does the rest. It checks the ids and numbers and computes the "× views" figure
itself: views ÷ the median views of the channel's recent videos. It downloads each thumbnail
from `i.ytimg.com`, and has the model score the pictures on the same rubric as our designs,
without titles or numbers so the views cannot sway the score. TubeIQ has no CTR, so every
benchmark's real result is this views multiple. If fewer than 3 benchmarks come back, the
run fails and the old benchmarks stay. The API refuses `research` in production until
TubeIQ has an API address.

## Layout

| Path | What |
|---|---|
| `packages/shared` | Zod schemas, inferred types, constants; also the PSD layer plan shared by the export screen and the API manifest |
| `apps/api` | Fastify + Drizzle. `src/modules/<domain>/` with routes, service, queries. Agents in `src/modules/agents/<agent>/fake.ts` and `real.ts`; providers in `src/modules/agents/providers/` |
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
