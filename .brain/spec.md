# Fonoteka v1 spec

Fonoteka is an API-first voice-note vault. A client records a thought and sends the audio. The server stores it, transcribes it, classifies it, and links it to related notes. Any client can read the vault back over HTTP or MCP.

Decisions referenced as D-n live in [decisions.md](./decisions.md).

## Terms

| Term | Meaning |
| --- | --- |
| Workspace | One vault. One SQLite database and one audio directory (D-7). |
| Note | One captured recording plus everything derived from it. |
| Capture | The source facts of a note: audio bytes and device metadata. Immutable (D-5). |
| Derivation | A transcript, title, tag set, or link computed from a capture by a named model and version. |
| Device | A client that holds a device token for one workspace (D-9). |
| Operator | The person who runs the server and uses the CLI. |

## Capabilities

Every row is one contract with one handler, projected to every listed surface (D-3).

| Name | HTTP | Surfaces | Milestone | Notes |
| --- | --- | --- | --- | --- |
| `captureNote` | `POST /notes` (raw `audio/wav` body, other fields in the query) | HTTP, MCP, CLI | built | Idempotent by `idempotencyKey` (D-6). Enqueues processing. |
| `getNote` | `GET /notes/:noteId` | HTTP, MCP, CLI | built | Capture, state, transcript, title, summary, tags. |
| `listNotes` | `POST /listNotes` | HTTP, MCP, CLI | built | Keyset paging by `(receivedAt, id)`, limit 1–100. |
| `getNoteAudio` | `GET /notes/:noteId/audio` (raw `audio/wav`) | HTTP, MCP, CLI | built | Original recording. |
| `searchNotes` | `GET /search?query=&limit=` | HTTP, MCP, CLI | built | FTS5 with stemming and prefix match (D-14). |
| `listTaxonomy` | `GET /taxonomy` | HTTP, MCP, CLI | built | Workspace tag names, descriptions, slugs, and stable colours in saved order (D-35). |
| `setTaxonomy` | `PUT /taxonomy`, browser only | CLI, browser | built | Atomically replace workspace tags; empty disables classification. Devices and MCP cannot write (D-35). |
| `listTagSuggestions` / `suggestTags` | `GET`/`POST /browser/admin/tag-suggestions` | CLI, browser (admins) | built | Tags suggested to the caller from notes they can read; `suggestTags` scans now, `serve` scans weekly (D-84). |
| `acceptTagSuggestion` / `dismissTagSuggestion` | `POST /browser/admin/tag-suggestions/:tag/accept`, `DELETE /browser/admin/tag-suggestions/:tag` | CLI, browser (admins) | built | Accept adds the tag and files its existing notes; dismiss keeps it from returning (D-84). |
| `editTranscript` | `PUT /browser/notes/:noteId/transcript` | CLI, browser | built | Store a person's correction beside the model's transcript; the note and search show it until a requested re-transcription. Author, or an admin for an authorless note (D-59). |
| `discardTranscriptEdit` | `DELETE /browser/notes/:noteId/transcript/edit` | CLI, browser | built | Drop a person's correction so the note shows the model's text again (D-62). |
| `reprocessNote` | `POST /browser/notes/:noteId/reprocess` | CLI, browser | built | Re-transcribe on request; a person's correction stays shown and the new text waits as `newTranscript` (D-62). |
| `getWorkspaceSettings` / `setWorkspaceSettings` | `GET`/`PUT /browser/admin/settings` | CLI, browser (admins) | built | Workspace settings: `correctTranscripts`, plus the configured correction model (D-62). |
| `listDictionary` | `GET /browser/admin/dictionary` | CLI, browser (admins) | built | Workspace terms the transcriber is asked to spell as written, in saved order (D-57). |
| `setDictionary` | `PUT /browser/admin/dictionary` | CLI, browser (admins) | built | Replace the dictionary: up to 100 distinct terms of up to 100 characters; empty sends none. Devices and MCP cannot read or write it (D-57). |
| `issueDeviceToken` | none | CLI | built | Approval-gated. Shows the secret once (D-18). |
| `revokeDevice` | none | CLI | built | Approval-gated. |
| `deleteNote` | `DELETE /notes/:noteId`, browser projection only | CLI, browser | built | Approval-gated. Removes the capture, its derivations, and its recording; idempotent. The browser's confirmation dialog is the approval; devices and MCP cannot call it (D-29, D-33). |
| `listDevices` | none | CLI | built | Read-only. |
| `reprocessNote` | none | CLI | built | Approval-gated. Rebuild a ready/failed note with current models and wait for completion (D-42). |
| `noteNeighbors` | `GET /notes/:noteId/neighbors` | HTTP, CLI, MCP | not built | Stored edges only; needs link derivation (D-14). |
| `exportVault` | none | CLI | built | Approval-gated, operator only. Writes each note as `<year>/<date time> <title>.md` with its recording beside it into a named directory; includes private notes unless `--excludePrivate`; rerunnable (D-15, D-70). |
| `createShareLink` | `POST /browser/notes/:noteId/share-link` | CLI, browser | built | Approval-gated. The author (or an admin for an authorless note) makes the note's one link; it also shares the note with the workspace. A new link replaces the old one and `setNoteVisibility` switches it off. Shows the token once; devices and MCP cannot call it (D-71). |
| `getSharedNote` / `getSharedNoteAudio` | `GET /browser/shared/notes/:token`, `GET /browser/shared/notes/:token/audio` | CLI, browser (no session) | built | What a guest with a link gets: title, summary, transcript, recorder name, time, duration, state, and the recording. An unknown or switched-off token is `ShareLinkNotFound` (D-71). |

