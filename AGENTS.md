# Agent instructions

For a non-trivial task, start with `skills/rat-stack-mode`.

This file is the repo law for agents and contributors. Read `VISION.md` for intent and `.brain/spec.md` for the product spec before planning substantial work. `.brain/decisions.md` records every decision and what would reverse it; add an entry when you make one. `VISION.md` does not override this file.

Fonoteka is a child of [rat-stack](https://ratstack.sh). Upstream lives at the `upstream` git remote. The playbooks in `skills/` are upstream's; where they cite a path that Fonoteka cut (for example `packages/database`), read it with `git show upstream/main:<path>`.

## Stack contract

Workspace `package.json` files declare the pinned stack. Keep dependencies exact. Record drift in `.brain/decisions.md` instead of silently migrating.

- pnpm workspaces + Turborepo (`apps/*`, `packages/*`)
- Node `>=24.18.0` and pnpm `11.3.0`; do not replace pnpm with Bun or npm for installs
- Effect `4.2.1` and `@effect/platform-node` `4.2.1`; SQL through `effect/sql` with `@effect/sql-sqlite-node` (self-host) and `@effect/sql-sqlite-do` (cloud)
- XState `6.0.0-alpha.65` + `@xstate/effect` `0.1.0-alpha.7` for lifecycles: `createEffectActor`, declared `fromEffect` actors
- Alchemy `2.0.0-beta.88` for every cloud resource, declared in `apps/infra/alchemy.run.ts`, authenticated through Alchemy profiles, never env vars
- TypeScript `7.0.2` strict, patched by `@effect/tsgo` `0.51.1` in `prepare` so Effect diagnostics fail `tsc`. Escape hatch for a real boundary: `// @effect-diagnostics-next-line <rule>:off -- <reason>`
- `@effect/vitest` for every Effect test: `it.effect`, `it.layer`, `it.prop`; `Effect.run*` and `ManagedRuntime.make` in tests are a lint error
- Oxlint `1.88.0` + Ultracite + Oxfmt, the typed plugins in `scripts/oxlint-plugin-*.ts`, and the vendored anti-slop rules in `tools/oxlint/anti-slop/`
- Stylelint `18.2.0` for CSS (`stylelint.config.ts`): colours, radii, and font families come from tokens in `apps/web/src/app/styles/tokens.css` (D-64)
- varlock: declare every env var in `.env.schema`; run `pnpm env:check` after schema edits

The base Effect plugin owns diagnostic severity. Child tsconfigs may add exact `allowedUnstableApis` only for modules warned about in that scope.

## Packages

| Package | Path | Role |
| --- | --- | --- |
| `@fonoteka/capability` | `packages/capability` | `defineContract`, `implement`, and the `toCommand`, `toHttpApi`, `toToolkit` projections (from upstream); `defineHttpApi` and `implementHttpApi` split an HTTP API's definition from its handlers (D-53) |
| `@fonoteka/core` | `packages/core` | Fonoteka contracts, domain schemas, ports (`Vault`, `People`, `AudioArchive`, `Transcriber`, `Classifier`, `Summarizer`, `Corrector`, `TagSuggester`), handlers, the note-processing machine |
| `@fonoteka/vault` | `packages/vault` | `Vault` and `People` adapters on `effect/sql` + `@effect/sql-sqlite-node`: one SQLite file per workspace in an `RcMap`, migrations, Better Auth over Drizzle on the same connection (D-45), shared behaviour suite |
| `@fonoteka/audio` | `packages/audio` | `AudioArchive` adapter on the local file system: atomic writes, SHA-256, key validation |
| `@fonoteka/classify` | `packages/classify` | Jev System One adapter for the tag-only `Classifier` port |
| `@fonoteka/correct` | `packages/correct` | OpenAI-compatible adapter for the `Corrector` port; fixes misheard dictionary words after transcription (D-62) |
| `@fonoteka/suggest` | `packages/suggest` | OpenAI-compatible adapter for the `TagSuggester` port; proposes tags an admin accepts or dismisses (D-84) |
| `@fonoteka/summarize` | `packages/summarize` | OpenAI-compatible adapter for the independent `Summarizer` port; titles and summaries only |
| `@fonoteka/cli` | `apps/cli` | Self-host composition root: capability commands, `openapi`, `serve`, `mcp`; `src/self-host.ts` wires config, vault, archive, and workspace |
| `@fonoteka/web` | `apps/web` | Notes browser served at `/`: Effect UI views in `src/app/` (pages, settings tabs, the recorder), mounted by `src/client/mount.ts` (D-65). `src/client/` talks to `/browser` and `/api/auth` |
| `@fonoteka/infra` | `apps/infra` | Alchemy Stack for the cloud offering (empty until M4) |

Planned: Durable Object / R2 Layers inside `packages/vault` and `packages/audio`, and a Workers AI adapter. Each must pass the cartridge test in rat-stack's VISION: labeled, one line to push in, one line to pull out, owns its resources.

## Nouns

| Noun | Home | Runtime job |
| --- | --- | --- |
| Contract | `packages/core/src/contracts.ts` | Name, schemas, failure, annotations, approval, HTTP route. |
| Capability | `packages/core/src/<name>.ts` | Binds one contract to its handler with `implement`. |
| Port | `packages/core/src/<job>.ts` | A `Context.Service` named for an application job. No vendor types. (`Vault`, `People`, `AudioArchive`, `Transcriber`, `Classifier`, `Summarizer`, `Corrector`, `TagSuggester`) |
| Cartridge | `packages/<name>/src/` | Adapters for one port, with schema, migrations, and resources. |
| Machine | `packages/core/src/<name>-machine.ts` | One finite lifecycle. |
| Projection | `packages/capability/src/to-<surface>.ts` | Exposes capabilities on one surface. |
| Decision | `.brain/decisions.md` | One numbered entry per decision. |

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm install` | Install workspace dependencies |
| `pnpm vendor:agent-sources` | Shallow-clone Effect, effect-solutions, XState, Alchemy at the pinned refs |
| `pnpm check` | Lockfile, env schema, typecheck, lint, format |
| `pnpm fix` | Apply Oxfmt and safe Oxlint fixes |
| `pnpm test` | Build and run Vitest |
| `pnpm cli -- <args>` | Build and run the CLI |
| `pnpm cli -- serve --port 3000` | Serve REST, `/openapi.json`, and `/docs` |
| `pnpm cli -- mcp` | Serve MCP over stdio |
| `pnpm --filter @fonoteka/web dev` | Vite dev server for the browser; proxies `/browser` and `/api/auth` to a local `serve` on port 3000, or to the deployed server through Tailscale Serve when `FONOTEKA_WEB_URL` is set |
| `pnpm infra:plan` | Preview the Alchemy Stack diff |
| `pnpm turbo run check test build` | Required gate before claiming a change is ready |

## Fence

- Lefthook pre-commit runs `pnpm check` and `pnpm test`.
- Never use `git … --no-verify` or any hook bypass. `.claude/settings.json` and `.cursor/hooks.json` block it; policy lives in `scripts/vcs-command-policy.js`.
- If a hook fails, fix the failure. Do not disable the fence.

## Source-first Effect / XState / Alchemy work

Before writing Effect or XState code, read the installed `node_modules/effect/AGENTS.md` and the mirrors under `.agent_sources/github.com/` (`pnpm vendor:agent-sources`). Effect's own guide is `.agent_sources/github.com/Effect-TS/effect/LLMS.md`; runnable examples live in its `ai-docs/src/`. Do not trust remembered Effect 3 APIs.

## Source control

No pull requests: commit or merge straight to `main` (fast-forward where possible) and push `main` directly. Inspect status before editing. Stage only files changed for the task. Do not commit generated output, secrets, `data/`, or populated `.agent_sources/github.com/` trees. Never pass `--no-verify`.

## Project law

- One contract, every surface. No route, tool, or command bypasses a capability; the exception is Better Auth's own `/api/auth/*` protocol (sign-in, sign-out, session), mounted by `surfaces.ts` (D-45). Admin capabilities are approval-gated. They run on the CLI and on the browser projections, where the signed-in person's click is the approval: note and device management for everyone on `/browser`, people and tags for admins on `/browser/admin` (D-33, D-47). Devices and MCP never get them.
- People and roles: every account belongs to one workspace and lives in its database. Notes captured by a person are private by default and shared by choice (D-55); a private note is readable only by its author, admins included (D-49). Admins manage people, tags, and every device; members manage their own devices (D-46). Visibility and ownership are checked in core, never only in the client.
- Schemas are the contract. Input, output, and failure are Effect `Schema`; OpenAPI and MCP schemas are derived.
- Capture first. Persist audio and device metadata before any processing. Never reject a capture because a derivation failed.
- Source facts and derived data stay apart. Derived rows carry their model and version. Write each fact once (`no-dual-writes`).
- Every read is bounded: a limit, a keyset cursor, and an index. Record query-plan evidence for new reads.
- Captures are idempotent by `idempotencyKey`.
- Ports name jobs and take a `WorkspaceId` explicitly. Core never imports an adapter.
- Lifecycles are machines. Transitions are persisted before the next actor starts.
- Prefer property and model tests. Run the same store suite against every vendor Layer. Plant a bug before trusting a new property.
- Tautological and change-detector tests are harmful.
- Errors are part of the interface: name the failure, keep its context, say how to fix it.
- No comments in code (`no-comments/no-comments`). Tool directives with a `--` reason and one-line `SAFETY:` notes above type assertions are the exceptions.
- Pins stay exact.

## Architecture

- Dependency direction: `apps/*` → cartridges (`packages/vault`, …) → `packages/core` → `packages/capability` → Effect/XState. `rat-stack-boundaries/no-cross-layer-imports` and `no-core-adapters` enforce it.
- `packages/capability` is upstream code. Fonoteka changes it only through recorded decisions (first: D-4 raw audio bodies). Keep changes small so upstream fixes still merge.
- `apps/cli/src/surfaces.ts` is the only place projections are instantiated. `apps/cli/src/cli.ts` is the self-host composition root.
- Reference shapes: `packages/core/src/config-service.ts` (config), `packages/core/src/process-machine.ts` (lifecycle), `packages/core/src/processing-steps.ts` (service captured by actors).
- HTTP routes come from `http` on the contract. A route with `body` takes raw bytes; auth is the `deviceAuth` hook in `apps/cli/src/surfaces.ts`.
- Naming: a schema value is `FooSchema` and its type is `Foo` (the `no-redeclare` rule enforces it).
- Time-based tests need `it.live`; `it.effect` runs on a virtual clock.
- Run pnpm through `mise x pnpm@11.3.0 -- pnpm …` on this machine (see D-20).

## Boundaries and sign-off

- Safe by default: a capability with tests; an adapter behind an existing port; new or tighter tests and lint rules; docs and `.brain/` edits; removing a surface by the keep-or-cut skill.
- Needs owner sign-off: dependency versions; any edit that loosens `oxlint.config.ts`, `tsconfig.base.json` diagnostics, `lefthook.yml`, or `scripts/vcs-command-policy.js`; a new port in core; `pnpm infra:deploy` or `infra:destroy`; deleting `.agent_sources/` or `vendor/`.

## Releases

- Use Changesets for user-visible changes and select `@fonoteka/cli`, the self-host release unit. Internal workspace packages are not separately released.
- Behavior-preserving internal changes may use the explicit `skip changeset` PR label. Keep this exception narrow.
- Use `pnpm run version` to generate the changelog and synchronize versions. Run `pnpm check:version` before tagging `v<version>`.
- Follow `.changeset/README.md` for version PRs, Linux release artifacts, and publication.
