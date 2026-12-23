import { Schema } from "effect";

export class TaxonomyFull extends Schema.TaggedError<TaxonomyFull>()(
  "TaxonomyFull",
  { maximum: Schema.Int }
) {
  override get message(): string {
    return `The workspace already has ${this.maximum} tags. Remove one before adding another.`;
  }
}