Expected failures are Schema tagged errors on the contract: `InvalidNoteInput`, `NoteNotFound`, `UnsupportedAudio`, `AudioTooLarge`, `WorkspaceNotFound`, `Unauthenticated`, `VaultUnavailable`.

## Browser client

`GET /` serves the notes browser built from `apps/web` (Effect UI, Vite; D-65). It has three views: Tags (add tags, edit descriptions, remove, and save the workspace taxonomy), Field (every note by day, a weekly strip on phones, tag/date/search filters in the URL) and Detail (transcript, waveform player, tags, notes that share tags). It projects `captureNote`, `listNotes`, `getNote`, `searchNotes`, `getNoteAudio`, `listTaxonomy`, `setTaxonomy`, and `deleteNote` under `/browser`; the note page has a Delete action that asks first. The timeline loads 40 notes and another 40 each time the end of the list comes on screen; tag counts, the recorder list, and D-69's strip and card are computed from the loaded notes. On the plain timeline (no search, tag, person, or Private/Shared filter) the list opens with "New from the family", at most three shared notes from other people that this browser has not opened, and one card that brings back a note recorded N years, six, three, or one month, or a week ago today; both are computed from the loaded notes, play in place through `getNoteAudio`, and are absent when they have nothing to show (D-69). People sign in with email and password through Better Auth (D-45); the session cookie is the browser's only credential. Notes are private by default and their author can share one with the workspace (D-55) or, through one link per note, with someone who has no account; the guest page at `#/s/:token` reads `/browser/shared` without a session (D-71). Account manages the person's details, language, and devices; admin Settings has tabs for people (invitations and password reset links under `/browser/admin`), tags, and the dictionary (D-47, D-65). Invitation and reset links are accepted under `/browser/welcome` (D-48, D-50). Audio is played from a temporary object URL. The ordinary device endpoints still require their own bearer tokens. Browser writes require a matching Origin. Over HTTPS, native microphone recording can be stopped, previewed, downloaded, and sent as 16 kHz mono 16-bit PCM WAV through `captureNote`. A recording keeps its capture key across upload retries. Import recordings (`#/import`, D-68) sends files a person already has through the same `captureNote` as private notes: the browser converts each to WAV, dates it from the MP4 movie header or else the file's modification time, and derives the capture key from the person and the file's bytes, so importing a file again creates nothing. Unsent audio lives only in page memory; navigation prompts before discarding it. The native MediaRecorder owns recording events, and the existing server processing machine owns durable note processing.

## Ports (owned by `packages/core`)

