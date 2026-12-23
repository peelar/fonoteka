# Decision log

Each entry records one decision, the rule that drove it, and what would reverse it. Newest last. Status is `accepted`, `proposed` (needs a spike or owner input), or `superseded by D-n`.

## D-1 Build on a vendored rat-stack clone

- Status: accepted (2026-10-14)
- Decision: clone `joelhooks/rat-stack`, keep its history, rename the remote to `upstream`, and cut what murmur does not use. Do not hand-scaffold.
- Why: the fence (oxlint plugins, anti-slop rules, `@effect/tsgo` diagnostics, lefthook, agent hooks) is most of the value and cannot be reproduced faithfully by hand.
- Kept: `packages/capability` (contract, implement, CLI/HTTP/MCP projections), `packages/core` (reference slice), `apps/cli`, `apps/infra`, `scripts/` lint plugins, `tools/oxlint/anti-slop`, the playbooks in `skills/`.
- Cut: `apps/site`, `apps/web` (Foldkit), `packages/{auth,database,deploy,check-harness,events,flags,intake-live,learn,lore,subscriber-delivery,code-snippets,devtools}`, code mode, RPC projections, the Pi harness, the publish workflow, rat-stack's `.brain/` content.
- Reverse when: never wholesale; pull individual upstream fixes with `git fetch upstream`.

## D-2 Toolchain is rat-stack's floor

- Status: accepted
- pnpm `11.3.0` workspaces + Turborepo, Node `>=24.18`, TypeScript 7 + `@effect/tsgo`, Effect `4.0.0`, XState `6.0.0-alpha.65` + `@xstate/effect`, Alchemy `2.0.0-beta.83`, Oxlint/Ultracite/Oxfmt, Vitest + `@effect/vitest`, varlock. Exact pins.
- Rejected: Bun, Hono, oRPC, zod, Vercel AI SDK, Drizzle in callers. Each one bypasses a rat-stack rule (install story, `no-hand-rolled-surface`, Schema-is-the-contract, `no-core-adapters`).

## D-3 One contract, every surface

- Status: accepted
- Every action is a capability: `defineContract` + `implement`, projected to HTTP (OpenAPI generated), MCP (stdio), and CLI. No hand-written routes or tools.
- HTTP is the device surface. MCP lets an agent read the vault. CLI is the operator surface.
- Admin actions (create workspace, issue and revoke device tokens) are approval-gated capabilities mounted only on the CLI, as rat-stack does with `setFlag`.

## D-4 Raw audio bodies are a capability projection feature

- Status: accepted, implemented (2026-10-14)
- As built: a contract's `http` route may declare `body: { field, contentType }` (that input field is the raw request body, the other fields become query parameters) and `response: { contentType }` (the output is raw bytes). The projection wraps the field in `HttpApiSchema.asUint8Array`, so contracts stay transport-neutral and core never imports `effect/http-api`. A first draft annotated the schema inside the contract; the `no-core-adapters` lint rule rejected it.
- Decision: extend `HttpRoute` in `packages/capability` with an optional raw body: one `Uint8Array` input field becomes the request body with a declared content type; the other input fields become query parameters. The HTTP projection builds it with `HttpApiSchema.asUint8Array`. MCP and CLI see the same field as base64 and a file path.
- Device call: `POST /notes?recordedAt=…&idempotencyKey=…` with `Content-Type: audio/wav` and the WAV bytes as the body.
- Why: an ESP32 should stream bytes, not base64 JSON. A hand-rolled route would break D-3.
- Rejected: two-step upload URL (two round trips, and the second step is still a non-capability route); base64 JSON (memory on the device).
- This is murmur's first deliberate change to an upstream rat-stack package. Record it in `PROVENANCE.md` when it lands.

## D-5 Capture first, shape later

- Status: accepted
- Persist the audio and the device metadata before any processing. A capture never fails because transcription, classification, or linking fails.
- Source facts (system of record): audio bytes, device id, device-reported `recordedAt`, server `receivedAt`, content type, byte length, SHA-256.
- Derived copies (rebuildable): transcript, title, tags, links, search index. Each carries the model and version that produced it. `reprocessNote` rebuilds them.
- Principles: `name-the-system-of-record`, `no-dual-writes`, `validate-before-durable-write`.

## D-6 Captures are idempotent by device key

- Status: accepted
- The device sends an `idempotencyKey` (UUID it generates once per recording). The workspace store keeps it unique. A replay returns the existing note with `duplicate: true` and writes nothing.
- Why: devices retry on flaky Wi-Fi. Principle `make-operations-idempotent`.

## D-7 One SQLite database per workspace, behind a job-shaped port

- Status: accepted
- Core owns the `Vault` port. Its operations take a `WorkspaceId` explicitly.
- `packages/vault` implements the port once against Effect's `SqlClient` (SQLite dialect) with `effect/sql` migrations. No Drizzle: Effect ships SQLite drivers for both runtimes we need.
- Self-host vendor: `@effect/sql-sqlite-node`, one file per workspace at `<dataDir>/workspaces/<id>/vault.sqlite`, opened lazily and kept in an `RcMap` with an idle timeout.
- Cloud vendor (M4): one Durable Object per workspace using `@effect/sql-sqlite-do`; the Worker-side `Vault` routes each call to the workspace's Durable Object. One writer per partition comes for free.
- Rejected: a workspace-scoped service provided per request through `LayerMap.get` (needs a request `Scope`, and `aroundHandlers` cannot remove a requirement at the type level); D1 per workspace (account database limits, no co-located compute).
- Reverse when: a workspace outgrows one SQLite file (not plausible for personal notes).

## D-8 No root database for self-hosting

- Status: accepted
- Self-host needs no cross-workspace registry. Workspaces are directories. Device tokens name their workspace (D-9).
- Cloud (M4) adds a root D1 database for people, workspace membership, and Better Auth sessions, reusing rat-stack's upstream `packages/database` and `packages/auth` cartridges.

## D-9 Device tokens carry their workspace

- Status: accepted
- Format: `mm1.<workspaceId>.<deviceId>.<secret>`. The server parses the token with Schema, opens that workspace, and compares SHA-256 of the secret with the stored hash in its `devices` table.
- The CLI mints tokens (`issueDeviceToken`, approval-gated). The secret is shown once.
- Why: no root database on self-host (D-8), and the same token routes to a Durable Object in the cloud.

## D-10 Transcription goes through one OpenAI-compatible adapter first

- Status: accepted
- Core owns the `Transcriber` port. The first adapter calls an OpenAI-compatible `/v1/audio/transcriptions` endpoint through Effect `HttpClient`, with status checks and Schema decoding at the adapter boundary.
- One adapter covers hosted APIs (OpenAI, Groq) and self-hosted servers (faster-whisper / speaches, whisper.cpp server). The URL, key, and model are config.
- Cloud (M4) adds a Workers AI adapter.

## D-11 Audio format is fixed on the device

- Status: accepted
- v1 accepts `audio/wav`, 16 kHz, mono, 16-bit PCM. Other content types fail as `UnsupportedAudio` at the boundary.
- Why: no transcoding on the server (no ffmpeg in Workers). Opus can come later if the transcriber accepts it directly.

## D-12 Processing is a lifecycle machine with persisted state

- Status: accepted, implemented without retries (2026-10-14)
- As built: `transcribing → classifying → finishing → ready | failed` in `packages/core/src/process-machine.ts` with `fromEffect` actors over a `ProcessingSteps` service. Each step writes its state row to the workspace database before it starts. A bounded in-process queue (`NoteProcessor`) runs one note at a time. `serve` re-enqueues up to 100 unfinished notes at boot (a boot-time scan, not a request path). Not built: `retrying`, `linking`, automatic backoff.
- Original design: `captured → transcribing → classifying → linking → ready`, with `retrying` and a terminal `failed`. XState owns the states; `fromEffect` actors call `Transcriber`, `Classifier`, and `Vault`.
- The workspace store records each transition (an execution receipt). On boot, the server resumes every note not in `ready` or `failed`, with bounded concurrency.
- Cloud (M4): a Durable Object alarm drives the same machine.

## D-13 Classification is an OpenAI-compatible HTTP adapter behind a port

- Status: accepted, implemented; supersedes the `effect/ai` plan (2026-10-14)
- Core owns the `Classifier` port (title, summary, tags). `packages/classify` posts a chat completion with `response_format: json_object` through Effect `HttpClient`, checks the status, and decodes the verdict with Schema. Ollama, Groq, and OpenAI all work by URL.
- Why not `effect/ai`: it needs an extra provider package and unstable APIs for one JSON call. Reverse when structured output across providers becomes a real need.
- Tags are normalised in core (`normalizeTags`: lowercase slugs, at most 8, deduplicated), so the adapter stays dumb.

## D-14 Links are derived at write time; reads stay bounded

- Status: search implemented; links not built (2026-10-14)
- As built: FTS5 (`porter unicode61`) over title, summary, transcript, and tags, reindexed inside the same transaction as each derivation write. Queries are reduced to quoted words, the last as a prefix, so user input cannot inject FTS syntax. There is one derivation row per note (a reprocess overwrites), not the history the spec first described.
- Not built: similarity and shared-tag edges, `noteNeighbors`.
- Edges: shared tag, and semantic similarity. Similar-note edges are computed when a note reaches `linking` and stored with a bounded neighbour count. Reads never scan the whole vault.
- Full-text search uses SQLite FTS5. Check FTS5 support in Durable Object SQLite before M4.
- Principle: `bound-every-read`. Measure before choosing the neighbour count; until then it is a labelled guess.

## D-15 Obsidian is an export, not a store

- Status: accepted (later)
- A capability renders the vault as Markdown files with `[[links]]` and audio attachments. The database stays the system of record.

## D-16 Self-host binds beyond localhost

- Status: accepted, implemented (2026-10-14): `serve --host`, default `127.0.0.1`; every HTTP route needs a device token; the Docker image serves on `0.0.0.0`. MCP (stdio) and the CLI are operator surfaces and run as the configured workspace without a token.
- rat-stack binds `serve` to `127.0.0.1` and requires sign-off to widen it. murmur's product is a LAN server for devices, so `serve` takes `--host`. Every HTTP capability except health requires a device token once auth lands (M1). Until then `serve` stays on localhost.
- Put TLS in front with a reverse proxy (Caddy) on self-host. The ESP32 client must pin or trust that certificate.

## D-17 pnpm version drift on this machine

- Status: superseded by D-20
- The repo pins pnpm `11.3.0`. This machine runs `11.25.0`, and npm registry DNS is blocked locally, so pnpm cannot fetch the pinned version. Run installs with `--pm-on-fail=warn` until the registry is reachable; then run `pnpm install` with the pinned version and commit the lockfile it writes.

## D-18 Admin capabilities exist only on the CLI

- Status: accepted, implemented
- `issueDeviceToken`, `revokeDevice`, and `listDevices` are approval-gated capabilities mounted on the CLI only (`--yes` skips the prompt). The HTTP and MCP surfaces project `noteCapabilities` alone, so a leaked device token cannot mint tokens. Same pattern as upstream's `setFlag`.

## D-19 Upstream lint rules for removed features are deleted

- Status: accepted (2026-10-14)
- Removed with their tests and config entries: `no-devtools-in-production`, `no-code-snippets-in-runtime`, `flag-removal-date`, `learn-snippet-idiom`, `audited-content-regex`. Each guarded code murmur no longer has. The remaining fence is untouched. This is the keep-or-cut rule, not a loosening.

## D-20 Toolchain on this machine

- Status: accepted; supersedes D-17
- npm failed intermittently because the DHCP-assigned first DNS server (`192.168.0.78`) is dead; the router resolves fine. Run the pinned pnpm with `mise x pnpm@11.3.0 -- pnpm …`; nested pnpm calls from Turborepo reject any other version.

## D-21 Prepare the source repository for publication

- Status: accepted (2026-10-14)
- Decision: keep upstream history and license notices, remove the inherited CAFE submission templates, and replace CI’s removed `sources:fetch` command with environment-schema validation. Exclude local environment files from Git and Docker contexts while retaining `.env.schema`.
- Why: publication should expose murmur’s supported workflow, preserve attribution, and omit local credentials and vault data. Public documentation distinguishes built features from planned work.
- Reverse when: a murmur-specific submission workflow or a test requiring fetched source objects is introduced.

## D-27 Version the self-host application with Changesets

- Status: accepted, requested by owner (2026-10-20).
- Decision: reuse Pinch's Changesets PR check, explicit `skip changeset` label for behavior-preserving internal work, version PR, and tag-triggered GitHub release pattern. Pin `@changesets/cli` at `2.31.1`, matching Pinch; existing stack pins stay unchanged.
- `@murmur/cli/package.json` is the release version authority. Changesets versions this private application; the other private workspace packages remain implementation details. The version command synchronizes the root manifest and the CLI version constant, and checks reject drift before release.
- Feature PRs carry application changesets. Changesets produces the CLI changelog and version PR. A matching `v<version>` tag builds a Linux x64 self-host archive with production dependencies and SHA-256 checksum; no npm publication or cloud deployment is introduced.
- GitHub releases start as drafts for artifact inspection before publication. The Linux package needs Node 24.18.0 or newer and is built on Ubuntu 24.04. Native SQLite dependencies make it specific to Linux x64.
- Reverse when: independently distributed workspace packages, another supported platform, or a container registry becomes a release requirement.

## D-28 Refresh installed workspace metadata after versioning

- Status: accepted (2026-10-20).
- Decision: run a full pnpm install after Changesets updates manifests, before the version automation commits. Keep `verifyDepsBeforeRun: error` and every hook enabled.
- Why: a lockfile-only install leaves pnpm 11's installed workspace metadata stale. The first automated version commit correctly failed both hooks with `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`.
- Reverse when: the pinned pnpm version proves it refreshes installed metadata during a lockfile-only install.

## D-22 Self-host transcription beside the backend

- Status: accepted (2026-10-20)
- Decision: use Speaches with multilingual faster-whisper on CPU through the existing OpenAI-compatible adapter. Keep its endpoint private to the deployment; devices upload audio through Murmur's authenticated capture capability.
- Source facts remain in Murmur's audio archive and workspace SQLite database. Whisper models are a disposable download cache. Only Murmur writes vault records.
- Classification stays disabled for the initial device deployment. Transcription alone can complete a note; titles, summaries, and tags require a separate configured classifier.
- The self-host guest joins Tailscale as its own `murmur` node for operator access. LAN access remains available for the ESP32; tailnet access does not require a Proxmox SSH tunnel.
- Why: the initial self-host machine has an Intel N100 and no NVIDIA GPU. Validate latency with speech on that machine before choosing a larger model or changing the adapter's three-minute timeout.
- Reverse when: measured transcription quality or latency requires another model, accelerator, or compatible service. No core port or application dependency changes are required.

## D-25 Use System One decisions for a configured tag taxonomy

