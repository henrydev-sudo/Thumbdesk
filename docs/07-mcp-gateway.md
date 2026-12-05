# 07 · AI gateway: agents get their AI over MCP, with no API key

ThumbDesk's agents (brief, idea, layout, text, retouch, color, critic, chat) need a language
and vision model. The AI gateway lets them use the Claude account of the person at the Mac,
through Claude Code, instead of an API key the company would have to buy, store and rotate.

## 1. What the user sees

- Nothing to open. When an agent needs an answer, ThumbDesk calls Claude Code in the
  background and the agent continues, usually within 5 to 30 seconds.
- A dot plus a label in the app bar: **AI ready**, **AI working**, **AI starting**,
  **AI not connected** or **AI simulated**. A click shows who is answering and, when
  something is wrong, one Vietnamese sentence that says what to do.
- A **Stop** button while an agent works.
- When nothing can answer, the run fails after 45 seconds with a message that says so. It
  does not wait 15 minutes.

The one thing a person does, once per Mac: sign in to Claude Code with their Claude account.
The installer installs Claude Code when it is missing and opens the sign-in when needed.

## 2. How it works

```
 agent (API process)                AI gateway (API process)                 AI client
 ───────────────────                ────────────────────────                 ─────────
 provider.generate(request) ──────▶ queue: request waits
                                     │  worker starts Claude Code  ────────▶ claude -p (headless)
                                     │                                         │ MCP over HTTP
                                     │ ◀── get_model_request(id) ──────────────┤  POST /mcp
                                     │ ─── system text, pictures, prompt, ────▶│
                                     │     JSON Schema of the answer           │
                                     │ ◀── answer_model_request(id, answer) ───┘
                                     ▼  answer checked against the schema
 agent continues ◀────────────────  resolved (or refused, and the client corrects it)
```

- **Provider.** Agents only know `TextProvider.generate` (docs/02 §6). With
  `TEXT_PROVIDER=mcp-bridge` the provider puts the request in the gateway's queue and waits.
  Nothing else in the agents changes; the trust rules stay where they were (the model
  answers with structured data, code builds the proposal, the user keeps or discards it).
- **Queue** (`ai-gateway.service.ts`). In memory. Each request carries the project and run it
  belongs to, so stopping a run drops its requests. A restart fails the waiting runs, as it
  does for every interrupted run.
- **MCP endpoint** (`ai-gateway.mcp.ts`, `ai-gateway.routes.ts`). `POST /mcp` on the API:
  MCP Streamable HTTP with plain JSON answers, no server-sent stream (`GET /mcp` answers
  405). Hand-written JSON-RPC, no MCP library. Four tools:

  | Tool | What it does |
  |---|---|
  | `wait_for_model_request` | Waits until a request is open (or the timeout), then lists them. |
  | `list_model_requests` | Lists the open requests the caller may take. |
  | `get_model_request` | System text, pictures, prompt and the answer's JSON Schema. Reserves the request for the caller for 3 minutes. |
  | `answer_model_request` | Sends the answer. A wrong answer is refused with the reasons and the request keeps waiting. |

- **stdio server** (`apps/api/src/mcp/model-bridge-server.ts`, registered in `.mcp.json`).
  For clients that start MCP servers as programs. It answers the handshake itself and
  forwards every tool call to `POST /mcp`, so both transports share one implementation. It
  reads the port and the token from `.env`.

## 3. Who may connect

The gateway hands out design pictures and accepts answers that become proposals, so it is
closed to everything except programs on the same Mac that hold the token:

1. **This machine only.** The API listens on `localhost` (`API_HOST`), and the gateway
   refuses any caller whose address is not loopback.
2. **Token.** `AI_GATEWAY_TOKEN` in `.env`, sent as `Authorization: Bearer …`. Each install
   makes its own (`scripts/mac/thumbdesk.sh`). Without a token the gateway is open to local
   programs, which is accepted in development only: outside development `env.ts` refuses to
   start in `mcp-bridge` mode without it. The worker uses a second token that exists only in
   the API's memory and in a private file (mode 600) for the run it starts.
3. **Host and Origin checks.** A request whose `Host` is not localhost, or whose `Origin` is
   another site, is refused. This stops a web page open in the user's browser from reaching
   the gateway (DNS rebinding, cross-site requests).
4. **Leases.** The client that read a request holds it; another client neither sees nor
   answers it until the lease ends. Two clients never answer the same request.

The web app does not use these routes. It reads only `GET /api/ai-gateway/status`.

## 4. The unattended worker

`ai-gateway.worker.ts`. When a request waits and no session a person opened is listening,
the API starts one Claude Code run for that request:

