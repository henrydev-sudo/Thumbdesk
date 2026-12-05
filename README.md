# ThumbDesk

DIGINOVATE's internal YouTube thumbnail design app. One window, four steps:
Resources → Design → Evaluate → Export. Read `CLAUDE.md` and `docs/` before changing code.

Status: phases 0–4 of `docs/06-build-plan.md` are built, and phase 5 is partly built. By default
**every agent is fake**: it returns plausible results after a delay (`FAKE_AGENT_DELAY_MS`).
Real agents are switched on one by one with `REAL_AGENTS` (see below). The A/B test's Take turns
method stays simulated and is labelled as such in the UI; so are the fake research agent's
scores of reference pictures. The YouTube
test is real: ThumbDesk prepares the images, you run Test & compare in YouTube Studio and type
the results in. ThumbDesk does not post
to the channel: Export makes images sized and compressed for YouTube, and you upload them in
YouTube Studio.

## Install on a Mac

One command installs ThumbDesk as an app and keeps it up to date. It installs what is missing
(Homebrew, Node 22, Git, Docker Desktop), puts ThumbDesk in the folder you name (default
`~/THUMBDESK`) and asks for no admin password of its own:

```bash
curl -fsSL https://raw.githubusercontent.com/henrydev-sudo/Thumbdesk/claude/compassionate-edison-3jiib4/scripts/setup-mac.sh -o /tmp/thumbdesk-setup.sh && bash /tmp/thumbdesk-setup.sh ~/THUMBDESK
```

After that:

- **Open:** the ThumbDesk icon in Applications (drag it to the Dock), or http://localhost:5280.
  The icon waits until the app answers and opens the browser.
- **AI for the agents:** ThumbDesk calls Claude Code in the background, signed in with the
  person's Claude account; no API key and no window to keep open. The installer installs
  Claude Code when it is missing and opens the sign-in once. The app bar shows the state
  ("AI ready", "AI not connected", …). See `docs/07-mcp-gateway.md`.
- **Runs in the background:** a launchd agent (`com.diginovate.thumbdesk`) starts ThumbDesk
  at login and restarts it if it stops. No Terminal window to keep open. It starts Docker
  Desktop when needed and waits for the install folder if that is on an external disk.
- **Updates itself:** every 5 minutes a second agent fetches the installed branch. When there
  are new commits it fast-forwards, installs libraries, builds, waits until no agent is
  working (20 minutes at most), restarts the app and shows a notification. An open page shows
  "ThumbDesk vừa được cập nhật" with a Reload button. It never updates over files changed by
  hand in the install folder or over local commits; it tells you instead. If the build
  fails, the old version keeps running.
- **External disks:** macOS does not let background programs read an external disk (or
  Desktop, Documents and Downloads) unless you allow it, and the service then fails with
  "Operation not permitted". The install command asks launchd to read the folder first. When
  it cannot, ThumbDesk is installed in your home folder under the same name instead, with
  `.env` and the projects' files copied over; the old folder is left as it is and the
  database in Docker stays the same.
- **Run the install command again** when the app shows an old version. It puts files edited
  in the install folder into a git stash so the new version installs, stops a ThumbDesk
  that still runs in a Terminal window (the earlier `pnpm dev` way), and prints the
  version it installed. It stops on local commits and on a port held by another program.
- **Version:** hover the ThumbDesk logo, or run `status` below.

```bash
bash ~/THUMBDESK/scripts/mac/thumbdesk.sh status      # version, service state, address
bash ~/THUMBDESK/scripts/mac/thumbdesk.sh restart
bash ~/THUMBDESK/scripts/mac/thumbdesk.sh uninstall   # removes the service and the icon, keeps the data
```

Logs are in `~/Library/Logs/ThumbDesk/` (`app.log`, `update.log`). The installed app runs
the built web app (`vite preview`) and the API without file watching. To develop with live
reload instead, run the setup script with `--foreground`, or follow "Run locally".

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
| research | Claude (vision) scores the topic standard's reference pictures, and one idea reference at a time with a note per criterion, on the same criteria | `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` |
| coach | Claude reads the project's record after an export (what you kept, discarded and edited, real scores, real A/B results) and proposes lessons; nothing is used until you keep it (`docs/02-ai-agents.md` §8) | `ANTHROPIC_API_KEY`, `CLAUDE_MODEL` |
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
- Idea references (a thumbnail the user uploads, or the one fetched from a YouTube link) are
  read by two agents on request: the idea agent writes what the picture does (hook,
  composition, text, colour, emotion, what to apply), and the research agent scores it on the
  project's rubric with a note per criterion. The agents that make the design get the user's
  note and that reading as words only, never the picture; only the critic sees the picture,
  as the bar the user chose.