- Status: accepted, requested by owner (2026-10-20); extends D-13.
- Decision: add a Jev adapter in `packages/classify` behind the existing `Classifier` port. Use TypeSafe's documented bearer-authenticated `POST /v1/systemone` protocol, not chat completions. No SDK or dependency changes are needed.
- The operator owns tag names and descriptions in `MURMUR_JEV_TAGS`, loaded at startup. One independent Noul question per tag permits multiple matches or no match. Names must produce distinct nonempty normalized slugs. Select probabilities strictly above the configurable threshold (default 0.5), highest first, retaining the existing eight-tag limit. This threshold is an initial equal-cost decision policy, not a measured accuracy guarantee.
- Jev does not generate strings. Alone it supplies tags with empty title and summary. When the existing text classifier is configured, retain its title and summary and replace its generated tags. Either provider failing uses the existing failed-processing receipt; source audio and the stored transcript survive.
- SQLite remains authoritative for derived classifications; ProcessingSteps is the writer. Save the resolved Jev model from the response and adapter version `jev-tags-v1`; combined classifications identify both providers. Configuration changes affect future processing, not stored notes. Taxonomy snapshots and probabilities are not persisted by the existing port; historical taxonomy reconstruction would require an explicit schema change.
- Keep the existing classifier's two-minute request timeout for this first adapter. No new retry, concurrency, or performance limits are introduced. Measure provider behavior before changing this policy.
- Sources: https://docs.typesafe.ai/primitives/noul and https://api.typesafe.ai/openapi.json (checked 2026-10-20).
- Reverse when: a different decision protocol is needed, taxonomy editing needs a workspace capability, or evaluation calls for a different match policy. Keep vendor details outside core.

## D-23 Serve a small notes browser with the self-host backend

- Status: accepted, requested by owner (2026-10-20)
- Decision: serve static HTML, CSS, and browser JavaScript at `/` with the existing HTTP server. Browse and search notes, read transcripts, and play recordings through the existing authenticated capability projections.
- SQLite and the audio archive stay authoritative. The browser holds a view of one bounded page and the selected recording; capture support is extended by D-26.
- Token placement was superseded by D-24. Recordings use revocable object URLs for playback; tokens never appear in URLs or generated assets.
- Why: the operator needs a simple way to read and listen to captured notes on the deployed server. Native browser controls need no new framework, dependency, or build service. This supersedes the earlier no-web-UI scope in VISION.
- Reverse when: editing or a larger client warrants a separate application. Keep note access behind the same capability contracts.

## D-24 Keep the browser credential in the server environment

- Status: accepted, requested by owner (2026-10-20); supersedes D-23 browser session storage.
- Decision: `MURMUR_WEB_TOKEN` is sensitive server configuration. The browser sends no bearer token, has no token prompt, and clears the previous session-storage key on upgrade.
- Serve a separate read-only projection under `/browser`, using the same four read capabilities. Require an exact trusted proxy socket address (`MURMUR_WEB_PROXY_ADDRESS`) and a Tailscale Serve identity header before authenticating the configured token against the existing device store on every request. Missing configuration, absent identity, direct requests, and revoked tokens fail closed.
- Deployment: Tailscale Serve fronts port 3000 and forwards to guest loopback. The Docker bridge gateway is the trusted proxy peer. Direct LAN callers cannot impersonate the proxy by supplying identity or forwarding headers. Keep this path private; do not configure the proxy address as an external client address.
- Why: the operator wants the credential in environment variables, with access controlled by the existing tailnet rather than a browser-held secret. Original device APIs retain bearer authentication, and browser access cannot capture notes or manage devices.
- Reverse when: public or per-workspace browser access requires a separate user-session capability.

## D-26 Record and send notes from the browser

- Status: accepted, requested by owner (2026-10-20); extends D-23 and D-24.
- Decision: extend the server-authenticated browser projection with the existing captureNote capability. Native MediaRecorder owns microphone recording events; Web Audio converts its result to 16 kHz mono PCM WAV. No new dependency, port, durable lifecycle, or alternate writer is introduced.
- The browser retains one unsent recording in memory for preview, download, discard, or upload retry. Generate its capture key once; retries reuse it. Stop microphone tracks after recording and release playback URLs on discard or navigation. Unsent audio does not survive closing the page.
- Require HTTPS for microphone access. MURMUR_WEB_URL declares the canonical HTTPS address and redirects HTTP page visits. Browser writes additionally require a matching Origin. The trusted Tailscale proxy and server-held device credential still gate every browser request; the original bearer-authenticated device API is unchanged.
- SQLite and the audio archive become authoritative when captureNote acknowledges the upload. The existing server processing machine derives transcripts afterwards. The native recorder clock stops near the duration implied by the existing 32 MiB WAV limit; conversion also checks actual output size.
- Why: the website must be a recording client as well as a reader. Reusing captureNote preserves capture-first behavior, device attribution, and idempotency.
- Reverse when: offline drafts, background recording, or a separate client require durable browser storage or a larger application. Keep the same capture contract.

## D-27 Rebuild the notes browser on React, Vite, and Base UI

- Status: accepted, requested by owner (2026-10-21); supersedes D-23's "no framework, dependency, or build service".
- Decision: the browser client moves to its own package, `apps/web`, built by Vite 8.3.0 with React 19.3.1, React Router 8.5.0 (hash routes, so the server serves one page), TanStack Query 5.104.5, and our own components on `@base-ui/react` 1.9.0 styled with CSS Modules and tokens. Phosphor icons, `d3-scale`/`d3-time` for the timeline axis, and self-hosted Newsreader and Atkinson Hyperlegible Next fonts. All are devDependencies: Vite bundles them, so the CLI's production install carries only `apps/web/dist`.
- Look: calm and warm for families keeping moments, not a dashboard. Warm paper and dusk tokens with `light-dark()`, one clay accent, serif for words people spoke, no decorative copy. Plan: `.brain/web-ui-plan.md`.
- The CLI serves `dist/index.html` with `no-store` and hashed `/assets/*` as immutable. CSP adds `font-src 'self'` only; Base UI's inline style elements are disabled through `CSPProvider`.
- The page loads the whole vault in at most ten bounded 100-note pages and derives tag counts and related notes from it. The owner expects hundreds of notes a year. Reverse when a vault passes the cap: add server-side tag/date filters to `listNotes` and build `noteNeighbors` (D-14).
- Reverse when: the client shrinks back to read-only viewing, or a native app replaces it.

## D-28 Expose the configured taxonomy and store note duration

- Status: accepted (2026-10-21).
- `Classifier` gains `taxonomy`, the configured tags in order (name, description, normalized slug). Jev reports its `MURMUR_JEV_TAGS`; generated-tag classifiers report none. `listTaxonomy` projects it to every surface. The browser colours tags by configured position, so colours do not move as counts change; tags outside the taxonomy are neutral.
- `notes.duration_ms` is measured from the WAV header at capture (`wavDurationMs`), a property of the source audio written once with the capture. Unmeasurable audio stores null. Notes captured before migration `0004` keep null; the browser measures them when played. Reads also return the recording device's name.
- Reverse when: taxonomy editing becomes workspace data with its own colours, or captures accept formats without a readable header.

## D-29 Delete notes through an approval-gated admin capability

- Status: accepted, requested by owner (2026-10-21) to clear test recordings from the deployed vault.
- Decision: `deleteNote` is an admin capability, mounted only on the CLI and approval-gated like device management. `Vault.deleteNote` removes the capture row, its state receipts, transcript, classification, tags, and search entry in one transaction and returns the audio key; `AudioArchive.remove` then deletes the recording. Both are idempotent; a second call reports `deleted: false`.
- Order: rows first, then audio. If audio removal fails, the recording is an unreachable orphan rather than a note whose audio is missing. Devices and their tokens are untouched.
- A note deleted mid-processing makes the in-flight processor's next write fail; that note is gone either way.
- Reverse when: deletion must be recoverable (soft delete with a retention window) or exposed to devices.

## D-30 The text classifier files notes only under configured tags, and is off without them

- Status: accepted, requested by owner (2026-10-21); changes D-13 and extends D-25.
- Decision: the OpenAI-compatible classifier takes a tag list, `MURMUR_CLASSIFIER_TAGS` (name and description, the same schema as `MURMUR_JEV_TAGS`). Its prompt lists the tags and tells the model to choose only from them, none when none fit. The adapter then discards any returned tag that is not in the list, so the constraint holds regardless of the model. Each tag is normalized before matching, and the cap is applied after filtering so a valid tag is not lost behind invented ones. The configured list is also the classifier's `taxonomy`.
- Without tags the classifier is the disabled layer: new notes finish `ready` with their transcript and no title, summary, or tags. If `MURMUR_CLASSIFIER_URL` is set without tags, startup logs one warning that says how to fix it. A malformed tag list is a startup configuration error, never a silent off switch.
- Jev: when Jev is configured and `MURMUR_CLASSIFIER_TAGS` is unset, the text classifier uses the Jev tags, so existing Jev deployments keep their generated titles and summaries.
- Why: free-form tags drift (the first OpenRouter run produced `s32`, `serwer`, `projekt`), and a vault of families and moments needs a small tag set the owner chose. Without a list there is nothing to constrain the model to, so running it would only produce the tags the owner did not want.
- Reverse when: tags should be learned or suggested, in which case add a separate, labelled suggestion path rather than writing them as note tags.

## D-31 Choose the transcription language among the ones the owner speaks

