import { implement } from "@fonoteka/capability/implement";
import { Effect, Option } from "effect";

import {
  acceptTagSuggestionContract,
  dismissTagSuggestionContract,
  listTagSuggestionsContract,
  suggestTagsContract,
} from "./contracts.js";
import { noteTitle } from "./note-title.js";
import { TagSuggester } from "./tag-suggester.js";
import { TagSuggestionNotFound } from "./tag-suggestion-not-found.js";
import { scanForTags } from "./tag-suggestion-scan.js";
import { MIN_NOTES_TO_SUGGEST } from "./tag-suggestion.js";
import type { SuggestedTag } from "./tag-suggestion.js";
import { TaxonomyFull } from "./taxonomy-full.js";
import { MAX_TAXONOMY_TAGS } from "./taxonomy.js";
import { Vault } from "./vault.js";
import { CurrentWorkspace, noteReader } from "./workspace.js";

const EXAMPLES = 3;

const describe = Effect.fn("describeSuggestion")(function* describeSuggestion({
  description,
  name,
  noteIds,
  tag,
}: SuggestedTag) {
  const caller = yield* CurrentWorkspace;
  const vault = yield* Vault;

  const notes = yield* Effect.forEach(noteIds.slice(0, EXAMPLES), (id) =>
    vault.getNote(caller.id, id)
  );

  return {
    description,
    examples: notes.flatMap(
      Option.match({
        onNone: () => [],
        onSome: (note) => [{ id: note.id, title: noteTitle(note) }],
      })
    ),
    name,
    noteCount: noteIds.length,
    tag,
  };
});

const runListTagSuggestions = Effect.fn("listTagSuggestions")(
  function* listTagSuggestions() {
    const caller = yield* CurrentWorkspace;
    const vault = yield* Vault;
    const { model } = yield* TagSuggester;

    const { scan, suggestions } = yield* vault.getTagSuggestions(
      caller.id,
      noteReader(caller)
    );

    return {
      minimumNotes: MIN_NOTES_TO_SUGGEST,
      model,
      scan,
      suggestions: yield* Effect.all(suggestions.map((item) => describe(item))),
    };
  }
);

const runSuggestTags = Effect.fn("suggestTags")(function* suggestTags() {
  yield* scanForTags(yield* CurrentWorkspace);

  return yield* runListTagSuggestions();
});

type AcceptInput = typeof acceptTagSuggestionContract.input.Type;

const runAcceptTagSuggestion = Effect.fn("acceptTagSuggestion")(
  function* acceptTagSuggestion({ tag }: AcceptInput) {
    const caller = yield* CurrentWorkspace;
    const vault = yield* Vault;
    const taxonomy = yield* vault.getTaxonomy(caller.id);

    if (taxonomy.length >= MAX_TAXONOMY_TAGS) {
      return yield* new TaxonomyFull({ maximum: MAX_TAXONOMY_TAGS });
    }

    const accepted = yield* vault.acceptTagSuggestion(
      caller.id,
      noteReader(caller),
      tag
    );

    return yield* Option.match(accepted, {
      onNone: () => Effect.fail(new TagSuggestionNotFound({ tag })),
      onSome: Effect.succeed,
    });
  }
);

type DismissInput = typeof dismissTagSuggestionContract.input.Type;

const runDismissTagSuggestion = Effect.fn("dismissTagSuggestion")(
  function* dismissTagSuggestion({ tag }: DismissInput) {
    const caller = yield* CurrentWorkspace;
    const vault = yield* Vault;

    return {
      dismissed: yield* vault.dismissTagSuggestion(
        caller.id,
        noteReader(caller),
        tag
      ),
    };
  }
);

export const listTagSuggestions = implement(
  listTagSuggestionsContract,
  runListTagSuggestions
);

export const suggestTags = implement(suggestTagsContract, runSuggestTags);

export const acceptTagSuggestion = implement(
  acceptTagSuggestionContract,
  runAcceptTagSuggestion
);

export const dismissTagSuggestion = implement(
  dismissTagSuggestionContract,
  runDismissTagSuggestion
);