| Port | Job | Self-host adapter | Cloud adapter (M4) |
| --- | --- | --- | --- |
| `Vault` | Store and read notes, derivations, devices and taxonomy for a workspace | `packages/vault` on `sql-sqlite-node` | `packages/vault` on `sql-sqlite-do` inside a Durable Object |
| `AudioArchive` | Put and get immutable audio objects by key | `packages/audio` on the local file system | `packages/audio` on R2 |
| `Transcriber` | Audio bytes and the workspace dictionary to text with language and model id; picks among configured languages by confidence (D-31); sends the dictionary as `keyterms` (D-57) | `packages/transcribe` OpenAI-compatible | Workers AI |
| `Classifier` | Transcript to tags from the saved workspace list; off without tags (D-38) | `packages/classify`: Jev System One | same |
| `Corrector` | Transcript and dictionary to the transcript with misheard dictionary words in the right grammatical form; guarded so only dictionary words change (D-62) | `packages/correct`: OpenAI-compatible chat | same |
| `TagSuggester` | Recent note titles and excerpts, tags in use, and dismissed names to proposed tags with the notes each fits (D-84) | `packages/suggest`: OpenAI-compatible chat | same |
| `Summarizer` | Transcript to generated title and summary, independently optional (D-38) | `packages/summarize`: OpenAI-compatible text | same |

Core never imports an adapter (`no-core-adapters`). Apps choose adapters at composition.

## Data model (one workspace database)

```
notes            id (UUIDv7) PK, idempotency_key UNIQUE, device_id, duration_ms,
                 recorded_at, received_at, audio_key, content_type,
                 byte_length, sha256
note_states      note_id FK, state, attempt, failure, changed_at
                 (append-only receipts; latest row is current state)
transcripts      id PK, note_id FK, text, language, model, created_at
classifications  id PK, note_id FK, title, summary, model, created_at
taxonomy         tag PK, name, description, tone, position (indexed)
dictionary       term PK, position (indexed)
transcript_edits note_id PK, text, edited_by, edited_at
corrections      note_id PK, text, model, created_at
workspace_settings id PK (1), correct_transcripts
note_tags        note_id FK, tag, classification_id FK
tag_scans        reader PK, scanned_at, note_count, failure
tag_suggestions  (reader, tag) PK, name, description, model, position, created_at
tag_suggestion_notes (reader, tag, note_id) PK, position
dismissed_tags   (reader, tag) PK, name
links            from_note FK, to_note FK, kind (tag|similar), weight,
                 model, created_at
notes_fts        FTS5(note_id UNINDEXED, title, transcript)
devices          id PK, name, token_sha256, created_at, revoked_at
```

- `notes` holds source facts only (D-5). Everything else is derived and carries its model.
- The current derivation is the newest row per note. Old rows stay for comparison and rollback.
- Reads are bounded: every list has a limit and a keyset cursor (`bound-every-read`).

## Lifecycle (M2)

```
captured ──▶ transcribing ──▶ classifying ──▶ linking ──▶ ready
                 │                 │              │
                 └────────┬────────┴──────────────┘
                          ▼
                      retrying ──(attempts left)──▶ previous state
                          │
                          └──(exhausted)──▶ failed
```

- XState owns states; `fromEffect` actors do the work (D-12).
- Each transition appends a `note_states` row before the next actor starts.
- A missing transcriber leaves notes in `captured`; capture still succeeds (D-5).

## Workspace layout on disk (self-host)

```
<FONOTEKA_DATA_DIR>/
  workspaces/
    <workspaceId>/
      vault.sqlite
      audio/<noteId>.wav            (UUIDv7 ids sort by time)
```

## Configuration (declared in `.env.schema`)

