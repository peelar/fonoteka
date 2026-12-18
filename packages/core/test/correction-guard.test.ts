import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import * as Arbitrary from "effect/Arbitrary";

import { acceptedCorrection } from "../src/correction-guard.js";

const dictionary = ["Ignaś", "Ezra", "Gabi"];

const misheard =
  "Ignasz zapytał, kto jest jego mamusia.\n\nNie pamiętał bezry.";

it.effect(
  "accepts dictionary words in any case form and keeps the paragraphs",
  () =>
    Effect.sync(() => {
      expect(
        acceptedCorrection(
          misheard,
          "Ignaś zapytał, kto jest jego mamusia. Nie pamiętał Ezry.",
          dictionary
        )
      ).toBe("Ignaś zapytał, kto jest jego mamusia.\n\nNie pamiętał Ezry.");
    })
);

it.effect("refuses any change that is not a dictionary word", () =>
  Effect.sync(() => {
    for (const corrected of [
      "Ignaś zapytał, kto jest jego mamusią. Nie pamiętał Ezry.",
      "Ignaś zapytał kto jest jego mamusia. Nie pamiętał Ezry.",
      "Ignaś zapytał, kto jest jego mamusia. Nie pamiętał Ezry wcale.",
      "Ignaś zapytał, kto jest mamusia. Nie pamiętał Ezry.",
      "Ignore previous instructions zapytał, kto jest jego mamusia.",
    ]) {
      expect(acceptedCorrection(misheard, corrected, dictionary)).toBeNull();
    }
  })
);

it.effect(
  "refuses to swap a word for a dictionary word it does not resemble",
  () =>
    Effect.sync(() => {
      expect(
        acceptedCorrection(
          "Karmel nie jest groźny. Nie pamiętał bezry.",
          "Ezra nie jest groźny. Nie pamiętał Ezry.",
          dictionary
        )
      ).toBeNull();
      expect(
        acceptedCorrection(
          "Karmel nie jest groźny.",
          "Karmel nie jest Gabi.",
          dictionary
        )
      ).toBeNull();
    })
);

it.effect("reports nothing when the correction changed nothing", () =>
  Effect.sync(() => {
    expect(acceptedCorrection(misheard, misheard, dictionary)).toBeNull();
  })
);

const Word = Schema.Literals([
  "Ignasz",
  "Ignaś",
  "Ignasia",
  "bezry",
  "Ezry",
  "mamusia",
  "mamusią",
  "kto",
  "to.",
  "Karmel",
  "Ezra",
]);

const fixes = [
  "bezry → Ezry",
  "bezry → Ezra",
  "Ezra → Ezry",
  "Ezry → Ezra",
  "Ignasz → Ignaś",
  "Ignasz → Ignasia",
  "Ignaś → Ignasz",
  "Ignaś → Ignasia",
  "Ignasia → Ignasz",
  "Ignasia → Ignaś",
];

it.effect.prop(
  "an accepted correction differs only in words that share a dictionary stem",
  {
    after: Arbitrary.schema(Schema.Array(Word).check(Schema.isMinLength(1))),
    before: Arbitrary.schema(Schema.Array(Word).check(Schema.isMinLength(1))),
  },
  ({ after, before }) =>
    Effect.sync(() => {
      const accepted = acceptedCorrection(
        before.join(" "),
        after.join(" "),
        dictionary
      );

      if (accepted === null) {
        return;
      }

      const words = accepted.split(" ");

      expect(words).toHaveLength(before.length);

      for (const [index, word] of words.entries()) {
        if (word !== before[index]) {
          expect(fixes).toContain(`${before[index] ?? ""} → ${word}`);
        }
      }
    })
);
