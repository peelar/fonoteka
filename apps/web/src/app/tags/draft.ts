import type {
  TagDefinition,
  TaxonomyEntry,
} from "../../client/domain/taxonomy.js";
import { t } from "../../client/i18n/messages.js";
import { slugOf } from "./slug.js";

export const MAX_TAGS = 24;

export const MAX_NAME = 32;

export const MAX_DESCRIPTION = 280;

export interface DraftTag {
  readonly description: string;
  readonly key: string;
  readonly name: string;
  readonly saved: TaxonomyEntry | null;
}

export interface Problems {
  readonly description: string | null;
  readonly name: string | null;
}

export const fromSaved = (
  entries: readonly TaxonomyEntry[]
): readonly DraftTag[] =>
  entries.map((entry) => ({
    description: entry.description,
    key: `saved:${entry.tag}`,
    name: entry.name,
    saved: entry,
  }));

export const blankTag = (key: string): DraftTag => ({
  description: "",
  key,
  name: "",
  saved: null,
});

const isBlankNew = (tag: DraftTag) =>
  tag.saved === null && tag.name.trim() === "" && tag.description.trim() === "";

export const effective = (draft: readonly DraftTag[]) =>
  draft.filter((tag) => !isBlankNew(tag));

export const toDefinitions = (
  draft: readonly DraftTag[]
): readonly TagDefinition[] =>
  effective(draft).map((tag) => ({
    description: tag.description.trim(),
    name: tag.name.trim(),
  }));

export const problemsOf = (draft: readonly DraftTag[]): readonly Problems[] => {
  const seen = new Set<string>();

  return draft.map((tag): Problems => {
    if (isBlankNew(tag)) {
      return { description: null, name: null };
    }

    const name = tag.name.trim();
    const slug = slugOf(name);
    const duplicate = slug !== "" && seen.has(slug);
    seen.add(slug);

    const nameProblem = (() => {
      if (name === "") {
        return t.tags.nameMissing;
      }

      if (name.length > MAX_NAME) {
        return t.tags.nameTooLong(MAX_NAME);
      }

      if (slug === "") {
        return t.tags.nameNoLetters;
      }

      return duplicate ? t.tags.nameDuplicate : null;
    })();

    const description = tag.description.trim();

    const descriptionProblem = (() => {
      if (description === "") {
        return t.tags.descriptionMissing;
      }

      return description.length > MAX_DESCRIPTION
        ? t.tags.descriptionTooLong(MAX_DESCRIPTION)
        : null;
    })();

    return { description: descriptionProblem, name: nameProblem };
  });
};

export const hasProblems = (problems: readonly Problems[]) =>
  problems.some(
    (problem) => problem.name !== null || problem.description !== null
  );

const fingerprint = (definitions: readonly TagDefinition[]) =>
  JSON.stringify(definitions.map((tag) => [tag.name, tag.description]));

export const isDirty = (
  draft: readonly DraftTag[],
  saved: readonly TaxonomyEntry[]
) =>
  fingerprint(toDefinitions(draft)) !==
  fingerprint(
    saved.map((entry) => ({ description: entry.description, name: entry.name }))
  );
