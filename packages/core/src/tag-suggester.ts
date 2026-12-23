import { Context, Effect, Layer } from "effect";

import type { NoteId } from "./note.js";
import { TagSuggestionFailed } from "./tag-suggestion-failed.js";
import type { TagDefinition } from "./taxonomy.js";

export interface NoteDigest {
  readonly id: NoteId;
  readonly text: string;
  readonly title: string;
}

export interface TagSuggestionRequest {
  readonly dismissed: readonly string[];
  readonly notes: readonly NoteDigest[];
  readonly tags: readonly TagDefinition[];
}

export interface ProposedTag extends TagDefinition {
  readonly noteIds: readonly NoteId[];
}

export interface TagProposals {
  readonly model: string;
  readonly tags: readonly ProposedTag[];
}

export class TagSuggester extends Context.Service<
  TagSuggester,
  {
    readonly model: string | null;
    readonly suggest: (
      request: TagSuggestionRequest
    ) => Effect.Effect<TagProposals, TagSuggestionFailed>;
  }
>()("@fonoteka/core/TagSuggester") {
  static readonly disabledLayer = Layer.succeed(this, {
    model: null,
    suggest: () =>
      Effect.fail(
        new TagSuggestionFailed({
          reason: "Set FONOTEKA_TAG_SUGGESTER_API_KEY to suggest tags.",
        })
      ),
  });
}
