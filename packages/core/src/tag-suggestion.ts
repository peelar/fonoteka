import { Option, Schema } from "effect";

import { EpochMillis, NoteIdSchema } from "./note.js";
import type { NoteId } from "./note.js";
import type { ProposedTag } from "./tag-suggester.js";
import { normalizeTags } from "./tags.js";
import { MAX_TAXONOMY_TAGS, TagDefinitionSchema } from "./taxonomy.js";

export const MIN_NOTES_PER_SUGGESTION = 3;

export const MIN_NOTES_TO_SUGGEST = MIN_NOTES_PER_SUGGESTION * 2;

export const MAX_TAG_SUGGESTIONS = 6;

export const TagScanSchema = Schema.Struct({
  at: EpochMillis,
  failure: Schema.NullOr(Schema.String).annotate({
    description: "Why the last scan failed, or null when it finished",
  }),
  noteCount: Schema.Int.annotate({
    description: "How many transcribed notes the last scan read",
  }),
});

export type TagScan = typeof TagScanSchema.Type;

export const TagSuggestionSchema = Schema.Struct({
  description: Schema.String,
  examples: Schema.Array(
    Schema.Struct({ id: NoteIdSchema, title: Schema.String })
  ).annotate({ description: "Up to three of the notes the tag would file" }),
  name: Schema.String,
  noteCount: Schema.Int.annotate({
    description: "How many existing notes accepting the tag would file",
  }),
  tag: Schema.String.annotate({
    description: "Normalized tag; pass it to accept or dismiss the suggestion",
  }),
});

export const TagSuggestionsSchema = Schema.Struct({
  minimumNotes: Schema.Int.annotate({
    description: "How many transcribed notes a scan needs to suggest anything",
  }),
  model: Schema.NullOr(Schema.String).annotate({
    description:
      "The model that suggests tags, or null when this server has none configured",
  }),
  scan: Schema.NullOr(TagScanSchema),
  suggestions: Schema.Array(TagSuggestionSchema),
});

export interface SuggestedTag extends ProposedTag {
  readonly tag: string;
}

export interface StoredTagSuggestions {
  readonly dismissed: readonly string[];
  readonly scan: TagScan | null;
  readonly suggestions: readonly SuggestedTag[];
}

export interface FinishedTagScan {
  readonly at: number;
  readonly model: string;
  readonly noteCount: number;
  readonly suggestions: readonly SuggestedTag[];
}

export interface FailedTagScan {
  readonly at: number;
  readonly failure: string;
  readonly noteCount: number;
}

const decodeDefinition = Schema.decodeOption(TagDefinitionSchema);

export const acceptedSuggestions = (
  proposed: readonly ProposedTag[],
  known: {
    readonly dismissed: readonly string[];
    readonly noteIds: readonly NoteId[];
    readonly tags: readonly string[];
  }
): readonly SuggestedTag[] => {
  const scanned = new Set(known.noteIds);
  const taken = new Set([...known.tags, ...known.dismissed]);
  const accepted: SuggestedTag[] = [];

  const room = Math.min(
    MAX_TAG_SUGGESTIONS,
    MAX_TAXONOMY_TAGS - known.tags.length
  );

  for (const proposal of proposed) {
    const definition = decodeDefinition(proposal);

    const tag = Option.isSome(definition)
      ? normalizeTags([definition.value.name]).at(0)
      : undefined;

    const noteIds = [...new Set(proposal.noteIds)].filter((id) =>
      scanned.has(id)
    );

    if (
      accepted.length < room &&
      Option.isSome(definition) &&
      tag !== undefined &&
      !taken.has(tag) &&
      noteIds.length >= MIN_NOTES_PER_SUGGESTION &&
      noteIds.length * 2 <= scanned.size
    ) {
      taken.add(tag);
      accepted.push({ ...definition.value, noteIds, tag });
    }
  }

  return accepted;
};
