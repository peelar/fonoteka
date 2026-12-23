import { Clock, Effect, Option } from "effect";

import { noteTitle } from "./note-title.js";
import type { Note, NoteCursor } from "./note.js";
import { People } from "./people.js";
import { TagSuggester } from "./tag-suggester.js";
import type { NoteDigest } from "./tag-suggester.js";
import { acceptedSuggestions, MIN_NOTES_TO_SUGGEST } from "./tag-suggestion.js";
import type { TagScan } from "./tag-suggestion.js";
import { normalizeTags } from "./tags.js";
import { Vault } from "./vault.js";
import { noteReader } from "./workspace.js";
import type { Caller, WorkspaceId } from "./workspace.js";

const SCAN_PAGE_SIZE = 100;

const SCAN_PAGES = 2;

const EXCERPT_LENGTH = 500;

const DAY_MS = 24 * 60 * 60 * 1000;

const PEOPLE_LIMIT = 100;

const digestOf = (note: Note): readonly NoteDigest[] => {
  const transcript = note.transcript?.trim() ?? "";
  const summary = note.summary?.trim() ?? "";

  return transcript === ""
    ? []
    : [
        {
          id: note.id,
          text: summary === "" ? transcript.slice(0, EXCERPT_LENGTH) : summary,
          title: noteTitle(note),
        },
      ];
};

const recentNotes = Effect.fn("recentNotes")(function* recentNotes(
  caller: Caller
) {
  const vault = yield* Vault;
  const digests: NoteDigest[] = [];
  let after = Option.none<NoteCursor>();

  for (let page = 0; page < SCAN_PAGES; page += 1) {
    const { next, notes } = yield* vault.listNotes(
      caller.id,
      SCAN_PAGE_SIZE,
      after,
      noteReader(caller)
    );

    digests.push(...notes.flatMap(digestOf));

    if (next === null) {
      return digests;
    }

    after = Option.some(next);
  }

  return digests;
});

export const scanForTags = Effect.fn("scanForTags")(function* scanForTags(
  caller: Caller
) {
  const vault = yield* Vault;
  const suggester = yield* TagSuggester;
  const reader = noteReader(caller);
  const notes = yield* recentNotes(caller);
  const tags = yield* vault.getTaxonomy(caller.id);
  const { dismissed } = yield* vault.getTagSuggestions(caller.id, reader);

  const proposals =
    suggester.model !== null && notes.length < MIN_NOTES_TO_SUGGEST
      ? { model: suggester.model, tags: [] }
      : yield* suggester
          .suggest({
            dismissed,
            notes,
            tags: tags.map(({ description, name }) => ({ description, name })),
          })
          .pipe(
            Effect.tapError((error) =>
              Effect.gen(function* recordFailure() {
                yield* vault.failTagScan(caller.id, reader, {
                  at: yield* Clock.currentTimeMillis,
                  failure: error.reason,
                  noteCount: notes.length,
                });
              })
            )
          );

  yield* vault.finishTagScan(caller.id, reader, {
    at: yield* Clock.currentTimeMillis,
    model: proposals.model,
    noteCount: notes.length,
    suggestions: acceptedSuggestions(proposals.tags, {
      dismissed: dismissed.flatMap((name) => normalizeTags([name])),
      noteIds: notes.map(({ id }) => id),
      tags: tags.map(({ tag }) => tag),
    }),
  });
});

export const isScanDue = (
  scan: TagScan | null,
  newestNoteAt: number | null,
  now: number
) => {
  if (scan === null) {
    return newestNoteAt !== null;
  }

  if (scan.failure !== null) {
    return now - scan.at >= DAY_MS;
  }

  const interval = scan.noteCount < MIN_NOTES_TO_SUGGEST ? DAY_MS : 7 * DAY_MS;

  return (
    newestNoteAt !== null && newestNoteAt > scan.at && now - scan.at >= interval
  );
};

const scanIfDue = Effect.fn("scanIfDue")(function* scanIfDue(caller: Caller) {
  const vault = yield* Vault;
  const reader = noteReader(caller);
  const { scan } = yield* vault.getTagSuggestions(caller.id, reader);
  const newest = yield* vault.listNotes(caller.id, 1, Option.none(), reader);
  const now = yield* Clock.currentTimeMillis;

  if (isScanDue(scan, newest.notes[0]?.receivedAt ?? null, now)) {
    yield* scanForTags(caller);
  }
});

export const runDueTagScans = Effect.fn("runDueTagScans")(
  function* runDueTagScans(workspace: WorkspaceId) {
    const suggester = yield* TagSuggester;

    if (suggester.model === null) {
      return;
    }

    const people = yield* People;
    const everyone = yield* people.list(workspace, PEOPLE_LIMIT);

    yield* Effect.forEach(
      everyone.filter(({ role }) => role === "admin"),
      ({ id, role }) =>
        scanIfDue({ deviceId: null, id: workspace, person: id, role }).pipe(
          Effect.catchTags({
            TagSuggestionFailed: (error) => Effect.logWarning(error.message),
            VaultUnavailable: (error) => Effect.logWarning(error.message),
          })
        ),
      { discard: true }
    );
  },
  // oxlint-disable-next-line promise/prefer-await-to-callbacks -- Oxlint mistakes this Effect handler for an async Promise callback.
  Effect.catchTag("VaultUnavailable", (error) =>
    Effect.logWarning(error.message)
  )
);