| Variable | Default | Used by |
| --- | --- | --- |
| `FONOTEKA_DATA_DIR` | `./data` | vault, audio |
| `FONOTEKA_HOST` | `127.0.0.1` | `serve` (D-16) |
| `FONOTEKA_PORT` | `3000` | `serve` |
| `FONOTEKA_WORKSPACE` | `default` | CLI and MCP operator calls |
| `FONOTEKA_WEB_URL` | unset | Canonical HTTPS browser address |
| `FONOTEKA_AUTH_SECRET` | generated into `<data>/auth-secret` | Signs session cookies, sensitive |
| `FONOTEKA_TRANSCRIBER_URL` | unset (off) | transcribe (M2) |
| `FONOTEKA_TRANSCRIBER_API_KEY` | unset | transcribe (M2), sensitive |
| `FONOTEKA_TRANSCRIBER_MODEL` | `whisper-1` | transcribe (M2) |
| `FONOTEKA_JEV_API_KEY` | unset (off) | tag classification, sensitive |
| `FONOTEKA_TAG_SUGGESTER_URL` | `https://openrouter.ai/api/v1` | tag suggestions |
| `FONOTEKA_TAG_SUGGESTER_API_KEY` | unset (off) | tag suggestions, sensitive |
| `FONOTEKA_TAG_SUGGESTER_MODEL` | `google/gemini-3.6-flash` | tag suggestions |
| `FONOTEKA_SUMMARIZER_URL` | `https://openrouter.ai/api/v1` | generated text |
| `FONOTEKA_SUMMARIZER_API_KEY` | unset | generated text, sensitive |
| `FONOTEKA_SUMMARIZER_MODEL` | `deepseek/deepseek-v4.1-flash` | title and summary |

Jev tagging is independently optional (D-38). A nonblank `FONOTEKA_JEV_API_KEY` activates it; `FONOTEKA_JEV_URL` defaults to `https://openrouter.ai/api/v1` and `FONOTEKA_JEV_MODEL` to `typesafe/jev-1.14`. Its Noul answers above `FONOTEKA_JEV_THRESHOLD` (`0.5`) become tags, ranked by probability, up to eight matches. An empty taxonomy skips this module only.

The separate Summarizer is enabled by a nonblank FONOTEKA_SUMMARIZER_API_KEY and disabled when that key is absent or blank (D-39). It does not require tags or Jev. Neither module has a separate enable switch. It produces only a title and summary. The old `FONOTEKA_CLASSIFIER_*` settings and text-model tag fallback are removed. Both enabled results are assembled by ProcessingSteps and persisted once in the existing classifications row with both model identifiers; no new store or migration is introduced.

With summaries disabled, generated text remains absent. The browser displays Recording before transcription, then the opening transcript sentence capped at 80 characters plus an ellipsis when truncated. This presentation is computed and never written as source or generated text. Existing generated titles remain on historical notes.

## Status

| Milestone | Scope | State |
| --- | --- | --- |
| M0 | Template cut, docs, core contracts and ports, SQLite vault, filesystem archive, capture/get/list over CLI, HTTP, MCP | done |
| M1 | Raw audio upload, device tokens, `--host`, admin capabilities, `getNoteAudio`, Dockerfile | done |
| M2 | Transcriber port and OpenAI-compatible adapter, lifecycle machine with persisted states and boot-time resume | done, no retries |
| M3 | Classifier port and adapter, tags, FTS5 `searchNotes` | done; links and `noteNeighbors` not built |
| M4 | Cloud: Worker, Durable Object vault, R2 archive, Workers AI, root D1 + Better Auth, Alchemy Stack | not started (`apps/infra` is an empty Stack) |

## Known gaps

- No automatic retries. Operators can explicitly reprocess a ready/failed note from the CLI (D-42).
- Boot-time resume scans the configured workspace only, and capped at 100 notes.
- The device-token hash is compared as a plain string; the secret is 256 bits so timing attacks are not practical, but a constant-time compare is a cheap hardening.
- MCP and CLI run as the configured workspace without authentication; they are local operator surfaces.
- Device management is CLI-only by design (D-18).
- Cloud pieces (Durable Object vault, R2, Workers AI, tenancy) are designed behind the ports but not written.

## Open questions

- Should a device be able to read the vault, or only capture? Default: capture-only tokens; a `read` scope later.
- Does the ESP32 need streaming upload for long recordings, or is one body per recording enough? Measure memory on the device first.
- Embeddings for similarity: local model or API? Decide in M3 with a measurement.