```
claude -p "<read request <id> and answer it>" \
  --mcp-config <private file: http://127.0.0.1:<port>/mcp + worker token> --strict-mcp-config \
  --tools "" --allowedTools mcp__thumbdesk__get_model_request mcp__thumbdesk__answer_model_request \
  --permission-mode dontAsk --output-format json --no-session-persistence
```

- **Signed in as the user.** `ANTHROPIC_API_KEY` is removed from the run's environment, so
  the Claude account signed in on the Mac answers. No key is read, stored or sent by
  ThumbDesk.
- **Locked down.** No built-in tools (no files, no shell, no web), only the two gateway
  tools, only the gateway's MCP server, in an empty work folder. Request text and pictures
  are data from the app; the run cannot act on anything else.
- **One run per request.** Each starts with an empty context: requests cannot leak into each
  other and earlier pictures are not paid for again. At most two runs at a time.
- **Sign-in is checked first.** At start, and every minute while it fails, the worker runs
  `claude auth status`. Not signed in shows as **AI not connected** with the sentence that
  says to sign in, before any agent run is spent on it.
- **Failure.** A run that ends without an accepted answer is tried once more; then the agent
  run fails with the reason in Vietnamese (not signed in, usage limit reached, took too
  long). A run is stopped after `AI_WORKER_TIMEOUT_MS` (5 minutes).
- **A person's session goes first.** If a Claude session connected through `.mcp.json` is
  listening, it gets 15 seconds to take a request before the worker does.

Settings (`.env`): `AI_WORKER=auto|off`, `AI_WORKER_COMMAND` (path of `claude`; looked up in
`PATH`, `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin`, `/usr/local/bin` when empty),
`AI_WORKER_MODEL` (empty: the default of the Claude Code install), `AI_WORKER_TIMEOUT_MS`,
`AI_GATEWAY_CONNECT_GRACE_MS` (45 s), `MODEL_BRIDGE_TIMEOUT_MS` (15 min).

## 5. Connecting another AI client by hand

- **Claude Code, interactive.** Open Claude Code in the install folder (or run
  `scripts/mac/claude-bridge.command`), allow `thumbdesk-model-bridge`, and ask it to answer
  the ThumbDesk requests in a loop. Useful to watch what the agents ask.
- **Any MCP client that speaks Streamable HTTP.** URL `http://127.0.0.1:3001/mcp`, header
  `Authorization: Bearer <AI_GATEWAY_TOKEN from .env>`.
- **Any MCP client that starts programs (stdio).** Command
  `<install folder>/node_modules/.bin/tsx <install folder>/apps/api/src/mcp/model-bridge-server.ts`.
  Not tried with Claude Desktop yet.

## 6. Status and stopping

- `GET /api/ai-gateway/status` → `{ provider, state, waitingCount, clients, worker, lastAnswer }`
  (schema in `packages/shared/src/schemas/ai-gateway.ts`). `state` is `simulated` when no
  agent asks a model, `ready`, `working`, `waiting`, or `not_connected`.
- `POST /api/projects/:id/agent-runs/stop` stops the agent or team working in a project. The
  requests it waits on are dropped at once; other work ends at its next checkpoint. Nothing
  was written to the design yet (agents only propose), and the stop is written to the history.

## 7. Limits to know

- Answers come from the Claude account signed in on that Mac and count against that
  account's usage. Anthropic's documentation describes headless use (`claude -p`) with a
  subscription sign-in; it does not say whether running it from a background service for a
  team tool is covered by a given plan. Decide that with the plan's terms before rolling out
  widely. `TEXT_PROVIDER=claude-api` remains for a company API key.
- Each run starts Claude Code, so an answer takes a few seconds longer than a direct API call.
- Cut-outs are not a language model and do not go through the gateway. On a Mac they are made
  on the machine (`scripts/mac/cutout.swift`, macOS 14 or later); `FAL_KEY` uses fal.ai instead.
- The queue is in memory and per machine. This fits the current install (one person, one
  Mac); a shared server would need sign-in and a stored queue first.

## 8. Tests

`apps/api/src/test/ai-gateway.test.ts`: queue, schema refusal, fail-fast with nothing
connected, leases, stopping, the MCP handshake and a full round trip over HTTP, refusal
without the token or from another site or host name, and the worker with a stand-in program
in place of Claude Code (success, not signed in, sign-in check, off, not installed). The Mac job
(`scripts/mac/test-install.sh`) checks on real macOS that the install makes a token, that
the gateway refuses callers without it, that Claude Code gets installed, that the background
service finds it, and that the stdio server reaches the gateway.
