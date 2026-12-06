# ThumbDesk — rules for AI coding tools

ThumbDesk is DIGINOVATE's internal YouTube thumbnail design app. One window, four steps:
Resources → Design → Evaluate → Export. A team of AI agents does most of the work; the
human gives the request and approves.

Read `docs/01-product-spec.md` before touching any screen and `docs/04-psd-export.md`
before touching export. `prototype/*.dc.html` is the visual and behavioral reference;
it is not production code and must not be copied as-is.

## Scope guard

Build exactly the four screens in the spec. Do NOT add: inbox, project list beyond a
simple "recent" menu, disputes, agent configuration screens, role/permission systems,
multi-tenant switching, template libraries, batch production. If a task seems to need
one of these, stop and ask.

Approved exceptions (Henry, 12/2026): the Standards page (`docs/01` §3a) and the Agents
page (`docs/01` §3b), one page that sets how each existing agent runs (real or simulated,
model, instructions, examples, its system prompts) and shows its lessons and runs. It configures the agents;
it does not add agents, roles or permissions.

Approved exception (Henry, 06/12/2026): the commercial edition in `docs/09-commercial-edition.md`:
platform admin, organisations (one per user, no switching), org owner creates staff accounts, and an
append-only credit ledger (1 credit = 1 USD, stored as integer millicredits). Build it only after the
P0/P1 fixes of `docs/08-audit-2026-12.md`. `@node-rs/argon2` is approved for password hashing.

## Stack (do not deviate)

React 18 + TypeScript (strict) + Vite + Tailwind + shadcn/ui + lucide-react on the
frontend; Node.js LTS + TypeScript + Fastify + PostgreSQL 16 + Drizzle ORM on the
backend; Zod schemas in `packages/shared` are the single source of truth for API shapes,
imported by both sides. Data fetching with TanStack Query.

Product-specific libraries (need Henry's approval before first install; see
`docs/06-build-plan.md`): `konva` + `react-konva` (editor canvas), `ag-psd` (PSD writer),
`sharp` (server-side image work), `archiver` (zip), `pdfkit` (PDF records).

Do not add any other dependency, framework or database.

## Repo shape

pnpm monorepo: `apps/web` (React SPA), `apps/api` (Fastify), `packages/shared`
(Zod schemas, inferred types, constants).

- `apps/web/src/routes/<screen>/` holds `<Screen>Page.tsx` (layout and wiring),
  presentational components, and `use<Data>.ts` hooks. Screens: `resources`, `design`,
  `evaluate`, `export`.
- `apps/api/src/modules/<domain>/` holds `<domain>.routes.ts` (HTTP only),
  `<domain>.service.ts` (logic only), `<domain>.queries.ts` (Drizzle only).
- A component used by one screen lives in that screen's folder. Promote to
  `components/` at the second consumer.

Day one: `env.ts` validated with Zod, `AppError` plus error-mapping plugin, request
logging, first migration WITH audit fields, `.env.example` committed.

## Code rules

- English for all identifiers, comments and commits. Vietnamese appears only in UI helper
  strings.
- TypeScript strict. No `any`, no `@ts-ignore`.
- Validate every API input with Zod at the route boundary.
- Errors: throw `AppError(code, message, details?)`; the API returns
  `{ error: { code, message } }`. Success returns `{ data }`. No stack traces to clients.
- Naming: camelCase variables and functions, PascalCase components and types, kebab-case
  files, snake_case database with plural tables. Booleans read as questions (`isVisible`).
- Every table: `id` (uuid v7), `created_at`, `updated_at` (timestamptz, UTC),
  `updated_by` (user id or `'system'`), and `deleted_at` on anything user-removable.
- Dates in UTC in the database, ISO 8601 on the wire, local time only at render.
- No secrets in code. Named exports only.
- Every list renders four states: loading (skeleton rows), empty (one sentence and one
  action), error (cause and retry), partial.

## Trust rules (non-negotiable)

1. **Originals are immutable.** An uploaded source image is stored once with its sha256
   and upload time, and is never overwritten. Edits produce new files.
2. **The edit history is append-only.** `design_events` rows are never updated or deleted.
   Each row stores the hash of the previous row.
3. **Provenance is never relabeled.** Every layer and every event records who made it:
   `user_photo`, `user` or `agent`. No code path may change `agent` to `user`. An agent
   change that the user keeps is recorded as "agent, approved by user".
4. **Agents propose, humans decide.** An agent never writes to the design document
   directly. It returns a proposal; the user keeps or discards it; both decisions are
   logged.
5. **The approval gate is real.** A design scoring under 75 of 100 cannot be approved for
   export. Enforce this in the API, not only in the UI.

## UI rules

- Dark mode only for v1. Tokens in `docs/05-design-tokens.md`. Accent `#E040C8`, text on
  the accent `#0F1419`.
- Exactly one accent-filled button per screen. Everything else is outline or ghost.
- UI labels in English, sentence case. Helper text in Vietnamese, addressing the user as
  "bạn", no exclamation marks.
- Status is a dot plus a text label, never color alone.
- The area around the canvas is neutral grey `#222222` so colors are judged correctly.
- Buttons say what happens: "Export 7 files · 39.3 MB", not "Submit".

## Git

Branches `feat/<slug>`, `fix/<slug>`, `chore/<slug>` off `main`. Conventional Commits.
One logical change per commit. PR description: what, why, how tested, migrations.
