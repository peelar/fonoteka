import type { Dictionary } from "./dictionary.js";

const STEM_LENGTH = 3;

const lettersOf = (word: string) =>
  (word.match(/[\p{L}\p{M}\p{N}'’-]+/gu) ?? []).join("");

const punctuationOf = (word: string) =>
  word.replaceAll(/[\p{L}\p{M}\p{N}'’-]/gu, "");

const stemOf = (word: string) => word.toLocaleLowerCase().slice(0, STEM_LENGTH);

const plain = (word: string) =>
  word
    .toLocaleLowerCase()
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll("ł", "l");

const distance = (from: string, to: string) => {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);

  for (let row = 0; row < from.length; row += 1) {
    const current = [row + 1];

    for (let column = 0; column < to.length; column += 1) {
      current.push(
        Math.min(
          (previous[column + 1] ?? 0) + 1,
          (current[column] ?? 0) + 1,
          (previous[column] ?? 0) + (from[row] === to[column] ? 0 : 1)
        )
      );
    }

    previous = current;
  }

  return previous[to.length] ?? 0;
};

const soundsAlike = (original: string, word: string) => {
  const from = plain(original);
  const to = plain(word);

  return distance(from, to) * 2 <= Math.max(from.length, to.length);
};

const formOfTerm = (word: string, dictionary: Dictionary) =>
  dictionary.some((term) =>
    term.length < STEM_LENGTH || word.length < STEM_LENGTH
      ? term === word
      : stemOf(term) === stemOf(word)
  );

export const acceptedCorrection = (
  transcript: string,
  corrected: string,
  dictionary: Dictionary
): string | null => {
  const before = transcript.trim().split(/\s+/u);
  const after = corrected.trim().split(/\s+/u);

  if (before.length !== after.length) {
    return null;
  }

  let changed = false;

  for (const [index, word] of after.entries()) {
    const original = before[index] ?? "";

    if (word === original) {
      continue;
    }

    const letters = lettersOf(word);

    if (
      punctuationOf(word) !== punctuationOf(original) ||
      letters === "" ||
      !formOfTerm(letters, dictionary) ||
      !soundsAlike(lettersOf(original), letters)
    ) {
      return null;
    }

    changed = true;
  }

  if (!changed) {
    return null;
  }

  let word = 0;

  return transcript
    .trim()
    .split(/(?<gap>\s+)/u)
    .map((piece) => {
      if (/^\s+$/u.test(piece)) {
        return piece;
      }

      const replacement = after[word] ?? piece;
      word += 1;

      return replacement;
    })
    .join("");
};
