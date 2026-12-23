import { expect, it } from "@effect/vitest";
import { normalizeTags } from "@fonoteka/core";
import { Effect, Schema } from "effect";

import {
  blankTag,
  effective,
  fromSaved,
  hasProblems,
  isDirty,
  problemsOf,
  toDefinitions,
} from "../src/app/tags/draft.js";
import type { DraftTag } from "../src/app/tags/draft.js";
import { slugOf } from "../src/app/tags/slug.js";
import type { TaxonomyEntry } from "../src/client/domain/taxonomy.js";

const saved: readonly TaxonomyEntry[] = [
  { description: "Parents", name: "Family", tag: "family", tone: "1" },
  { description: "Time outside", name: "Walks", tag: "walks", tone: "2" },
  { description: "The house", name: "Home", tag: "home", tone: "3" },
];

const row = (name: string, description = "About it"): DraftTag => ({
  ...blankTag(`new-${name}`),
  description,
  name,
});

it.effect.prop(
  "builds the same slug the server will, for any name",
  { name: Schema.String.check(Schema.isMaxLength(80)) },
  ({ name }) =>
    Effect.sync(() => {
      expect(slugOf(name)).toBe(normalizeTags([name]).at(0) ?? "");
    })
);

it.effect("starts clean from the saved tags, and notices any edit", () =>
  Effect.sync(() => {
    const draft = fromSaved(saved);

    expect(isDirty(draft, saved)).toBe(false);
    expect(hasProblems(problemsOf(draft))).toBe(false);
    expect(
      isDirty(
        draft.map((tag) =>
          tag.name === "Walks" ? { ...tag, description: "Outdoors" } : tag
        ),
        saved
      )
    ).toBe(true);
    expect(isDirty(draft.slice(0, 2), saved)).toBe(true);
    expect(isDirty([...draft, row("Kids")], saved)).toBe(true);
  })
);

it.effect("ignores a row the person added and left empty", () =>
  Effect.sync(() => {
    const draft = [...fromSaved(saved), blankTag("new-1")];

    expect(effective(draft)).toHaveLength(3);
    expect(toDefinitions(draft)).toHaveLength(3);
    expect(isDirty(draft, saved)).toBe(false);
    expect(hasProblems(problemsOf(draft))).toBe(false);
  })
);

it.effect("says what is wrong with a row, in words a person can act on", () =>
  Effect.sync(() => {
    const problems = problemsOf([
      row("Family"),
      row("family!"),
      row("   ", "has a description"),
      row("!!!"),
      row("Kids", "   "),
      row("x".repeat(33)),
      row("Fine", "y".repeat(281)),
    ]);

    expect(problems.map((problem) => problem.name)).toEqual([
      null,
      "Another tag already has this name.",
      "Name this tag.",
      "Use letters or numbers in the name.",
      null,
      "Keep names to 32 characters.",
      null,
    ]);
    expect(problems.map((problem) => problem.description)).toEqual([
      null,
      null,
      null,
      null,
      "Say what belongs in this tag.",
      null,
      "Keep it to 280 characters.",
    ]);
  })
);

it.effect("trims what it sends and keeps the order on screen", () =>
  Effect.sync(() => {
    expect(
      toDefinitions([row("  Walks "), row("Family", "  Parents  ")])
    ).toEqual([
      { description: "About it", name: "Walks" },
      { description: "Parents", name: "Family" },
    ]);
  })
);
