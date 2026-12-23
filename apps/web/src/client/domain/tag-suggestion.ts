import type { listTagSuggestionsContract } from "@fonoteka/core/contracts";
import { Query } from "effect/ui";

export const TagSuggestionsTag = Query.Tag("tag-suggestions");

export type TagSuggestions = typeof listTagSuggestionsContract.output.Type;
