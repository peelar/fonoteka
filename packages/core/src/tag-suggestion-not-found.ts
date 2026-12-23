import { Schema } from "effect";

export class TagSuggestionNotFound extends Schema.TaggedError<TagSuggestionNotFound>()(
  "TagSuggestionNotFound",
  { tag: Schema.String }
) {
  override get message(): string {
    return `No suggested tag "${this.tag}" is waiting. List the suggestions to see what is.`;
  }
}
