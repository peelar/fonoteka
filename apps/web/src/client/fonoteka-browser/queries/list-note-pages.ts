import { browserApi } from "@fonoteka/core/contracts";
import { Effect, Option } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Query, UiHttpApi } from "effect/ui";

import { isProcessing, NoteCursorSchema, NotesTag } from "../../domain/note.js";
import { FonotekaBrowser } from "../services/fonoteka-browser.js";

export const NOTE_PAGE_SIZE = 40;

const listNotes = UiHttpApi.schemas({
  api: browserApi.api,
  endpoint: "listNotes",
  group: "capabilities",
});

export class ListNotePages extends Query.InfiniteService<ListNotePages>()(
  "fonoteka-browser/list-note-pages",
  {
    cursor: NoteCursorSchema,
    error: listNotes.error,
    items: (page) => page.notes,
    key: (note) => note.id,
    next: (page) => Option.fromNullishOr(page.next),
    page: listNotes.success,
    refetchInterval: (result) =>
      AsyncResult.isSuccess(result) &&
      result.value.some((page) => page.notes.some(isProcessing))
        ? "3 seconds"
        : "30 seconds",
    staleTime: "3 seconds",
    tags: [NotesTag],
  }
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* listNotePages() {
      const client = yield* FonotekaBrowser;

      return (_, cursor) =>
        HttpApiClientError.wrap(
          client.capabilities.listNotes({
            payload: {
              after: Option.getOrUndefined(cursor),
              limit: NOTE_PAGE_SIZE,
            },
          })
        );
    })
  );
}