Agents are not trained or fine-tuned. They improve only through what the app stores and
feeds back in: the topic standard (versioned), the channel identity, templates, idea
references, and lessons. A lesson is one sentence for one channel or one topic, proposed by
the Coach agent or written by the user; once kept it is appended to the prompts of the
design agents (brief, idea, layout, text, color). Scoring agents never read lessons, so
scores stay comparable.

Tests use stub providers (`src/test/real-agents.test.ts`); no test calls a model.

### Real agents without an API key: the AI gateway (MCP)

`.env.example` starts in this mode (`TEXT_PROVIDER=mcp-bridge`), with the Claude agents
switched on. Empty `REAL_AGENTS` to try the app with simulated agents only. The design is in
`docs/07-mcp-gateway.md`; in short:

- Each agent request waits in the gateway until an AI client reads it over MCP and answers.
  Tools: `wait_for_model_request`, `list_model_requests`, `get_model_request` (system text,
  pictures of the design, prompt and the answer's JSON Schema), `answer_model_request` (a
  wrong answer is refused with the reasons and the request keeps waiting).
- The API starts Claude Code by itself for each request (`claude -p`, headless, signed in
  with the user's Claude account, no built-in tools, only the two gateway tools). Nothing to
  open. `AI_WORKER=off` turns this off.
- The MCP endpoint is `POST /mcp` on the API; `.mcp.json` also registers a stdio server
  (`thumbdesk-model-bridge`) for a Claude session you open yourself in this repository.
- The gateway answers only on this machine, only to callers with `AI_GATEWAY_TOKEN` (when
  set; the Mac installer sets it), and refuses other sites' pages.
- With nothing connected a run fails after 45 seconds with a message that says so. The app
  bar shows the connection state, and a running agent can be stopped.

Answers count against the Claude account signed in on that machine. `TEXT_PROVIDER=claude-api`
with `ANTHROPIC_API_KEY` and `CLAUDE_MODEL` remains for a company API key.

### Cut-outs without an online service

On a Mac with macOS 14 or later the installer builds `scripts/mac/cutout.swift` into
`~/.thumbdesk/bin/thumbdesk-cutout`. It lifts the subject of a photo with Apple's Vision
framework (the same subject lifting as in Photos), on the machine, with no key. When the
program exists the cutout agent is real without any setting, and its masks are recorded as
"AI cut-out". A photo in which it finds no subject keeps a rough mask labelled "Simulated
cut-out". `FAL_KEY` uses fal.ai instead; a photo uploaded with a transparent background is
always used as it is ("Your cut-out").

### Topic standards

The Standards page (button in the top bar) keeps one scoring standard per topic: the same 8
criteria with the topic's own max points (adding up to 100) and guidance, and up to 24
reference pictures the user uploads, with channel, views and CTR when known. Saving the
criteria adds a version; versions never change. Card 3 of Resources picks the project's
topic. The critic scores designs on that topic's latest version, the research agent scores
its reference pictures on the same version, and Evaluate compares them per criterion. A
score made on another topic or version is out of date, and the API refuses to approve with
it. The approval threshold stays 75 for every topic.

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
- Design tools that draw: Shape adds a `shape` layer (arrow, frame, circle, box), Select
  area adds an adjustment layer limited to a rectangle, Color picker samples the drawn
  canvas. Each is a normal patch, so it is one history row with the user as the maker; the
  server renderer and the PSD writer draw the same layers (shapes as pixels, an area
  adjustment with a layer mask).
- Agents return proposals. The canvas shows a labelled preview; Keep or Discard is logged.
- The approval gate (score ≥ 75) is enforced by the API on approve; export is refused unless
  the approved version is still the current one.
- The PSD is built in the browser (ag-psd in a worker) and uploaded; the API checks it,
  writes the manifest and evidence files, and zips the package.