- Status: accepted, requested by owner (2026-10-21) after a short English recording was saved as Polish text.
- Cause: Whisper detects the language before decoding. On a short clip it picked Polish for English speech (the clip said "Hello, hello. This is Adriano. I'm speaking from the office."), then wrote Polish text for it. The adapter sent no language, so nothing could correct the guess.
- Decision: `MURMUR_TRANSCRIBER_LANGUAGES` lists two-letter codes. None keeps provider detection. One is sent as the `language` hint. Several are each transcribed in turn with `verbose_json`, scored by the segment `avg_logprob` weighted by segment duration, and the highest score wins; ties go to the language listed first. The saved language is the chosen one. Requests are sequential, since the transcriber runs on a small CPU. Any failed request fails the transcription, and a provider that returns no confidence fails with a message that says to use one language or none.
- Evidence (measured on the homelab's Speaches, `faster-whisper-small`): the right language scored higher on all three clips, by 0.26 (the clip detection got wrong), 0.49, and 0.30 on a mean `avg_logprob` scale. Three clips is a small sample and the margin is a hypothesis to recheck on real notes, not a measured accuracy.
- Cost: processing time grows with the number of languages listed. Measured with two languages on 9 to 12 second clips: 12 to 14 seconds instead of 10 to 12. Expect closer to 2x on long notes.
- Checked end to end with the built adapter against the homelab Whisper: the 8.6 second English clip that detection called Polish is now transcribed in English, the English clip stays English, and the Polish clip stays Polish.
- Reverse when: a provider offers language detection restricted to a set of languages, or captures carry an explicit language chosen by the person recording, in which case use that and drop the comparison.

## D-32 Logs go to stderr for every command

- Status: accepted (2026-10-21), found while verifying D-30.
- Decision: `cli.ts` provides `Logger.LogToStderr` for the whole program, so a startup warning cannot break the JSON a command prints on stdout. `mcp` already did this for its protocol channel. A black-box test runs the built binary with a classifier URL and no tags and checks that stdout is valid JSON and stderr has the warning.
- Reverse when: a command's logs become part of its output contract.

## D-33 Delete notes from the browser

- Status: accepted, requested by owner (2026-10-21); makes one exception to the rule that admin capabilities are mounted only on the CLI.
- Decision: `deleteNote` has an HTTP route (`DELETE /notes/:noteId`) and is mounted on the browser projection only (`browserCapabilities`). The device API and MCP do not get it, and the CLI keeps it. The browser projection satisfies the capability's approval requirement itself, because the person's click through the confirmation dialog in the note page is the approval. The server still requires the same conditions as every browser write (D-24, D-26): the trusted proxy peer, a Tailscale identity, the server-held token, and a matching Origin.
- Tests: a browser request without an identity or from a foreign origin is refused; the same request from the app's origin deletes once and reports `deleted: false` on repeat; a device bearer token gets 404 for the same route; the device OpenAPI document has no delete path.
- Errors: declared failures reach the browser as HTTP 422 with the failure's `_tag`. The client turns known tags into plain messages (for example a note that is already gone) and does not retry any 4xx answer.
- Why: deleting test recordings needed SSH to the server. The owner wants to manage notes where they read them.
- Reverse when: the browser is shared with other people (add per-user authorization), or deletion must be undoable (soft delete with a retention window).

## D-34 Separate the product README from setup and contributor documentation

- Status: accepted, requested by owner (2026-10-21).
- Decision: follow Pinch's short product README format: purpose, practical benefits, a way to get started, and links. Keep installation, provider configuration, and operator instructions in `docs/self-hosting.md`. Keep builds, tests, repository layout, and upstream maintenance in `DEVELOPMENT.md`.
- Why: someone deciding whether to use Murmur should not need to read the development stack or repository rules first.
- Reverse when: installation becomes simple enough to fit directly in the README without burying the product introduction.

## D-35 Edit the workspace taxonomy in the browser

- Status: accepted, requested by owner (2026-10-21); supersedes the environment-owned taxonomy in D-28 and D-30. Reordering on the page was removed by D-84.
- Authority: each workspace's SQLite vault stores tag names, normalized slugs, descriptions, order, and colour. The existing Vault port owns getTaxonomy and setTaxonomy. No new port or provider is introduced. The browser query cache and unsaved draft are copies; only a successful setTaxonomy replaces the saved list.
- One setTaxonomy capability replaces the list atomically and idempotently. It is projected to the authenticated browser and local operator CLI; device HTTP and MCP only get listTaxonomy. Existing browser proxy identity, token, and same-origin write checks apply. The action is not destructive to notes and needs no separate approval.
- Migration 0005 creates taxonomy and taxonomy_by_position. Reads are ordered by position with LIMIT 24; the writer caps the whole table at 24 validated rows. SQLite EXPLAIN QUERY PLAN on the migrated QA vault: SCAN taxonomy USING INDEX taxonomy_by_position. No pagination is needed for the fixed-size configuration list.
- Names are limited to 32 characters, descriptions to 280, and the list to 24 entries. These are product constraints for a small hand-curated list, not measured provider limits. Names must produce distinct nonempty slugs. Writes validate before any replacement, and storage results are decoded. Existing slugs retain one of eight colours through reorder and description changes; additional tags reuse colours. Removed tags remain on historical notes and show neutral colours outside the current taxonomy.
- The Tags page adds, removes, and reorders rows, validates drafts, and saves or discards changes. Saved names are fixed in the UI: remove and add to change one. Removal affects future classification only. Saving an empty list disables classification. Both classifier adapters receive the same saved tag snapshot when processing starts, without a restart. Existing notes are not reprocessed. A classifier provider must still be configured.
- MURMUR_CLASSIFIER_TAGS and MURMUR_JEV_TAGS are no longer read. Upgrades start with an empty taxonomy; operators must recreate their list through Tags or setTaxonomy. There is no silent second authority or environment import.
- Verification: generated planning and save-history tests cover order and colour stability; SQLite tests cover reopen, workspace isolation, invalid replacements, and atomic replacement. Browser HTTP tests check write authentication and surface restrictions. Local Chrome exercised add, duplicate validation, reorder, save, and reload against the real SQLite vault. Deployed infrastructure is not changed by this decision.
- Reverse when: a taxonomy needs more than a small curated list, or shared ownership needs revision checks and per-user permissions. Add those to the same capability and vault authority.

## D-36 Remove the desktop tag timeline

- Status: accepted, requested by owner (2026-10-21) from a screenshot of the tag-lane chart.
- Decision: remove the desktop River chart, its layout helper, styles, and dedicated property test. Keep the notes list, tag filters, URL filters, and the existing phone weekly strip. Move the shared weekly counting helper into week-bins.ts so it no longer belongs to a deleted chart. No facts, stores, API contracts, or dependencies change.
- Why: the owner wants the notes list without the tag-lane overview above it. This supersedes the desktop timeline in D-27 and the original web UI plan.
- Reverse when: the owner asks for a time overview again; introduce one around a concrete navigation task.

## D-37 Declare recommended model defaults through Varlock

- Status: accepted, requested by owner (2026-10-21).
- Decision: keep configuration declarations, validation, and recommended model defaults in .env.schema; do not add a duplicate .env.example. Credentials and provider URLs belong in gitignored .env.local and reach the source CLI through varlock run. Provider URLs remain unset by default, preserving optional-provider startup. The existing direct-environment Config fallbacks use the same model defaults for deployments that supply exported variables.
- Defaults: typesafe/jev-1.14 for System One tag decisions, deepseek/deepseek-v4.1-flash for titles and summaries. The recommended endpoint for both is https://openrouter.ai/api/v1, configured locally. Direct TypeSafe accounts must override the Jev model to jev-latest. No router model is a default.
- Ownership: when Jev is enabled, its typed decisions determine final tags. The text adapter still returns tag candidates for standalone deployments, but the Jev adapter discards those candidates. The text model supplies title and summary only to the combined result. An unset Jev URL retains the existing standalone text-tag fallback.
- Why: setup instructions previously showed a generic text model without making the Jev/text split clear. One Varlock schema and an explicit two-provider setup prevent the temporary homelab routing configuration from becoming a recommended default.
- Verification: validate with pnpm env:check; exercise varlock run with temporary local settings and the actual SelfHostConfig; run the full repository gate. The homelab already uses these exact model IDs; no new deployment is required for its explicit settings.
- Reverse when: an owner-selected model or provider requires a different identifier; change the schema defaults, matching direct-environment fallbacks, and setup guide together.

## D-38 Separate tag classification and title/summary generation

- Status: accepted, requested by owner (2026-10-21); supersedes the combined Classifier role and standalone text-tag fallback in D-30 and D-37. The requested split authorizes the Summarizer port.
- Interfaces: Classifier.classify(transcript, taxonomy) returns only tags and model; Summarizer.summarize(transcript) returns only title, summary, and model. Jev in packages/classify implements the former. The moved OpenAI-compatible text adapter in packages/summarize implements the latter. Neither cartridge imports or calls the other. No dependency versions change.
- Composition: self-host.ts supplies each port independently. MURMUR_JEV_ENABLED defaults true; a Jev API key alone selects the default OpenRouter System One URL/model and enables classification. MURMUR_SUMMARIZER_ENABLED defaults false and requires its own key when true. Either switch suppresses all calls for that module while retaining credentials. MURMUR_CLASSIFIER_* is removed rather than silently enabling text from old settings.
- Runtime: the existing persisted classifying phase owns both optional calls. Only tag classification is gated by the taxonomy. Summaries can run with no taxonomy or disabled Jev. ProcessingSteps assembles enabled results and writes the existing classification once; model receipts identify exactly the modules that ran. Provider failures keep the existing failed-note policy and preserve capture/transcript. This does not promise independent failure recovery.
- Truth: the vault remains authoritative for captures, transcripts, taxonomy, and derivations. No new table, source copy, or read is added. The browser's Recording placeholder and truncated transcript title are computed views; they are never stored as generated text. Existing generated titles are retained.
- Verification: HTTP-backed pipeline tests exercise neither, Jev-only, summarizer-only, both, and empty-taxonomy cases, count each provider's calls, and reject text-model tag influence. Config tests cover key-only startup, independent toggles and keys, and legacy-setting rejection. Browser polling checks Recording becoming a word-truncated transcript title without LLM text. Deliberately bypassing the summarizer switch fails three combination tests; making the taxonomy gate suppress summaries fails two. After restoring both mutations, all 41 tasks in pnpm turbo run check test build passed. Varlock run with only a fake Jev key passed both default assertions and the real listTaxonomy CLI command.
- Reversibility: replace either adapter through its port, or disable its module with one Varlock setting. Revisit if title and summary generation need their own separate lifecycles or failures must persist partial derivations.

## D-39 Enable optional processing modules by key presence

- Status: accepted, requested by owner (2026-10-21); supersedes the explicit ENABLED settings in D-38.
- Decision: a nonblank MURMUR_JEV_API_KEY enables tag classification; a nonblank MURMUR_SUMMARIZER_API_KEY enables generated titles and summaries. Missing, empty, or whitespace-only keys disable their respective module. Remove both ENABLED variables from configuration and Varlock. Provider defaults and independent cartridges stay unchanged.
- Why: key presence already expresses whether a module should run. A second switch duplicates that choice.
- Verification: config tests cover missing, empty, whitespace-only, and independent keys. HTTP-backed pipeline tests supply or clear keys across all combinations and assert provider call counts. The title fallback remains Recording followed by the truncated transcript.
- Reverse when: an owner explicitly needs to retain a configured key while disabling its module.

## D-40 Share the list and detail page layout

- Status: accepted, requested by owner (2026-10-21).
- Decision: the Field and Detail views compose one CSS Module for page width, left alignment, and desktop content/sidebar columns. The list moves left to match the detail view; desktop tag filters occupy the right sidebar. On mobile, filters remain above the list.
- Why: opening a note should keep its content aligned with the list instead of shifting across the page. A shared layout keeps future spacing changes consistent.
- Data: this is a presentation change; the existing bounded vault query remains the source for notes and derived tag filters, with no new store or writer.
- Reverse when: browsing and reading need different page structures to support a concrete user task.

## D-41 Speech filtering is an explicit provider option

- Status: accepted (2026-10-21), fixing a measured false negative on an ESP32 recording.
- Evidence: the deployed Speaches VAD removed an entire 7.42-second recording in both configured languages, returning empty successful responses. Disabling VAD on the exact stored WAV recovered coherent English speech; English had higher segment confidence than Polish. An 80 Hz high-pass with VAD still enabled recovered only part of the sentence, so it was not a complete repair.
- Decision: `MURMUR_TRANSCRIBER_VAD_FILTER` is an optional boolean passed as `vad_filter` to a compatible provider. Unset sends no extension field and preserves provider defaults, including compatibility with providers that reject it. The homelab Speaches deployment sets false. Language scoring, source audio, and provider error handling are unchanged.
- Tradeoff: with filtering disabled the provider processes the entire recording rather than only detected speech. A seven-second digital-silence probe with filtering disabled produced the hallucinated word "You". This setting favors retaining speech over silence rejection; it is not a reliable silence detector. Amplifying the real recording with VAD enabled recovered more words but still cut the ending. VAD remains available for deployments where it improves results. Empty results remain valid completed results; the browser says no speech was recognized instead of implying processing is still pending.
- Reverse when: microphone conditioning or an improved detector demonstrably admits quiet spoken notes while reliably rejecting silence, or the provider offers a better documented per-request policy.

## D-42 Operators can reprocess a finished note in place

- Status: accepted (2026-10-21), needed to repair an existing empty transcription after changing speech-provider settings.
- Decision: `reprocessNote` is an approval-gated CLI capability. It accepts one note ID, requires a configured transcriber and a terminal ready/failed note, runs the existing processing machine to completion, and returns the updated note. Devices, MCP, and the browser do not receive this admin action.
- Ownership: the vault and archive keep the original capture, note ID, timestamps, capture key, and audio bytes. The existing processing steps write state receipts before provider work and replace the derivations using the existing store operations (D-14). No alternate writer, new port, query, or lifecycle is introduced; reads reuse indexed note-key lookups.
- The command waits for completion so a short-lived CLI cannot exit before queued work runs. A note already being processed is refused. Disabled transcription is refused before changing a note.
- Reverse when: reprocessing must be queued remotely, used concurrently by operators, or exposed in the browser; add the corresponding durable scheduling/claim boundary before widening the surface.

## D-43 Discover external captures while the notes page is open

- Status: accepted (2026-10-21), correcting ESP32 capture visibility.
- Evidence: the list query stopped polling when its loaded notes were all ready/failed. A regression test adds a device capture after that settled response and fails to discover it within 4.5 seconds. Window focus or a reload was required. The existing USB bridge separately measured 20480 bytes in 4.354 seconds (4703 bytes/s), implying about 50.49 seconds before submission for the original 237484-byte clip.
- Decision: keep the existing three-second visible-page poll for the vault regardless of the loaded note states. Background polling remains off through TanStack Query's default. The existing maximum of ten pages of one hundred indexed notes remains; no new read/store/port is added. Note-detail polling still stops on terminal states.
- Ownership: the server vault is authoritative; the browser query cache is a refetched copy, and captureNote remains the sole capture writer. A capture can appear while transcription is still running.
- Cost: a visible idle notes page now performs bounded read requests every three seconds, including its loaded pages. This repairs discovery without waiting for speech processing or relying on a local browser upload mutation.
- Reverse when: a measured need for server-pushed change notifications justifies replacing polling, preserving bounded catch-up reads.

## D-44 Keep deployed release links inside the package

- Status: accepted (2026-10-21), correcting a draft archive before publication.
- Evidence: pnpm 11.3.0 legacy deploy left node_modules/.pnpm/node_modules/@murmur/cli pointing outside the archive at the build runner checkout. The other workspace package links resolved within the package. Archive inspection found this before publishing v0.3.0.
- Decision: normalize the CLI's hoisted self-reference to the deployed package root and reject every remaining escaping or dangling symlink before CLI startup and archive creation. A packaging script owns this check; application code, dependencies, configuration, source captures and version numbers are unchanged.
- The already-built draft candidate can be repacked with this same script while preserving every application file byte. Its archive and checksum are replaced while the release remains a draft; the published tag is not rewritten.
- Reverse when: the pinned deployment tool no longer emits a checkout-relative self-link. Keep the containment check when removing the normalization.

## D-45 People sign in with Better Auth; their accounts live in the workspace database

- Status: accepted, requested by owner (2026-10-21); supersedes D-24 (Tailscale identity plus a server-held token) and D-8's plan to keep sessions in a cloud-only root database.
- Decision: each workspace's `vault.sqlite` also holds its people: Better Auth's `people`, `sessions`, `accounts`, and `verifications` tables, plus murmur's `invitations`. A person belongs to exactly one workspace. Self-host serves one workspace (`MURMUR_WORKSPACE`); a hosted offering would add a shared registry that maps a sign-in host or email to its workspace and routes to that workspace's database (a Durable Object per D-7), and needs no change to the per-workspace tables.
- Better Auth `1.6.2` and Drizzle `1.0.0-rc.5-ab785fc` (upstream rat-stack's pins) live in `packages/vault`. The Drizzle schema in `people-schema.ts` describes the auth tables. Better Auth reaches the database through Drizzle's `sqlite-proxy` driver, which runs every statement on the workspace's own Effect `SqliteClient`; murmur's people store uses Drizzle's `effect-sqlite-node` driver on the same client. One connection per workspace file means one writer, one transaction semaphore, and no `SQLITE_BUSY` stalls between two connections on one thread. Both drivers have Durable Object counterparts (`effect-sqlite-do`), so the cloud cartridge swaps the client, not the schema.
- Migrations stay in the Effect migrator (`0006_create_people`, after upstream's `0005_create_taxonomy`), so a workspace file has one ordered migration ledger. Drizzle is the query layer, not the migration tool. Better Auth's tests (sign-in with the accepted password, session lookup, removal) exercise the schema against the real tables, so a drift between `people-schema.ts` and the SQL fails a test.
- Public sign-up is off (`disableSignUp`). Accounts are created only by the `acceptInvitation` capability, which claims the invitation, checks the email, and writes the person and their credential in one transaction, hashing with Better Auth's own `hashPassword`. Better Auth answers `/api/auth/*` (sign-in, sign-out, get-session) directly: the one route family that does not come from a contract, because it is the identity provider's protocol rather than a murmur action. Its in-memory rate limit (3 sign-in attempts per 10 seconds per client address) stays on.
- The session secret is `MURMUR_AUTH_SECRET`, or, when unset, a random secret the server writes once to `<MURMUR_DATA_DIR>/auth-secret` (mode 0600). `MURMUR_WEB_URL` is Better Auth's base URL when set; otherwise each request's own address is used. Removed: `MURMUR_WEB_TOKEN`, `MURMUR_WEB_PROXY_ADDRESS`, and the Tailscale identity header. Tailscale Serve still provides HTTPS and the private network; it no longer vouches for who someone is.
- Why: self-hosters need accounts that work behind any proxy, and the owner wants more than one person on a vault. Keeping people beside their notes avoids a root database on self-host (D-8) and makes a workspace one portable file.
- Reverse when: one person needs to belong to several workspaces (move people into the shared registry and keep only membership per workspace), or a social or passkey sign-in method needs Better Auth plugins whose tables this schema lacks.

## D-46 Two roles: admins see everything, members see their own

- Status: superseded by D-49 for note reads (2026-10-21); device ownership, the operator, and the setup invitation still stand.
- Decision: `Role` is `admin` or `member`. `CurrentWorkspace` now names the caller: `{ id, deviceId, person, role }`. Notes and devices record an `owner_id` when created (the signed-in person, or the person who registered the device). Members read, search, delete, and revoke only what they own; admins act on everything. Listing and search filter in SQL (`notes_by_owner`, `devices_by_owner` indexes, keyset paging unchanged); single reads check ownership in core (`canSee`) and answer `NoteNotFound` rather than revealing a note exists.
- A device token acts as its owner, with the owner's current role. A device whose owner was removed stops authenticating. The CLI and MCP run as the operator (`person: null`, role `admin`); devices they mint have no owner and act as the operator, as before.
- The first account is an admin: while a workspace has no people, `serve` withdraws earlier setup invitations, mints a 24-hour admin invitation, and prints its link to stderr. Restarting replaces the link. Headless installs can run `murmur invitePerson --role admin` instead.
- Why: "admin is somebody who can see everything, invite people", and a shared household server should not show one person's voice memos to another by default.
- Reverse when: a workspace wants shared notes among members (add per-note sharing or a `shared` visibility rather than widening member reads).

## D-47 Browser projections: session, admin, and invitation

- Status: accepted (2026-10-21); extends D-33's exception and changes the "admin capabilities only on the CLI" law.
- Decision: `apps/cli/src/surfaces.ts` mounts three browser projections. `/browser` (any signed-in person): note capabilities, `deleteNote`, and the device capabilities, so people register their own recorders. `/browser/admin` (role `admin`, otherwise 403 `Forbidden`): `invitePerson`, `issuePasswordReset`, `listPeople`, `removePerson`, and `setTaxonomy`. Editing the workspace tags (D-35) moves here: the tags steer everyone's classification, so they are a workspace setting. Members still read them through `listTaxonomy`; the Tags link shows only for admins. `/browser/welcome` (no session): `acceptInvitation` only, with a caller that owns nothing. Every non-GET browser request still needs the app's Origin. The browser projections satisfy approval themselves: the person's click (and, for removal, a confirmation) is the approval, as D-33 decided for deletion. Devices and MCP get none of these.
- Device management contracts gained HTTP routes (`/devices`, `/devices/:deviceId`); people contracts have `/invitations`, `/invitations/accept`, `/people`, `/people/:personId`. The device OpenAPI document still lists only note capabilities.
- Tests: `apps/cli/test/browser-http.test.ts` drives real sessions over HTTP: owner scoping for list, read, and delete; origin checks; a member's device capturing as that member and failing after the member is removed; 403 for members on the admin projection; single-use, address-bound invitations; the setup invitation.
- Reverse when: a non-browser client needs people management (mount the same capabilities on that surface) or approval must be a separate step from the click.

## D-48 Invitations are links with a hashed secret

- Status: accepted (2026-10-21).
- Decision: `invitePerson` stores the SHA-256 of a 256-bit random secret, the role, an optional email, and an expiry (7 days; 24 hours for the setup invitation), and returns the path `/#/invite/<secret>` once. Accepting claims the row (`accepted_at IS NULL AND expires_at > now`) inside the same transaction that writes the person, so a link works once and a failed acceptance (for example a taken email) leaves it usable. An invitation with an email accepts only that address. No email is sent: self-hosters often have no SMTP, so the admin shares the link. For the same reason there is no email verification; password resets are admin-issued links (D-50).
- Reverse when: SMTP becomes a configured option (send the link, add verification and reset), or invitations need revoking before they expire (add `withdrawInvitation`).

## D-49 Notes are shared by default; their author can make them private

- Status: accepted, requested by owner (2026-10-21); supersedes D-46's member read rule.
- Decision: a note has `visibility`, `workspace` (default) or `private`, stored on `notes` (migration `0007`). Everyone with an account reads `workspace` notes. A `private` note is readable only by the person who recorded it: admins included, because a note an admin can read is not private. The operator (CLI, MCP, owner-less device tokens) still reads everything; it runs on the server, which holds the database anyway.
- The author chooses at capture (`captureNote` takes an optional `visibility`; the record sheet has an "Only me" checkbox) and later with `setNoteVisibility` (a lock button on the note page, shown only to the author). Only the author changes it; an admin can change an owner-less note. Deleting: the author, or an admin for a shared note. A private note answers `NoteNotFound` to everyone else, so its existence is not revealed.
- Reads filter in SQL: `visibility = 'workspace' OR owner_id IS <reader>`, within the existing keyset page and FTS limit. The paging property test generates private notes for several owners and fails when the filter is planted wrong.
- Reverse when: a note needs a third audience (a subset of people), which needs a sharing table rather than a wider enum.

## D-50 Password resets are admin-issued links

- Status: accepted, requested by owner (2026-10-21).
- Decision: self-hosters for a household have no SMTP, so there is no "forgot password" email. An admin presses "Reset password" next to a person in Settings (or runs `murmur issuePasswordReset --personId <id>`), which stores the SHA-256 of a 256-bit secret in `password_resets` for 24 hours and returns `/#/reset/<secret>`. `resetPassword` claims the row, replaces the credential's hash, and deletes every session of that person in one transaction; a link works once. Same shape as Immich's admin reset and Nextcloud's `occ user:resetpassword`.
- The admin can reset their own password the same way; a locked-out sole admin uses the CLI on the server.
- Reverse when: SMTP becomes an optional setting, at which point add Better Auth's email reset beside this.

## D-51 Move to Effect 4.2.1 and Alchemy 2.0.0-beta.88

- Status: accepted, requested by owner (2026-12-09); needed for Effect UI, which ships in `effect` from 4.2.0.
- Decision: pin `effect`, `@effect/platform-node`, `@effect/sql-sqlite-node`, and `@effect/vitest` at `4.2.1`. Alchemy `2.0.0-beta.83` imports the removed `effect/Crypto`, so it moves to `2.0.0-beta.88`, which targets Effect `~4.2.0`; its Cloudflare module is now the separate `@alchemy.run/cloudflare` package at the same version. `@effect/tsgo`, XState, and `@xstate/effect` keep their pins: their ranges accept 4.2.
- Effect 4.2 replaced the `Crypto` service with `effect/crypto`. Hashing uses `Digest` and ids and secrets use `SecureRandom`. Both now need a layer: `apps/cli/src/node-platform.ts` merges `NodeServices` with `NodeCrypto.layerDigest` and `NodeCrypto.layerSecureRandom` for the composition root and its tests.
- Effect 4.2 marks `@effect/vitest`, `FileSystem`, `Path`, `Terminal`, the Node platform layers, and the SQLite client as unstable. Each package's `tsconfig.json` allows exactly the modules it uses; `tsconfig.base.json` is unchanged.
- Not checked: `pnpm infra:plan` against a Cloudflare account. The Stack is still empty and typechecks.
- Reverse when: never as a downgrade; later Effect bumps replace these pins.

## D-52 Rethink the browser experience and rebuild it on Effect UI

- Status: accepted, requested by owner (2026-12-09); supersedes D-27's stack and the screens in `.brain/web-ui-plan.md`. Not yet built.
- Decision: murmur is a self-hosted home for voice notes, private by default and shared by choice, for one person first and a household second. The experience is written in `.brain/experience.md`: one timeline with an All / Private / Shared switch, a note page led by the player, one audience control with three levels (only me, the workspace, anyone with the link), person-written titles and tags, a per-recorder default audience, and an "uploading…" row when a recorder starts sending.
- Words: the thing is a "note" on every surface and in the interface. Two spaces only, private and shared; named collections wait until tags and two spaces prove too few.
- Stack: the browser client moves to Effect UI (`effect/ui`, `effect/ui/html`, `effect/ui/kit`), which is experimental and ships inside `effect` from 4.2.0 (D-51). React, React Router, TanStack Query, and Base UI go. The design language, tokens, fonts, and pure view logic stay.
- Why: the owner wants to learn Effect, and the browser was the one part of the repo that retyped the contracts by hand. The screens had grown one decision at a time (D-36, D-40, D-43, D-45 to D-50) without a shared picture of who records and who listens.
- Cost: Effect UI's API may change in minor releases; each Effect bump is a deliberate step. The server changes the brief lists each get their own decision when built; the first reverses D-49's default.
- Reverse when: Effect UI is withdrawn or a release breaks the client beyond a day's repair; the kit's Base UI lineage makes React with Base UI the way back.

## D-53 The browser APIs are defined with the contracts and implemented by the server

- Status: accepted (2026-12-09); the first step of D-52. The React client still uses its hand-written `fetch` client until the Effect UI screens replace it.
- Decision: `packages/core/src/contracts.ts` defines the three browser APIs of D-47 as `browserApi`, `adminApi`, and `invitationApi` with `defineHttpApi`: contracts, routes, prefixes, declared failures, and each guard's failure, with no handlers. `apps/cli/src/surfaces.ts` implements each with `implementHttpApi(definition, capabilities, { provide: [authenticate…] })`, which rejects a capability list that differs from the definition's contracts, by type and at startup. `apps/web` builds its `HttpApiClient` services from the same values through `@murmur/core/contracts`, the browser-safe entry point `no-browser-server-imports` already allows, so the rule is unchanged.
- Capability change, the second after D-4: `toHttpApi` is split into `defineHttpApi` (`packages/capability/src/http-api-definition.ts`: endpoints, prefix, middleware keys; no `HttpApiBuilder` or server request) and `implementHttpApi` (handlers, guard layers, OpenAPI). `toHttpApi` composes the two with the same signature; the device API still uses it.
- Client: `apps/web/src/client/murmur-browser`, `murmur-admin`, and `murmur-invitations`, one slice per API named for its `HttpApi` id, each with its client service and one `UiHttpApi.QueryService` or `CommandService` per file. Writes invalidate by the `Query.Tag`s in `client/domain/`, so the admin `SetTaxonomy` refreshes the browser `ListTaxonomy` without one slice importing another. Files are kebab-case (repo lint) rather than the guide's PascalCase, and Commands sit in `commands/` until the components that run them exist.
- Tests: `apps/cli/test/web-client.test.ts` drives the web client against the real server in-process: a raw `audio/wav` capture, read, list, audio read-back, and delete; `NoteNotFound` and the admin guard's `Forbidden` decoded as typed failures; invitations accepted through the derived command. A path changed on either side fails it.
- Why: the browser was the one surface that retyped contracts by hand (D-52). `apps/web` may not import server code, and the `HttpApi` that `toHttpApi` returned was built together with its handlers.
- Rejected: a hand-written client API (drifts); a new `@murmur/core/browser-api` entry point (widens the lint allowlist); a separate core module re-exported from `contracts.ts` (circular import between the definitions and the contracts they list).
- Reverse when: the browser moves to RPC, or `HttpApi` gains a contract-only definition that the builder and the client share without murmur's split.

## D-54 The Effect UI app owns `/`; the React screens it has not replaced move to `legacy.html`

- Status: accepted (2026-12-10); the first screen of D-52.
- Decision: `apps/web` builds two pages. `index.html` mounts the Effect UI app (`src/client/mount.ts`, views in `src/app/`): the top bar, sign-in, the timeline, and the note with its player. `legacy.html` mounts the React app for the screens not yet ported: settings, tags, the record sheet, welcome, and reset. `serve` serves every HTML file in the web build, `/` for `index.html` and `/<name>.html` for the others. Both pages use hash routes, so links the server already prints (`/#/invite/<secret>`, `/#/reset/<secret>`) and old note links (`/#/n/<id>`) keep working: the Effect UI router names `/invite/:token`, `/reset/:token`, `/settings`, `/tags`, and `/record` and replaces the location with the same hash on `legacy.html`. The React router sends its own `/` and `/n/:id` back to the Effect UI app, so its wordmark, search, and "keep" after recording land on the new timeline. Record in the top bar opens `/legacy.html#/record`, a page with only the record sheet that returns to `/` when it closes.
- The React timeline and note screens (`features/field`, `features/note`) and the client code only they used are removed with their tests; the new screens have Scene and property tests in `apps/web/test`.
- `src/app/` is a feature zone for the boundary lint (`no-browser-server-imports`, `no-feature-transport`), as `src/features/` is. Platform layers (fetch client, hash router, local storage, query cache) are provided only in `src/client/mount.ts`.
- What the server cannot tell the client yet stays out: "recorded by", tag, and audience filters work on the loaded pages, the jump-to-month picker lists loaded months, there is no "uploading…" row, and "Anyone with the link" is drawn disabled. The quiet "new" mark is kept per browser in local storage: a note received after the first visit is new until opened.
- Why: one entry per framework keeps React and Base UI out of the new app's bundle and needs no server routing beyond static pages, and porting the remaining screens one at a time only moves routes from one page to the other.
- Rejected: porting only sign-in and linking to the old timeline (two timelines in use at once); both apps on one page (two routers fighting over the hash); path routes for the new app (needs a server fallback route now, and the invitation links are hash links anyway).
- Reverse when: the last React screen is ported; then delete `legacy.html`, the redirect routes, and React from `apps/web`. Reversed by D-65.

## D-55 Person captures default to private; sharing is a Notion-style dropdown

- Status: accepted, requested by owner (2026-12-10); delivers Rule 1 of D-52 and revises D-49's default.
- Decision: `captureNote` defaults `visibility` to `"private"` whenever `CurrentWorkspace.person` is non-null (browser sessions and person-owned devices); owner-less captures (`person === null`, such as shared/unowned recorders or operator CLI) keep `"workspace"` so they remain readable until devices gain per-device default audiences. The legacy record sheet (`apps/web/src/features/record/record-sheet.tsx`) starts with "Only me" checked.
- On the Effect UI note pane (`apps/web/src/app/note/note-pane.ts`), sharing moves out of the segmented button group under the player into a Notion-style `Share` dropdown (`effect/ui/kit` `Menu` with radio items) in the note header. Clicking `Share` offers "Only me", "Share to family", and a disabled "Share to anyone with a link" ("Coming soon") until share-link capabilities land. When a signed-in admin makes an owner-less note (`ownerId === null`) private, `setNoteVisibility` claims ownership (`owner_id = COALESCE(owner_id, caller.person)`) so the note stays readable to its new owner instead of becoming an unreachable orphan, and the timeline keeps an open note visible in a filtered Private/Shared list until the user navigates away or changes filters.
- Reverse when: per-device default audiences land (devices then supply their own default), or share links land (enable "Share to anyone with a link" with copy/revoke controls inside the same dropdown).

## D-56 The web app installs as a home-screen app with a hand-written service worker

- Status: accepted, requested by owner (2026-12-11); iPhone (Safari, "Add to Home Screen") is the target.
- Decision: `apps/web/public/` holds `manifest.webmanifest` (`start_url` and `scope` `/`, `display: standalone`, background and theme `#f6f1e9`, the light `--paper` the pages' `theme-color` already uses) and the icons. Both `index.html` and `legacy.html` link the manifest and carry `apple-touch-icon`, `apple-mobile-web-app-capable`, `mobile-web-app-capable`, `apple-mobile-web-app-title`, and `apple-mobile-web-app-status-bar-style: default`. `default` keeps the page below the status bar with dark text; `black-translucent` would put white status text over the light paper. The Effect UI app pads `.app` by the safe-area insets and adds the bottom inset to the list end, the note, the docked player, and sign-in; the legacy shell already did.
- The service worker is `apps/web/src/worker/service-worker.ts`, typed by its own `tsconfig.json` with the `WebWorker` lib. A Vite plugin in `vite.config.ts` emits it as `/sw.js` and injects the cache name (a hash of the file list) and the precache list: every built file and every public file, with `/` for `index.html`. It answers only same-origin GETs without a `Range` header whose path it precached: `/` and `/legacy.html` network-first, the rest cache-first. Everything else, including `/browser/*`, `/api/auth/*`, audio, and every write, never reaches the cache. It installs with `skipWaiting` and claims clients; activation deletes older caches. Both entries register it in production builds only. The worker and the registration use native promises behind `asyncFunction` and `globalFetch` escape hatches: bundling Effect into the worker, or into the legacy entry for one call, costs more than it gives.
- `serve` serves every root file of the web build with a known type: HTML `no-store`, everything else (`sw.js`, the manifest, the icons) `no-cache`, hashed `/assets/*` immutable as before. The CSP adds `manifest-src 'self'` and `worker-src 'self'`.
- The icons are placeholders: a serif "m" with the accent dot on paper, rendered from Newsreader. Replace the PNGs in `apps/web/public/` when there is a real mark.
- iOS limits: an invitation or reset link (`/#/invite/…`, `/#/reset/…`) opened from Mail or Messages opens in Safari, not the installed app; Safari and the installed app keep separate storage, so the session does not carry over and the person signs in again in the app. In standalone mode iOS may ask for the microphone again on later launches. Offline, the app shell loads from the cache but notes need the server, so the app says the server didn't answer.
- Rejected: `vite-plugin-pwa` / Workbox (a new dependency and a generated worker for under a hundred lines of code); `black-translucent` (white status text on a light page, deprecated); caching `/browser` reads (private notes would outlive sign-out on a shared phone).
- Reverse when: offline recording or an upload queue lands (the worker then owns a queue and needs Background Sync or a page-driven retry), or push notifications land (the worker gains `push` handlers and the manifest a permission flow).

## D-57 The workspace dictionary is sent to the transcriber as keyterms

- Status: accepted, requested by owner (2026-12-11).
- Decision: each workspace keeps a dictionary, an ordered list of up to 100 distinct terms (names, words, phrases) of up to 100 characters, in a `dictionary` table of its own SQLite file (migration `0008_create_dictionary`). `listDictionary` and `setDictionary` are workspace-admin capabilities on `adminApi` (`/browser/admin/dictionary`) and the CLI, beside `setTaxonomy`; devices and MCP get neither. The `Transcriber` port takes the dictionary as an explicit argument; `ProcessingSteps.transcribe` reads it from the `Vault` before each transcription, so a reprocessed note uses the current list. The OpenAI-compatible adapter sends each term as a `keyterms[]` form field on every request (once per candidate language), and nothing when the list is empty. A provider refusal now names the provider's own message and status; a 4xx while a dictionary was sent adds how to fix it (choose a model that supports keyterms, or clear the dictionary).
- The browser edits it on an Effect UI page at `/#/dictionary`, linked from the account menu for admins. Each term is added on its own (trimmed; a repeat, an over-long term or a full list is refused with the reason) and shown as a chip with a remove button; each add or remove saves the whole list at once, the same way the note pane adds an offered word.
- Evidence (2026-12-11, OpenRouter, the homelab recordings): with `keyterms` "Ignaś, Pilarczyk, Gabi", `mistralai/voxtral-mini-transcribe-3-0` turned "Ignasz" into "Ignaś" and "Adrian Patrick" into "Adrian Pilarczyk" without inserting the terms elsewhere. `cohere/transcribe-2` and `openai/whisper-large-v3-turbo` do not support `keyterms` (Cohere answers 400); `openai/gpt-4o-mini-transcribe` lists it but answers 400; `nvidia/nemotron-3.5-transcribe` accepts it but wrote the terms into the transcript. The free-text `prompt` field was not used: OpenRouter forwards it only to some providers, and on the models above it was ignored or leaked into the text.
- Read: `SELECT term FROM dictionary ORDER BY position LIMIT 100` plans as `SCAN dictionary USING INDEX dictionary_by_position`.
- Transcript rows still record only the model. The dictionary in force when a transcript was made is not recorded; reprocessing applies the current one.
- Rejected: a `MURMUR_TRANSCRIBER_KEYTERMS` environment variable (only the operator could change it, and it needs a restart); passing the dictionary as `prompt` (ignored by most providers, and it biased some toward writing the prompt into the transcript); fixing spellings after transcription by search and replace (cannot tell "Ignasz" the name from other words, and the provider already supports biasing).
- Reverse when: the transcriber moves to a provider without keyterms (send the dictionary another way or drop it), or transcripts must say which dictionary produced them (record a dictionary version beside the model).

## D-58 The browser speaks English and Polish from a typed catalog in the web app

- Status: accepted, requested by owner (2026-12-11); Polish is the first translation.
- Decision: every word the browser shows lives in `apps/web/src/client/i18n/`. `en.ts` is the source catalog and defines the `Messages` type; `pl.ts` is typed `Messages`, so a missing or extra key fails `tsc`. Messages that take values are functions; counts go through `Intl.PluralRules` (`plural.ts`) so Polish gets its one/few/many forms. Dates and times use `Intl` with the active locale tag (`en-GB`, `pl-PL`). Failure tags from the server map to catalog text in the browser (`namedFailure`, `describeFailure`); the server and its error messages stay English.
- Choosing the language: a choice saved in this browser's `localStorage` (`murmur.locale`, set from Settings → Language) wins; otherwise the first `navigator.languages` entry murmur has; otherwise English. The locale is read once at page load, so changing it reloads the page. It is a device preference, not account data: nothing is stored server-side.
- Layout: the All/Private/Shared filter sizes its segments to the longest label, reserving bold width so selecting doesn't shift it, and the filter row wraps when the words don't fit instead of overlapping. English keeps its single row.
- Scope: the Effect UI app and the legacy React screens. The CLI, MCP tool descriptions, OpenAPI, and server logs stay English.
- Rejected: an i18n library (`i18next`, FormatJS): a new dependency for two languages and a few hundred strings, and their string keys lose the compile-time completeness check; a per-person language stored in the vault (a contract, a migration, and a capability for a preference that belongs to the device as much as the person).
- Reverse when: a third language or a translator outside the codebase needs message files (move to ICU messages loaded per locale), or notes or emails are generated server-side in the reader's language (the language then belongs on the person).

## D-59 People correct transcripts; corrections are kept apart from the model's text and can feed the dictionary

- Status: accepted, requested by owner (2026-12-11); builds on D-57.
- Decision: `editTranscript` (`PUT /browser/notes/:noteId/transcript`, browser and CLI, not devices or MCP) stores a correction in `transcript_edits` (migration `0009_create_transcript_edits`: note, text, who, when), beside the model's row in `transcripts`. A note's `transcript` and its search index read the correction first, then the model's text. Only the note's author can correct it, or an admin when the note has no author: the rule that already governs sharing (`canEditTranscript = canChangeVisibility`). A correction is trimmed and at most 50,000 characters.
- Re-transcription happens only when someone asks for it (`reprocessNote`); nothing re-transcribes on its own. A requested re-transcription writes the model's new text and deletes the correction, because asking for fresh machine output is the request.
- Titles, summaries, and tags are not recomputed after a correction.
- After an admin saves a correction, the note pane compares the old and new words and offers each word that replaced another (at most three, not already in the old text or the dictionary, not a bare number) in an editable "Add to dictionary" field. Words added without replacing anything are not offered. Members are not offered anything, because only admins can change the dictionary.
- Dictionary terms bias the exact form spoken, not a lemma: on the homelab note, keyterm "Ezra" left "bezry", while "Ezry" produced "Ezry". The offer therefore proposes the corrected word as typed, and a person adds other inflections they use.
- With D-57, a provider that refuses `keyterms` with a 4xx no longer fails the note: the adapter logs a warning and transcribes once more without the dictionary. Any other failure, or a 4xx without a dictionary, fails as before with the provider's reason.
- Rejected: overwriting the model's row with the correction (loses which model said what and mixes a person's fact into derived data); recomputing title, summary, and tags on every correction (extra provider calls on each save, and tagging is optional); offering every new word (adding a sentence would offer each of its words).
- Reverse when: corrections need history (keep every version instead of one row), or a re-transcription should keep a correction (then show both and let the person choose).

## D-60 Without MURMUR_WEB_URL, sign-in trusts the address each request arrived on

- Status: accepted, requested by owner (2026-12-11); corrects D-45's "otherwise each request's own address is used".
- Problem: with `MURMUR_WEB_URL` unset, Better Auth 1.6 fixed its base URL to the first `/api/auth` request after start and refused sign-ins from every other address with 403 "Invalid origin". A server reached by two names (Tailscale Serve and a reverse proxy) let in whichever name was used first after a restart. The browser showed "murmur's server didn't answer" for that 403.
- Decision: when `MURMUR_WEB_URL` is unset, Better Auth's `trustedOrigins` is the request's own origin (`x-forwarded-proto`, else the URL's scheme, plus `host`), the same rule as `sameOrigin` in `apps/cli/src/browser-auth.ts`. A cross-site origin is still refused. Set `MURMUR_WEB_URL` to make one address canonical.
- `advanced.disableOriginCheck` is pinned to `false`: Better Auth turns the origin check off when `NODE_ENV` is `test`, so tests did not exercise the check production runs.
- Sign-in errors name the cause: 403 says the address was refused, 429 says to wait, other statuses show the HTTP status, and "server didn't answer" is kept for requests that got no answer.
- Rejected: Better Auth's dynamic `baseURL` with `allowedHosts: ["*"]` (adds `https://*` to trusted origins, which trusts every site); making `MURMUR_WEB_URL` required (local development runs without it).
- Reverse when: Better Auth resolves the base URL per request without trusting wildcard origins.

## D-61 Every green main is published as a container image

- Status: accepted, requested by owner (2026-12-11).
- Decision: after CI passes on a push to `main`, `.github/workflows/image.yml` builds the `Dockerfile` and pushes `ghcr.io/peelar/murmur:main-<sha7>`. It also moves `:main` when that commit is still the tip of `main`, so a slow older run cannot move `:main` backwards. The image is labeled with its commit (`org.opencontainers.image.revision`).
- The home lab pulls `:main` on a timer and switches to it; its scripts live with the home-lab config, not in this repo. A deploy is never pushed into the home network from CI.
- Rejected: a self-hosted runner on the home server (a public repo's pull requests could run code there); pushing over Tailscale from CI (a tailnet key in a public repo's CI).
- Reverse when: deploys should follow tagged releases instead of `main`.

## D-62 A guarded correction model fixes dictionary words after transcription; corrections by people survive re-transcription

- Status: accepted, requested by owner (2026-12-11); revises D-59's re-transcription rule and adds a port to core with the owner's sign-off.
- Correction: a new `Corrector` port (`packages/core/src/corrector.ts`) and cartridge `@murmur/correct` (OpenAI-compatible chat, `MURMUR_CORRECTOR_URL`, `MURMUR_CORRECTOR_API_KEY`, `MURMUR_CORRECTOR_MODEL`, default `google/gemini-3.6-flash`). After `ProcessingSteps.transcribe` saves a transcript, and only when a corrector is configured, the workspace dictionary is not empty, and the workspace setting `correctTranscripts` is on, the model gets the transcript and dictionary as JSON data and returns the text with misheard dictionary words rewritten in the grammatical form the sentence needs. `acceptedCorrection` (`correction-guard.ts`) keeps the result only if it has the same number of words, every changed word keeps its punctuation and shares its first three letters with a dictionary term (or equals a term shorter than that), and at least one word changed; it then applies the words onto the original text so paragraphs stay. A rejected or failed correction is logged and the note finishes with the model's transcript: a correction never fails a note.
- Storage: `corrections` (note, text, model, time) is derived data beside `transcripts`; a new transcription deletes the note's correction first. A note shows a person's edit, else the correction, else the transcript, and search indexes the same text.
- Evidence (2026-12-11, the homelab note, dictionary of base forms Ignaś, Ezra, Gabi, two runs each): `google/gemini-3.6-flash` changed Ignasz→Ignaś and bezry→Ezry (genitive of Ezra) and nothing else, about $0.005 a note; `mistralai/mistral-small-3.2-24b-instruct` missed Ezry once and changed "mamusia?" to "mamusią?" (the guard rejects that); `google/gemini-3.5-flash-lite` never found Ezry. Generating every inflection into the dictionary instead was worse: cheap models invented forms and Gemini 3.6 Flash mixed genders for Gabi.
- Settings: `workspace_settings` holds one row per workspace file; `getWorkspaceSettings` and `setWorkspaceSettings` are admin capabilities on `/browser/admin/settings` and the CLI. The view adds `correctorModel` (null without `MURMUR_CORRECTOR_API_KEY`) so the Dictionary page can name the model or say it is not set up. Correction defaults to on. Provider keys, URLs, and models stay in the environment for now.
- Re-transcription: `reprocessNote` moves from the operator-only list to the browser API (`POST /browser/notes/:noteId/reprocess`) with the `editTranscript` rule (author, or an admin for an authorless note); the click is the approval. It no longer deletes a person's correction. A note whose newest model text (correction, else transcript) is newer than and different from the person's correction carries it as `newTranscript`; the note pane shows "A new transcript is ready" with Compare, "Use it" (`discardTranscriptEdit`, `DELETE /browser/notes/:noteId/transcript/edit`), and "Keep mine" (saves the correction again, which makes it the newest).
- Rejected: an LLM step without a guard (one model rewrote grammar); expanding inflections into the dictionary (wrong forms); a new `correcting` processing state (correction is optional and short; a state would change the machine and the browser's progress labels for a step that cannot fail the note); deleting corrections on re-transcription (D-59; owner asked for a gentler rule).
- Reverse when: the guard rejects good corrections often (the logs say "Kept the transcript … changed more than dictionary words"), or provider settings move into the workspace (then the corrector model joins `workspace_settings`).

## D-63 Content boxes use one 8 px surface radius; controls stay pills

- Status: accepted, requested by owner (2026-12-11); replaces the web UI plan's "14 px surfaces".
- Decision: `tokens.css` names the radius of a box that holds content `--radius-surface`, set to `--radius-sm` (8 px). Note rows, the player and its skeleton, menus, dialogs, toasts, the record sheet, tag rows, and the device secret use it. Items inside a menu use `--radius-xs` (4 px) so their corners sit inside the menu's. Controls keep `--radius-pill` (filters, tags, buttons). Text inputs, selects, and the transcript editor use `--radius-sm` (8 px) too, so a field never looks rounder than the box around it. `--radius-md` and `--radius-lg` are gone.
- Why: the selected note row had a hand-written 16 px radius, menus 18 px, the player 22 px. Large radii on content read as bubbly beside the pill controls; one surface token makes the look a single edit.
- Reverse when: a surface needs a different radius from the others for a reason a token name can state.

## D-64 Stylelint keeps CSS on the design tokens

- Status: accepted, requested by owner (2026-12-11); dependency `stylelint` `18.2.0` signed off by the owner.
- Decision: `stylelint.config.ts` runs in `pnpm check`, `pnpm lint`, and `pnpm fix` over every CSS file. It enforces what the CSS already did almost everywhere: colours only through tokens (no hex, named colours, or raw `oklch()` and friends outside `tokens.css`; `color-mix()` over tokens is fine), `border-radius` only through `--radius-*` (or `0`, `50%`), `font-family` and the `font` shorthand only through `--font-*`, `outline: 0` and `border: 0` rather than `none`, and no comments except `stylelint-disable` directives with a `-- reason`. Core correctness rules (unknown properties, units, and selectors, duplicate declarations, invalid hex) are on; `composes` is allowed for CSS Modules.
- Found on adoption: a raw note-row and segment shadow that was not `light-dark()`, so dark mode used the light shadow (now `--shadow-raised`, with a dark variant like `--shadow-float`), and three `outline: none` among six `outline: 0`.
- Not enforced yet, because the code does not follow a scale: `font-size` (34 raw px values beside the `--text-*` tokens, some equal to them: 15px is `--text-sm`, 13px is `--text-xs`), spacing (`gap`, `padding`, `margin` mix `--space-*` with off-grid values such as 7, 9, 11px), the serif `font` shorthands (nine sizes), and durations (420ms and 140ms in the record sheet; the plan says 320ms for sheets). Each needs a design pass before a rule.
- Rejected: `stylelint-config-standard` (its findings on this code were notation preferences and false positives such as `composes` and `env(…, 0px)`, no bugs); `stylelint-declaration-strict-value` (core rules cover the same checks without another pin).
- Reverse when: Oxlint or Oxfmt lint CSS with equivalent value rules.

## D-65 The browser is one Effect UI app; settings split into Account and admin Settings tabs

- Status: accepted, requested by owner (2026-12-11); closes D-54.
- Decision: every screen runs in the Effect UI app at `/`. Settings, tags, the invitation and password-reset pages, and the recorder were ported; `legacy.html`, `src/features/`, the React client (`account.ts`, `api.ts`, `queries.ts`, `recorder.ts`), the redirect routes, and React, React Router, Base UI, TanStack Query, Phosphor and Testing Library are gone from `apps/web`. `serve` no longer has a `/legacy.html`.
- Routes: `#/account` is everyone's page (name, email and role, sign out, language, devices; admins see every device there). `#/settings` and `#/settings/:tab` are the admin Settings page with People, Tags and Dictionary tabs (links with `aria-current`, so Back moves between tabs); `/settings` opens People. The avatar menu offers Account, Settings for admins, and Sign out. `#/tags` and `#/dictionary` are gone. `#/invite/:token` and `#/reset/:token` render without a session; accepting an invitation signs the person in and opens the timeline.
- Recording: Record opens `#/record`, the timeline with the recorder sheet over it. A `Microphone` service owns the stream, `AudioContext` and `MediaRecorder`; a `Mount` streams the take's reports (began, level, ticks, stopped, prepared or failed); `Takes` owns object URLs. The take's idempotency key and `recordedAt` are made once and kept across Keep retries; a failed WAV conversion offers the original for download; `Router.blocked` refuses to leave the page or the route while the sheet holds audio.
- Rejected: Account as a Settings tab (members would see a Settings page with one tab); tabs as a kit `Tabs` widget (tabs that are links keep each tab addressable).
- Reverse when: members get workspace settings of their own (then Settings shows them their tabs).

## D-66 murmur is positioned as a household's voice archive

- Status: accepted, requested by owner (2026-12-11).
- Decision: murmur describes itself as a self-hosted archive of a household's voices, where the recording is what you keep and the transcript is how you find it. `README.md` and `VISION.md` lead with that. The README tagline is "Keep the voice."
- Evidence (survey of 2026-12-11): "self-hosted voice notes with transcription, tags, search, and MCP" already describes [Pocket Voice](https://github.com/abjelosevic88/pocket-homelab-voice) ("one Go binary, one SQLite file"), [Speakr](https://github.com/murtaza-nasir/speakr), and [voice-memo](https://github.com/hussaintrawadi/voice-memo); they compete on tasks, reminders, digests, and chat. The family voice keepsake apps found ([Tiny Treasures](https://tinytreasuresapp.com/), [Leaf](https://www.sharewithleaf.com/), Ajatu) are subscription clouds. No self-hosted product was found in the second group.
- Already true in the product: audio is the source fact (D-5), notes are private by default and hidden from admins (D-49, D-55), the share menu says "Share to family", and the experience brief's rule 4 is "Recording never becomes homework" (D-52).
- Scope: `VISION.md` adds to In: sharing one note by link (already in D-52), bringing in recordings a household already has, and bringing old notes back to be heard. It adds to Out: turning notes into tasks, reminders, or digests, and chat over the archive inside the app. Import and replay are named as intent only; each needs its own decision before it is built.
- Honesty: the README now says that privacy holds between accounts, and that the operator surfaces (CLI and MCP) read every note (D-49). It says where audio goes: only to the configured speech endpoint, which can be local (D-22).
- Not changed: the name. "Murmur" is shared with the dictation tools [Murmure](https://www.murmure.app/) and [pikammmmm/murmur](https://github.com/pikammmmm/murmur), and it was the name of Mumble's server. `package.json`'s description, the web manifest's description, the spec's opening line, and the GitHub repository description still carry the older wording.
- Rejected: leading with the feature list (it no longer distinguishes murmur); positioning as the open backend for a hardware recorder (a hook for one audience, and the recorder's firmware is not published); positioning as agent memory by voice (the most crowded lane).
- Reverse when: the household use stops being how the owner uses murmur, or a task or digest feature earns its place (then the Out list in `VISION.md` changes first).

## D-67 The quick start is a Compose file with local transcription

- Status: accepted, requested by owner (2026-12-11); follows from D-66.
- Decision: `compose.yaml` at the repository root runs the published image `ghcr.io/peelar/murmur:main` (D-61) beside Speaches `0.8.3-cpu` (D-22) with the multilingual model `Systran/faster-whisper-small`. The README quick start is `curl` that file and `docker compose up -d`: no API key, no build, and no audio leaving the machine. A `.env` file beside it supplies any `MURMUR_` setting, including a hosted provider. Tags, summaries, and dictionary correction stay off until their keys are set.
- Why: the old quick start sent audio to `api.openai.com`. A household archive that keeps children's voices cannot ask for that in its first command.
- Speaches `0.8.3` answers 404 until a model is installed and has no setting to install one at start (`preload_models` exists only on its main branch). A one-shot `speech-model` service posts to `/v1/models/<id>` and Murmur waits for it. Murmur must wait: a note transcribed before the model exists fails, and nothing retries it (spec, Known gaps). The post is safe to repeat; a second run answered 200.
- Evidence (2026-12-11, fresh Docker on a 4 vCPU, 7 GB machine): `docker compose up -d` from empty volumes finished with all services up; images 625 MB and 3.04 GB, model 464 MB. An 11-second English WAV uploaded with a device token reached `ready` with a correct transcript in about 10 seconds. Not measured: the N100, Polish speech, or a first start on a slow connection.
- Walkthrough (2026-12-11, from empty volumes, following the README in order, murmur built from the working tree, Chromium with a WAV as the microphone): setup link from `docker compose logs murmur`, admin account, recording in the browser, Keep, and the transcript on the open note within about 10 seconds (15 with `MURMUR_TRANSCRIBER_LANGUAGES=en,pl`); `.env` settings, including a rejected value; an HTTPS address standing in for a reverse proxy, an email-bound invitation that filled in and locked the address, and a shared note the member could open while the author's private note stayed hidden. Tailscale and Caddy were not run. A health check on the murmur service (a TCP connect, so it does not log) makes `docker compose up -d --wait` fail when a setting is rejected; the README uses `--wait`. Speaches 0.8.3 answers 200 to `keyterms[]` and ignores it, so on this install the dictionary acts only through the optional corrector (D-62).
- The Speaches port is not published, as D-22 asks.
- Rejected: `latest-cpu` with `PRELOAD_MODELS` (an unpinned image); building Murmur in the Compose file (needs a checkout and about 2 GB of build layers); a larger default model (slower on a mini PC; one line to change).
- Reverse when: Speaches releases `preload_models` (drop the `speech-model` service), or tagged release images replace `:main`.

## D-68 People import recordings they already have

- Status: accepted, requested by owner (2026-12-11).
- Decision: `#/import`, reached from **Import recordings** in the avatar menu, takes several audio files (`audio/*`, `.m4a`, `.mp3`, `.wav`, `.ogg`, `.flac`), lists each with the recording date Murmur will use, then converts and uploads them one at a time through the existing `captureNote` with `visibility: "private"`. No server change. Each row shows waiting, converting, uploading, imported or already imported (both link to the note), or skipped with the reason. `Router.blocked("import", …)` holds the page while an import runs and a confirmation dialog releases it (the recorder only refuses; import asks, because leaving loses nothing that cannot be redone).
- Recording date: the creation time in the MP4 movie header (`moov` > `mvhd`, seconds since 1904-01-01 UTC; version 0 and version 1; `moov` before or after `mdat`; 64-bit box sizes) when it is after 1970 and not in the future; otherwise the file's `lastModified`, capped at now and labelled "file date" in the list. The reader slices the file box by box (at most 64 boxes per level, 16 bytes each), so it never loads the audio.
- Idempotency key: SHA-256 of the person's id followed by the SHA-256 of the file's bytes, through Web Crypto; the first 16 bytes shaped as a version 8 UUID. Importing the same file again answers `duplicate: true` and shows "Already imported". The person's id is in the key because `captureNote` deduplicates per workspace and answers a replayed key with the existing note without checking who may read it: with a key from the bytes alone, the second person to import a shared file would get no note of their own and a link to someone else's private one. A test pins one key, because changing the derivation makes every earlier import a new file.
- Length: `toWav` rejects audio over the 32 MiB WAV limit only after decoding all of it. Decoding a one-hour, 30 MB `.m4a` took 6.4 s and about 1.2 GB in Chromium 159, which a phone tab will not survive. Import reads the duration from the same `mvhd` box first and skips an over-long MP4 file without decoding it. Other containers are still decoded before they are rejected.
- Evidence: Chromium 159 (agent-browser) decodes AAC in `.m4a`, MP3, and WAV through `decodeAudioData`. In the browser against a local `serve` with Whisper: an `.m4a` with `creation_time` 2019-06-01T10:00Z landed under June 2019 as an "Only me" note with its transcript; the same bytes under another name, and the same file picked again, said "Already imported" and the note count did not change; a text file named `.m4a` and a 61-minute `.m4a` were skipped with their reasons and the import went on; leaving mid-import asked first, "Keep importing" finished the batch, "Leave" navigated. Seven planted bugs (32-bit read of a 64-bit date, ignored 64-bit box size, future date accepted, zero date accepted, unsalted key, missing UUID variant bits, stopping after a skip) each failed a test.
- Found on the way, not changed: transcription has a 3-minute request timeout (`REQUEST_TIMEOUT` in `packages/transcribe/src/openai-transcriber.ts`). Against the orb's CPU Whisper (`faster-whisper-small`, with other jobs competing for the machine), two imported 9-minute memos ended `failed` with "Operation timed out after '3m'", and the short notes queued behind them waited through both timeouts. The audio is stored and each note can be reprocessed; the 11-second imports all transcribed. Import makes this more likely than recording does, because it brings many long recordings at once.
- Not verified: a real Apple Voice Memos export. The files were made with ffmpeg, which writes `creation_time` into `mvhd`; that Voice Memos stores the recording time there (and not only in a `©day` or `com.apple.quicktime.creationdate` tag) is an assumption. Safari on iOS, where the import will mostly run, was not exercised.
- Rejected: a server-side import endpoint or accepting the original file (a new capability and a decoder on the server for what the browser already does); a key from the WAV bytes (decoders differ between browsers, so the same file would import twice from two devices); a date editor (the owner asked for none; a wrong date is visible before upload); uploading in parallel (order and memory on a phone matter more than speed); retrying a failed upload automatically (choosing the files again is safe and skips what arrived).
- Reverse when: Murmur accepts compressed audio on the server (then import uploads the original and the server reads the container), or a real Voice Memos export shows the date lives elsewhere (then extend the reader, keep the rest).

## D-69 The timeline opens with what the family shared and one note from before

- Status: accepted, requested by owner (2026-12-12).
- Decision: the plain timeline starts with two things above the first month, both computed in the browser from the notes the timeline has loaded (`apps/web/src/app/timeline/feed.ts`, no server change). "New from the family" lists at most three notes; a card under it brings back one note from an earlier day. Neither has a count, a badge, or an empty state: with nothing to show, each is absent (experience rule 4).
- The strip: a note qualifies when it is shared (`visibility: "workspace"`), has an author who is not the signed-in person (`ownerId` from the session), and is new by the existing `isNew` rule (received after this browser's first visit and not opened in this browser). Newest recording first, three at most. Each is a play/pause glyph, the title on one line, and a quiet line with who recorded it and the length; the title opens the note as a row does. There is no day or time (the note's own row is just below), no new dot, no outlined button, and no box around the card: the first version had all four and the owner found the top of the timeline busy on a phone (2026-12-12). A note without an author (`ownerId` null, for example from a recorder that belongs to no one) never appears: murmur cannot tell that the person did not record it themselves.
- Leaving the strip: starting playback runs the existing `MarkNoteOpened`. A note played or opened from the strip is held in the page's model, so it keeps its place (its title dimmed once it is no longer playing) and no other note takes its slot; it is gone the next time the timeline is mounted (a reload, or coming back from another page such as Account). Closing a note pane is not a new visit.
- The card: steps, oldest first, are N years ago today for every whole year back to the oldest loaded note, then six months, three months, one month, and one week ago. The card shows the oldest step that has a note recorded on that local calendar day, among the loaded notes this person can hear, their own private notes included, and names the step in words ("A year ago today", "Three years ago today", "A month ago", "A week ago"; Polish "Dokładnie rok temu", "Dokładnie dwa lata temu", "Dokładnie pięć lat temu" through `plural`). A note the strip is showing is not also brought back.
- Days are counted on the calendar, not in hours: the target day is found from the year, month, and day of `dayKey(now)`, with the day clamped to the last day of the target month (31 March looks at 28 or 29 February; 29 February's anniversary in a common year is 28 February) and a week as seven calendar days, so a change of clocks cannot move it.
- Several notes on one day: they are ordered by recording time (id breaks a tie) and the card takes the Nth, where N is the step's number (1 for a week, a month, or a year; 2 for two years; 3 for three months; 6 for six months), wrapping round. The pick is the same all day, and a day with several notes brings back a different one each year. A note played from the card stays in the card for the rest of the visit even if an older step loads.
- A young archive: before the archive is a week old there is no card. After that the card appears only on days when a note was recorded exactly seven days, one, three, or six months earlier, so a household that records a few times a week sees it on some days and not others. Yearly steps start on the first anniversary.
- Playing in place: the timeline owns one hidden `audio` element fed by the existing `GetNotePlayback` query (fetched on the first press, not before) and the existing `AttachAudio` mount, at normal speed, with the position shown as "0:03 / 0:12". `AttachAudio` now pauses every other `audio` element in the document when its own starts, so the strip, the card, and an open note's player never sound together. Opening any note pauses playback in place; so do a filter and the record sheet.
- Where: only on the plain timeline. Both are absent while there is a search query, a tag filter, a person filter, or the Private or Shared switch; they return with All.
- What replay can see: the brief assumed ten 100-note pages. The Effect UI timeline loads 40 notes (`NOTE_PAGE_SIZE`), newest received first, and another 40 each time the end of the list comes on screen; the app sets no cap. Replay sees only what has loaded. In the browser against an archive of 53 notes (two a day for 26 days and one a year ago today) the card read "A week ago" with 40 rows loaded and "A year ago today" after scrolling to the end (53 rows). A household with more than about 40 notes in the last weeks therefore does not get the monthly or yearly steps until someone scrolls back that far. This was left as asked (no loading or server change).
- Evidence (2026-12-12, Chromium 159 through agent-browser, a local `serve` with Whisper, two accounts): Alex saw three of Sam's shared notes and, with notes dated a week and a year ago today, "A year ago today"; with only the week-old note, "A week ago". Sam's private note never appeared for Alex, and Alex's own shared note appeared in Sam's strip within the refetch interval and not in Alex's. A real click played a 5.5 s note to its end with the position advancing, then rewound. Starting a second note, the card, or the open note's player paused whatever was playing, in each direction (`paused` and `currentTime` read from the `audio` elements). Played notes kept their place, then left after visiting Account and returning. Shared, Private, a person, a tag, and a search each removed both and paused playback. Checked at 1280 and 390 wide (no horizontal overflow, 44 px buttons, the docked player takes over when the note opens), in dark mode, and in Polish. Twenty-three planted bugs each failed a test: no month clamp, UTC instead of the local day, newest step first, own, authorless, private, or opened notes allowed, held notes ignored or not counted in the limit, a week that does not cross a month, always the first note of a day, an unsorted day, the card repeating a strip note, an unpinned played card, a one-year ladder, a wrong leap rule, wrong Polish plural, shown while filtered or searched, never held, no mark on play, pause ignored, and a second play keeping the first.
- Not verified: Safari and iOS (where a home-screen app will mostly run), a touch device, and sound by ear (the checks read the audio elements). Polish wording was checked for grammar by test, not by a Polish speaker.
- Known limits: "new" lives in the browser's local storage, so a phone and a laptop each have their own strip and two people sharing one browser share it. The page's clock is `performance.timeOrigin + performance.now()` (`lib/time.ts`), which stopped for 171 minutes while the test machine was paused; a page left open across sleep shows yesterday's card and "Today" labels until it is reloaded. Loading older pages can change the card to an older step while the person is on the page. A recording that fails to load shows "Didn't load" beside that note; that path has neither a test nor a browser check.
- Rejected: a count or badge ("3 new"), streaks, or "you have N unheard" (rule 4); removing a note from the strip the moment it is played (it vanished under the finger); a full player with waveform in each strip row (three audio downloads and decodes before anyone presses play); a random daily pick (cannot be explained or tested) and always the first note of the day (the same note every year); showing authorless notes (see above); extra `listNotes` reads with made-up cursors to find old days (the cursor is by received time, not recording time, so imports break it); a shared "now playing" provider component (a larger change than pausing other audio elements in `AttachAudio`).
- Reverse when: `listNotes` can filter by recording day (then replay asks the server for the ladder days and no longer depends on what has loaded); opened marks move to the server (then the strip follows the person across devices); people ask for the strip while filtering by person.

## D-70 The operator exports the vault as Markdown with recordings

- Status: accepted, requested by owner (2026-12-11); builds D-15. It writes outside the data directory, into the directory the operator names.
- Decision: `exportVault <directory>` is one approval-gated capability, projected only on the CLI. It writes each note as `<year>/<YYYY-MM-DD HHmm> <title>.md` with the recording beside it under the same stem (`.wav`), so the folder reads in a file manager and opens as an Obsidian vault. Date and time are the recording time in UTC. The title is the one the app shows: the generated title, else the transcript's opening sentence, else "Recording" (`packages/core/src/note-title.ts` restates `apps/web/src/app/lib/notes.ts`; `apps/web/test/export-title.test.ts` holds the two together). The Markdown file has YAML front matter (`id`, `title`, `recorded`, `recorded_by`, `device`, `duration_seconds`, `audience`, `state`, `tags`, `language`, `transcript_model`, `correction_model`, `transcript_edited`, `title_model`; a key is left out when its fact is unknown), then the title as a heading, `![[<stem>.wav]]`, the summary when there is one, and the transcript the app shows (a person's correction, else the model correction, else the model transcript). Notes that are still processing or failed are written with what they have. `[[links]]` between notes wait for link derivation (D-14).
- Private notes: included by default, because whoever runs the command on the server already reads every note (the operator in `noteReader`); the command's description says so. `--excludePrivate` leaves them out and the result counts them.
- Names: the title keeps letters of every script and loses only what a path or a wiki link cannot carry (control characters, `< > : " / \ | ? *`, `# ^ [ ]`, leading and trailing dots and spaces); it is cut at a whole character within 120 UTF-8 bytes. Two notes with the same minute and title both get a file: the second takes the stem plus the last eight characters of its note id, and the full id if that is taken too.
- Running it again: the export keeps one small file per note in `<directory>/.murmur-export/` holding the stem it used. A second run rewrites the same files; a note whose title changed is renamed and its old files removed. If that folder is lost, the `id` line at the top of each Markdown file is used to recognise a note's own file. The export never removes files of notes that were deleted from the vault or left out by `--excludePrivate`; export into an empty directory for an exact copy. Files are written to `<name>.partial` and renamed.
- Bounds: notes are read through `Vault.listNotes` 100 at a time with its keyset cursor; one recording is in memory at a time (32 MiB cap, D-4); at most 100 skipped notes are listed in the result and the rest are counted. A note whose recording cannot be read is skipped with the reason and the export goes on; a directory that cannot be written stops it with `ExportFailed` naming the path.
- Port change: `Vault.findProvenance(workspace, noteId)` is a new read on the existing `Vault` port (no new port). It returns the transcript model and language, correction model, classification model, and the time of a person's edit. The export calls it once per note.
- Evidence: `packages/core/test/export-vault.test.ts` runs the handler against in-memory ports and a real temporary directory: 230 notes over three pages each written exactly once with reads of 100; the private flag; a note without a transcript; written audio bytes equal archived bytes; same-name notes; a second run and a run after the index is lost leave the tree byte-identical; a retitled note is renamed; an unreadable recording is skipped with its reason; nothing is written without approval. `export-file-name.test.ts` and `export-markdown.test.ts` hold the naming and front-matter properties (the front matter is read back by a YAML reader written in the test). Planted bugs that each failed a test: cursor dropped, stop after one page, collisions ignored, lost-index fallback removed, old name kept after a retitle, private flag ignored, unescaped YAML, `/` allowed in names, length cap removed. `apps/cli/test/command.test.ts` and `cli.e2e.test.ts` check that the export has no REST route, browser route, or MCP tool and that the built CLI refuses without `--yes`. Query plan for `findProvenance` on a real vault: `SEARCH n USING COVERING INDEX sqlite_autoindex_notes_1 (id=?)`, then one `SEARCH … USING INDEX sqlite_autoindex_<table>_1 (note_id=?) LEFT-JOIN` each for `transcripts`, `corrections`, `classifications`, and `transcript_edits`; no scan. `listNotes` is unchanged (`notes_by_received`).
- Operator run (2026-12-11, commit `1389c7f`, fresh data directory, four uploads through a device token, local Whisper): three transcribed notes and one failed note exported as 8 files plus the index; every exported WAV had the SHA-256 of its file under `workspaces/default/audio/`; a second run left all 12 files byte-identical; a directory first exported while notes were still processing became identical to a fresh export after a rerun (the "Recording" files were renamed); `--excludePrivate` left out the one note marked private; without `--yes` nothing was written; `/openapi.json` and `POST /exportVault`, `/browser/exportVault`, `/browser/admin/exportVault` on the running server had no such route (404).
- Rejected: a bounded "one page of rendered documents" capability with the file writing in `apps/cli` (not needed: `rat-stack-boundaries/no-core-adapters` allows `effect`'s `FileSystem` and `Path` in core, and core's tsconfig already lists both); a new `ExportTarget` port (needs sign-off and has one adapter); local time in file names (the server's zone is not the household's, and a name must not change when the server moves); note ids in every file name (unreadable in a file manager); one index file for the whole export (its size grows with the vault); deleting exported files for notes that are gone (an export should never delete what the operator may have annotated).
- Reverse when: notes get links (add `[[links]]` and backlinks here); a second audio format is accepted (the extension already follows the content type); people ask to export their own notes from the browser (then the export needs a download surface and per-person visibility instead of the operator's).

## D-71 A note's author can share it with anyone by link; the link is one per note and dies when the audience changes

- Status: accepted, requested by owner (2026-12-11); finishes the "Share to anyone with a link" item the Share menu showed as coming soon.
- Decision: `createShareLink` (approval-gated; `POST /browser/notes/:noteId/share-link` and the CLI) mints a 64-hex-character token from two random UUIDs, stores only its SHA-256 in `share_links` (migration `0011_create_share_links`, primary key `note_id`, unique `token_sha256`), and returns the token and its path `/#/s/:token` once. Only the person who may change the note's audience can make a link (`canChangeVisibility`: the author, or an admin for an authorless note); anyone else gets `NoteNotFound`, so a link cannot confirm that a private note exists.
- Making a link also shares the note with the workspace. A person outside the household hearing a note the household cannot would be a third audience to explain; "link" is the widest audience, not a separate one. `Note` carries `sharedByLink`, and the Share menu shows "Link".
- One link per note. Making another replaces the row, so the old address stops working. `setNoteVisibility` with either value deletes the row. There is no expiry: the author switches a link off by picking "Family" or "Only me".
- Guests: `sharedNoteApi` at `/browser/shared` takes no session (like the invitation pages). `getSharedNote` returns only title, summary, transcript (a person's edit, else the correction, else the transcript), recorder name, recorded time, duration, and state; `getSharedNoteAudio` returns the recording. The recorder name is the person, else the device. No ids, tags, or other notes. An unknown, replaced, or switched-off token fails with `ShareLinkNotFound` (404), the same for all three. The page at `#/s/:token` has no navigation into the app.
- Reads are bounded: both guest reads are a single-row lookup by `token_sha256` (unique index) joined to the note by primary key.
- Devices and MCP never get `createShareLink`: a recorder or an agent must not publish a recording.
- Rejected: links for private notes that the family cannot see (a third audience); several links per note with names and expiry (more to manage than a household needs; revisit when someone asks who opened a link); storing the token so the app can show it again (a database leak would then hand out every shared recording); a public feed or index of shared notes.
- Reverse when: people want a link that expires by itself, or to see whether a link was opened (then links get rows of their own with an expiry and a counter).

## D-72 An invitation link describes itself, and Better Auth logs through Effect

- Status: accepted, requested by owner (2026-12-12) after the first-memo walkthrough (D-67).
- Decision: `describeInvitation` (`POST /browser/welcome/invitations/describe`, read-only, on the guest `invitationApi` and the CLI) returns the address an invitation is bound to, or null, and whether accepting it creates the workspace's first account. The welcome page uses it to fill in and lock a bound address, to greet the first admin instead of saying "You've been invited", and to say a used or expired link is dead before anyone types. It is POST so the token stays out of request logs and URLs.
- Exposure: it tells the holder of a valid token what the invitation already enforces on accept (`InvitationEmailMismatch` names the address). A wrong or used token gets `InvitationNotFound`, as accept does.
- Logging: Better Auth's logger now goes through `Effect.logWithLevel`, minus its "Base URL could not be determined" warning. Without `MURMUR_WEB_URL`, murmur deliberately takes the origin from each request (`trustedOrigins: ownOrigin`), so the warning told every newcomer about a problem they did not have. `MURMUR_WEB_URL` stays optional: on the machine itself `http://localhost:3000` needs no address, and which HTTPS proxy fronts murmur is the host's choice.
- Rejected: making `MURMUR_WEB_URL` required (breaks the at-the-machine path and forces an address on people who do not need one); Better Auth's dynamic `baseURL.allowedHosts` (needs the host list we do not have without the variable).
- Reverse when: Better Auth needs a base URL for a flow murmur adopts, such as OAuth callbacks (then require the variable for that flow).

## D-73 Whisper servers get the dictionary as a prompt

- Status: accepted, requested by owner (2026-12-12); amends D-57.
- Decision: `MURMUR_TRANSCRIBER_DICTIONARY` chooses how the dictionary reaches the speech provider: `prompt` (the default), which sends the terms as a Whisper prompt, `Ignaś, Ezra, Gabi.`, on every request, once per candidate language, or `keyterms` (D-57). Speaches answers 200 to `keyterms[]` and ignores it (D-67), and the quick start and the old `whisper-1` default both run Whisper, so the prompt is the default everywhere; hosted models that support keyterms, such as Voxtral through OpenRouter, need `MURMUR_TRANSCRIBER_DICTIONARY=keyterms`. The changeset says so for existing installs. A refused prompt falls back like refused keyterms: a warning, then the note without the dictionary.
- Evidence (2026-12-12, Speaches 0.8.3-cpu, `Systran/faster-whisper-small`, espeak-ng speech, prompt "Ignaś, Ezra, Gabi, Pilarczyk."): "Ignash" and "Ignaz" became "Ignaś" in English sentences; a Polish sentence that looped "I tak, i tak…" without the prompt came back as "Ignaś, Igam, i poszli nim ze mną, a spacer do lasu." (still poor, but no loop); with `language=en` and `verbose_json`, "Gabby" became "Gabi". "Pilarczyk" spoken by the English voice stayed "pillar kick". A sentence without names and eight seconds of silence came back the same with and without the prompt, also with `vad_filter=false` (only Whisper's usual "You" on silence); no term leaked into a transcript. Through murmur itself (the Compose stack built from this change, dictionary "Ignaś, Ezra, Gabi" set with `setDictionary`, uploads with a device token), the same two English clips came back "…happy birthday to Ignaz." and "…Ignash and Ezra… Gabby…" with an empty dictionary and "…Happy Birthday to Ignaś." and "…Ignaś, and Ezra… Gabi…" with it. Synthetic speech, not family recordings.
- Why a setting and not both fields: D-57 found the prompt ignored or leaking into the text on some hosted models, so those installs keep keyterms by setting the variable.
- Rejected: detecting Whisper servers from the URL or model name (guesswork); sending the dictionary as a sentence ("Names: …"), which Whisper is more likely to copy into short notes.
- Reverse when: Speaches supports `keyterms` (then the default can go back to `keyterms`), or a prompt is seen leaking into a family recording.

## D-74 Search forgives typos, accents, and word endings, and shows where it matched

- Status: accepted, requested by owner (2026-12-12) after "kupa" showed an empty list before its result, and missed notes that said "kupę".
- Decision: the index is `notes_search` (migration `0012_fold_search_index`, copied from `notes_fts`, then `notes_fts` is dropped), tokenized `unicode61 remove_diacritics 2` with no Porter stemmer: Porter only stems English, and most notes are Polish. An `fts5vocab` table, `notes_search_vocab`, exposes its terms.
- A search runs in two passes. First the words as typed, accents folded, the last word as a prefix; if that fills the limit, it is the answer. Otherwise the store reads the vocabulary terms that start with each word's first letter (a range on the vocabulary's own index, at most 20,000 rows) and keeps, per word, up to 24 terms within a Damerau–Levenshtein distance of 1 (4–7 letters) or 2 (8 or more), or sharing a stem of at least four letters with at most three letters different after it ("kupa" finds "kupę"; "budzet" finds "budżecie"). Every word must match one of its terms. Exact hits come first, then near ones, both by BM25 weighting title 6, transcript 1, tags 3, summary 2.
- `searchNotes` returns `SearchHit`s: the note plus an `excerpt`, FTS5's `snippet()` of the best column split into parts with the matching ones marked. The browser shows hits in rank order with the excerpt highlighted, says "Searching…" while the first result loads, dims stale hits while the next query runs, and names the query when nothing matches.
- Query plans (real vault): vocabulary `SCAN v VIRTUAL TABLE INDEX 1539:` (the term range is passed to fts5vocab, not scanned); match `SCAN f VIRTUAL TABLE INDEX 0:M5`, `SEARCH o USING INDEX sqlite_autoindex_notes_1 (id=?)`, temp B-tree for the BM25 order, bounded by the limit.
- Evidence: `packages/vault/test/local-vault.test.ts` "search" covers exact before near, accent folding both ways, a transposition, a two-word query, an AND that must fail, another person's private note staying hidden, and the excerpt parts; planting `MAX_EXPANSIONS = 0` fails it. `apps/web/test/timeline-page.test.ts` covers the searching state, rank order over date order, the highlight, and the no-match text.
- Rejected: the `trigram` tokenizer (three-letter grams cannot match "kupa" to "kupę" once folding leaves "kupe", it triples the index, and it cannot rank by word); `spellfix1` (a loadable extension `node:sqlite` and Durable Objects do not ship); embeddings (needs a provider and a vector store per workspace for a family archive); fuzzy matching in the browser (the browser holds one page of notes, not the archive).
- Reverse when: the vocabulary of one first letter passes 20,000 terms in a real workspace (then index terms by length or trigram), or a language with real stemming support becomes the main one (then add its stemmer to the tokenizer).

## D-75 The product is called Fonoteka; the technical names stay `murmur` for now

- Status: accepted, requested by owner (2026-12-12). Entries above this one keep the name they were written under.
- Why: "murmur" is shared with other voice-note and dictation tools, one of them close in name. Fonoteka is the Polish word for a sound archive, which is what D-66 says the product is.
- Decision: everything a person reads says Fonoteka, capitalised, with one spelling everywhere: the wordmark, page titles, the home-screen name, every English and Polish string (in Polish it is feminine and declines: Fonoteki, Fonotece, Fonotekę), error messages from the server, the OpenAPI title, the Better Auth app name, README, VISION, the self-hosting guide, the pending changesets, and the release titles in CI.
- Unchanged, because each breaks an existing install or needs the owner to act outside the repository: the `MURMUR_*` environment variables, the `@murmur/*` packages, the `murmur` CLI command and its log prefix, the MCP server name, the Compose service and `murmur-data` volume, the `ghcr.io/peelar/murmur` image and the GitHub repository, the release archive name, the Alchemy stack name, and the `murmur.locale` browser storage key. Commands in the docs therefore still say `murmur`.
- Icons and screenshots: the app icons are a Newsreader capital "F" with the terracotta dot on the baseline, in the colours of the "m" they replace. The five README screenshots were retaken from a demo vault with invented notes.
- Reverse when: the owner renames the repository and image; then rename the technical names in one release, accepting `MURMUR_*` as aliases for at least one version so a running server keeps its settings.

## D-76 The technical names are Fonoteka too; the old ones are read where data or settings depend on them

- Status: accepted, requested by owner (2026-12-12, "rename everything"); amends D-75, whose "Unchanged" list no longer holds.
- Decision: the packages are `@fonoteka/*`, the settings `FONOTEKA_*`, the command and its log prefix `fonoteka`, the MCP server name `fonoteka`, the browser client slices `fonoteka-browser`, `fonoteka-admin`, `fonoteka-invitations`, and `fonoteka-shared` (still named for their `HttpApi` ids, D-53), the release archive `fonoteka-linux-x64.tar.gz`, the Compose service `fonoteka` with the volume `fonoteka-data`, and the Alchemy stack `Fonoteka`.
- Still read under the old name, because a running server or a person's files depend on it: every `MURMUR_*` setting (`apps/cli/src/environment.ts` looks a `FONOTEKA_X` up as `MURMUR_X` when it is unset; `serve` logs one line while any `MURMUR_*` variable exists), `MURMUR_WEB_URL` in the Vite dev proxy, the `murmur.locale` language choice in the browser, and an export directory's `.murmur-export` folder, which the next export renames. `compose.yaml` passes `MURMUR_TRANSCRIBER_URL` and `MURMUR_TRANSCRIBER_MODEL` from an old `.env` into the new names.
- Waiting on the owner: the repository is still `peelar/murmur`, because the agent's GitHub token may not rename it (403). Until it is renamed, links and the quick start keep the old address and `compose.yaml` keeps `ghcr.io/peelar/murmur:main`, which `image.yml` names after the repository. After the rename, change both to `peelar/fonoteka` in one commit; GHCR does not redirect, so the first build under the new name must finish, and the new package must be public, before the README points at it.
- Not carried over, each with a reason: the Compose volume (Compose cannot alias a volume, so the upgrade is one copy command in `docs/self-hosting.md`, rehearsed on 2026-12-12: an account, a private note, and its recording made by the published `murmur:main` image read back unchanged, with the same session cookie, from an image assembled from this change, with `MURMUR_WORKSPACE` still in `.env`); the "new from the family" marks under `murmur/note-marks` (a reset shows nothing as new, which is harmless); the service-worker cache (the worker already deletes caches it does not own).
- Not declared in `.env.schema`: the old names. Varlock validates the new ones; an old name reaches the server only through the real environment or a Compose `.env`.
- Entries above this one keep the names they were written under. `apps/cli/CHANGELOG.md` keeps its history; only its heading changed, because Changesets appends under it.
- Rejected: keeping a `murmur` command beside `fonoteka` (nothing installs the bin onto a PATH; people run `node fonoteka/dist/cli.js` or the container); a `FONOTEKA_DATA_VOLUME` setting to point Compose at the old volume (a permanent knob for a one-time move).
- Remove when: two releases after the one that carries this change, drop `withFormerNames`, the notice, the Compose fallbacks, the locale fallback, and the export-folder rename together.

## D-77 Tapping Record starts recording; opening the page at `#/record` does not

- Status: accepted, requested by owner (2026-12-13).
- Decision: the record button (floating on phones, in the top bar on desktop) opens the recorder already asking for the microphone. The sheet stays for the clock, Stop, and the choice to keep or discard. `App` marks its model `navigated` on the first route change and passes it to `Recorder` as `startsAtOnce`.
- A page that boots at `#/record` (a reload, a restored tab, a bookmark) shows the sheet with a short Record button instead, because no one has tapped anything in that page yet and a microphone must not turn on by itself.
- Evidence: `apps/web/test/record-view.test.ts` covers both arrivals through `App`.
- Reverse when: accidental taps on the floating button turn out to be common (then give a running take a one-tap discard before restoring the extra step).

## D-78 The page policy allows inline style attributes, not inline style elements

- Status: accepted, requested by owner (2026-12-13).
- Why: `effect/ui/kit` positions dialogs, drawers, and menus through `style` attributes. `style-src 'self'` dropped them, so a dialog's portal showed as a 15 px bordered box in the middle of the screen. Vite's dev server sends no policy, so this was visible only in what `serve` ships.
- Decision: the Content-Security-Policy in `apps/cli/src/surfaces.ts` adds `style-src-attr 'unsafe-inline'`. `style-src 'self'` still refuses `<style>` elements and other origins' stylesheets, and `script-src 'self'` is unchanged.
- Rejected: `style-src 'unsafe-inline'` (also admits `<style>` elements); repeating the kit's styles in our CSS (copies its internals, and its values change at run time); hashes (the values are computed per element).
- Reverse when: the kit applies these styles through the CSSOM, which the policy never blocks.

## D-79 Keep Record in the header on phones

- The floating microphone covered durations and sharing labels in the timeline and could sit over the transcript. The header stays visible while either pane scrolls and has space for a 44 px microphone button.
- Record still starts on the first tap (D-77). The player stays at the bottom of the phone screen. The selected desktop row uses a raised background and shadow, and the transcript heading groups its editing controls.
- Reverse when one-handed capture proves difficult from the header and a bottom control can keep the reading area clear.

## D-80 Put phone navigation and Record in a bottom action bar

- Status: accepted, requested by owner (2026-12-14); reverses D-79's phone header placement while keeping the note-reader polish from `be3e9fb` and `24fcc3e`.
- Why: a floating bottom-right button covered durations, sharing labels, and transcripts (D-79), while a 44 px header icon was too small and hard to reach one-handed for the main action of a voice-note app.
- Decision: below `1024px`, `.topbar` becomes a quiet centered `Fonoteka.` masthead (expanding the search bar directly underneath it when Search is opened, above the on-screen keyboard), and `.nav-actions` sits as a grounded flex footer (`Search` or `Notes` · centered 48 px `● Record` pill · `Account` menu with `sideOffset: 6` so it flips upward cleanly). Because the scrolling timeline and settings panes sit in the flex region above `.nav-actions`, nothing overlaps. Opening a note (`.panes[data-open]`) hides `.nav-actions` so the docked `.player` owns the bottom rail cleanly. Desktop keeps the single top bar unchanged.
- Evidence: `apps/web/test/settings-page.test.ts` covers toggling search, active search state, the Record link, and the Notes link outside the timeline.
- Reverse when: the bottom bar takes too much vertical height on small phones (then consider a single-button bottom dock or a timeline-only centered floating pill).

## D-81 The correction guard also checks that a changed word resembles the word it replaces

- Status: accepted, from an owner report (2026-12-18); tightens D-62's guard.
- Found: a family note opened with "Ezra nie jest groźny" where the audio says "Karmel". D-62's guard asked only that a changed word share a stem with a dictionary term, so a correction that swapped any word for a dictionary word passed. Which step wrote "Ezra" on that note (the transcriber's dictionary prompt or the corrector) was not checked; the guard had the hole either way.
- Decision: `acceptedCorrection` also requires the changed word to sound like the original word. Both are lowercased, stripped of diacritics (and ł → l), and the edit distance between them must be at most half the longer word's length. Ignasz→Ignaś (1 of 6), bezry→Ezry (1 of 5), and Ezra→Ezry (1 of 4) still pass. Karmel→Ezra (5 of 6) and kto→Ezry (4 of 4) do not, so the note keeps the model's transcript.
- Reverse when: the logs show the guard rejecting real mishearings whose spelling is far from the term (then compare sounds, not letters).

## D-82 Choose the audience before keeping a recording

- Decision: the recorder shows Only me and Shared collection together before Keep. Every new take starts at Only me. The recorder and the Share menu use the same audience descriptions; link sharing remains a separate action on a saved note.
- Shared collection means everyone in the workspace, whether they are family, friends, or colleagues. The recorder sends the existing visibility value to `captureNote`; the vault remains the authority for who can read a note. No existing note changes audience.
- Revisit when a group needs independent audiences in one workspace. Define collection membership and access before adding a collection picker; tags alone do not restrict who can listen.

## D-83 Welcome people to the voice collection

- The invitation page introduces the shared collection and explains that recordings start private. First-time setup explains the admin role. Show the form only after the server confirms the link so people with a used or expired invitation get the next step before entering personal details.
- A valid link shows the inviting person’s current display name. For operator links without a recorded sender, use the admin name only if that admin is the sole remaining account that predates the invitation. Otherwise use a neutral welcome. Revisit this rule if operators can choose a sender.
- Each description reads one pending invitation and at most two people in creation order. SQLite EXPLAIN QUERY PLAN on a local workspace used the unique token index, the people primary key for the left join, and people_by_created for the two-row limit.

## D-84 A model suggests tags; an admin adds them

- Status: accepted, requested by owner (2026-12-23); takes the path D-30 left open ("a separate, labelled suggestion path") and adds the `TagSuggester` port to core.
- Problem: tags are written by hand (D-35), and with one tag, Family, nearly every note is filed under it. Jev cannot help: it answers yes or no about tags it is given and does not write strings (D-25). Proposing a tag needs a language model that sees many notes at once.
- Decision: `TagSuggester` gets the latest 200 readable notes (title, and the summary or the first 500 characters of the transcript), the tags in use, and the dismissed names, and returns proposed tags with the notes each fits. `packages/suggest` asks an OpenAI-compatible chat model, enabled by `FONOTEKA_TAG_SUGGESTER_API_KEY`. The rules hold in core whatever the model returns (`acceptedSuggestions`): at most six, each fitting at least three of the notes read and at most half of them, none already used or dismissed, and never more than the 24-tag list has room for.
- Cadence: `serve` looks hourly and scans an admin's notes when the last scan is seven days old and a newer note exists; after a failure, or while there are fewer than six transcribed notes, it looks again after a day. The time of the last scan is stored, so restarts do not repeat it. `suggestTags` scans at once.
- Applying: nothing is filed until an admin accepts. Accepting adds the tag to the taxonomy and to the notes it was suggested for, in one transaction, and appends `suggested:<model>` to those notes' classification model. Later notes go through Jev like any other tag. A note keeps at most eight tags.
- Privacy: suggestions belong to one reader (an admin, or the operator on the CLI). Each scan reads only what that person can read (D-49), and reading or accepting checks again, so a note made private since the scan drops out. A tag's name and description become visible to the workspace when it is added; the self-hosting guide says so. Devices and MCP cannot call any of it.
- Data: `tag_scans`, `tag_suggestions`, and `tag_suggestion_notes` are derived and replaced by each scan. `dismissed_tags` is a person's choice and is kept. EXPLAIN QUERY PLAN: every read searches a primary key by reader; a suggestion's notes join `notes` by id.
- Page: suggestions are rows of the tag list itself, after the saved tags, with a dashed border and the word Suggested; the owner found a separate box strange (2026-12-23). Each is one line, its name and note count, with icon buttons to dismiss or add it. The description and up to three example notes open on request; the owner found them too long to show by default (2026-12-23). Saved tags use the same row: the description opens for editing, and the bin removes the tag.
- Order: the page no longer reorders tags (it could since D-35), because the owner asked why it could (2026-12-23). The stored order stays, and decides only the order of the timeline's tag filter and which tag Jev lists first when two are equally likely. New tags go last; `setTaxonomy` can still set another order.
- Rejected: applying tags without asking (free-form tags drifted in D-30); a second classifier that files old notes on accept (the model has already named them); a badge or notification (VISION: nothing asks for a review).
- Unmeasured: the numbers above (200, 500, three, half, six, seven days) are guesses, and no real model has been asked yet, because the OpenRouter key in the development environment had expired. Tests and the browser check used a stand-in provider.
- Reverse when: suggestions are mostly dismissed (change the prompt or model first), or an archive outgrows 200 recent notes (sample across years).
