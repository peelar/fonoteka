import type { Html } from "effect/ui/html";

import type { TagSuggestions } from "../../client/domain/tag-suggestion.js";
import { t } from "../../client/i18n/messages.js";
import { icon } from "../components/icon.js";
import { currentTime, dayLabel } from "../lib/time.js";
import { AppRoute } from "../routes.js";

export interface SuggestionsView<M> {
  readonly busy: boolean;
  readonly error: string | null;
  readonly onAccept: (tag: string) => M;
  readonly onDismiss: (tag: string) => M;
  readonly onScan: M;
  readonly scanning: boolean;
  readonly status: string | null;
  readonly value: TagSuggestions;
}

const quietText = ({ minimumNotes, scan }: TagSuggestions) => {
  if (scan === null) {
    return t.suggestions.notYet;
  }

  return scan.noteCount < minimumNotes
    ? t.suggestions.tooFew(minimumNotes)
    : t.suggestions.none(dayLabel(scan.at, currentTime()));
};

export const suggestionRows = <M>(h: Html.H<M>, view: SuggestionsView<M>) =>
  view.value.suggestions.map((suggestion) =>
    h.li
      .key(`suggested:${suggestion.tag}`)
      .class("tags-row suggestion")
      .children(
        h.span.class("tags-dot").attr("aria-hidden", "true"),
        h.details.class("tags-body").children(
          h.summary.children(
            h.span.class("tags-label").children(suggestion.name),
            h.span
              .class("suggestion-count")
              .children(t.suggestions.suggested(suggestion.noteCount)),
            icon(h, "caret", 16)
          ),
          h.p.class("suggestion-text").children(suggestion.description),
          suggestion.examples.map((note) =>
            h.a
              .key(note.id)
              .class("suggestion-example")
              .attr(
                "href",
                AppRoute.Note.href({
                  params: { noteId: note.id },
                  search: { show: "all", tag: [] },
                })
              )
              .children(note.title)
          )
        ),
        h.button
          .class("icon-button")
          .attrs({
            "aria-label": t.suggestions.dismiss(suggestion.name),
            title: t.common.dismiss,
            type: "button",
          })
          .disabled(view.busy)
          .on("click", view.onDismiss(suggestion.tag))
          .children(icon(h, "close", 18)),
        h.button
          .class("icon-button suggestion-add")
          .attrs({
            "aria-label": t.suggestions.accept(suggestion.name),
            title: t.suggestions.add,
            type: "button",
          })
          .disabled(view.busy)
          .on("click", view.onAccept(suggestion.tag))
          .children(icon(h, "check", 18))
      )
  );

const noteText = <M>({ status, value }: SuggestionsView<M>) => {
  if (value.model === null) {
    return t.suggestions.unavailable;
  }

  return (
    status ??
    (value.suggestions.length > 0 ? t.suggestions.hint : quietText(value))
  );
};

export const suggestionsNote = <M>(h: Html.H<M>, view: SuggestionsView<M>) => {
  const { model, scan } = view.value;

  const failure =
    scan === null || scan.failure === null
      ? null
      : t.suggestions.scanFailed(scan.failure);

  const problem = view.error ?? failure;

  return h.div.class("suggestions-note").children(
    problem === null
      ? h.output.children(noteText(view))
      : h.span.class("tags-failure").attr("role", "alert").children(problem),
    model === null
      ? null
      : h.button
          .class("text-button")
          .attr("type", "button")
          .disabled(view.busy)
          .on("click", view.onScan)
          .children(view.scanning ? t.suggestions.scanning : t.suggestions.scan)
  );
};
