import { Schema } from "effect";

export class TagSuggestionFailed extends Schema.TaggedError<TagSuggestionFailed>()(
  "TagSuggestionFailed",
  { reason: Schema.String }
) {
  override get message(): string {
    return `Tags could not be suggested: ${this.reason}`;
  }
}
