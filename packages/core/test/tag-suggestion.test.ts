import { expect, it } from "@effect/vitest";
import { Effect } from "effect";

import { NoteIdSchema } from "../src/note.js";
import { isScanDue } from "../src/tag-suggestion-scan.js";
import { acceptedSuggestions } from "../src/tag-suggestion.js";

const noteIds = Array.from({ length: 9 }, (_, index) =>
  NoteIdSchema.make(`019b4a00-0000-7000-8000-00000000000${index}`)
);

const stranger = NoteIdSchema.make("019b4a00-0000-7000-8000-0000000000ff");

const proposal = (name: string, ids: readonly (typeof stranger)[]) => ({
  description: `About ${name}`,
  name,
  noteIds: ids,
});

const used = (count: number) =>
  Array.from({ length: count }, (_, index) => `used-${index}`);

const three = noteIds.slice(0, 3);

const names = (
  proposed: Parameters<typeof acceptedSuggestions>[0],
  known: { dismissed?: string[]; tags?: string[] } = {}
) =>
  acceptedSuggestions(proposed, {
    dismissed: known.dismissed ?? [],
    noteIds,
    tags: known.tags ?? [],
  }).map(({ name }) => name);

it.effect("keeps tags that fit three notes up to half of those read", () =>
  Effect.sync(() => {
    expect(
      names([
        proposal("Two", noteIds.slice(0, 2)),
        proposal("Three", three),
        proposal("Four", noteIds.slice(0, 4)),
        proposal("Five", noteIds.slice(0, 5)),
      ])
    ).toEqual(["Three", "Four"]);
  })
);

it.effect("counts only distinct notes that were read", () =>
  Effect.sync(() => {
    const [one, two] = noteIds;

    expect(one).toBeDefined();
    expect(
      names([
        proposal(
          "Repeated",
          [one, one, two].flatMap((id) => id ?? [])
        ),
        proposal("Invented", [...noteIds.slice(0, 2), stranger]),
      ])
    ).toEqual([]);
  })
);

it.effect("drops used, dismissed, repeated, and unusable names", () =>
  Effect.sync(() => {
    expect(
      names(
        [
          proposal("FAMILY!", three),
          proposal("Zakupy", three),
          proposal("Karmel", three),
          proposal("karmel", three),
          proposal("!!!", three),
          proposal("x".repeat(33), three),
        ],
        { dismissed: ["zakupy"], tags: ["family"] }
      )
    ).toEqual(["Karmel"]);
  })
);

it.effect("never suggests more tags than the workspace has room for", () =>
  Effect.sync(() => {
    const many = Array.from({ length: 8 }, (_, index) =>
      proposal(`Topic ${index}`, three)
    );

    expect(names(many)).toHaveLength(6);
    expect(names(many, { tags: used(22) })).toHaveLength(2);
    expect(names(many, { tags: used(24) })).toHaveLength(0);
  })
);

const DAY = 24 * 60 * 60 * 1000;

const at = 100 * DAY;

it.effect("scans weekly when there are new notes, and daily until then", () =>
  Effect.sync(() => {
    const done = { at, failure: null, noteCount: 30 };
    const few = { at, failure: null, noteCount: 5 };
    const failed = { at, failure: "HTTP 500", noteCount: 30 };

    expect(isScanDue(null, null, at)).toBe(false);
    expect(isScanDue(null, at, at)).toBe(true);
    expect(isScanDue(done, at + 1, at + 7 * DAY - 1)).toBe(false);
    expect(isScanDue(done, at + 1, at + 7 * DAY)).toBe(true);
    expect(isScanDue(done, at - 1, at + 30 * DAY)).toBe(false);
    expect(isScanDue(few, at + 1, at + DAY)).toBe(true);
    expect(isScanDue(few, at - 1, at + DAY)).toBe(false);
    expect(isScanDue(failed, at - 1, at + DAY - 1)).toBe(false);
    expect(isScanDue(failed, at - 1, at + DAY)).toBe(true);
  })
);
