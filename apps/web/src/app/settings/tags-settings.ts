import { listTaxonomyContract } from "@fonoteka/core/contracts";
import { Cause, Layer, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import type { TaxonomyEntry } from "../../client/domain/taxonomy.js";
import { AcceptTagSuggestion } from "../../client/fonoteka-admin/commands/accept-tag-suggestion.js";
import { DismissTagSuggestion } from "../../client/fonoteka-admin/commands/dismiss-tag-suggestion.js";
import { SetTaxonomy } from "../../client/fonoteka-admin/commands/set-taxonomy.js";
import { SuggestTags } from "../../client/fonoteka-admin/commands/suggest-tags.js";
import { ListTagSuggestions } from "../../client/fonoteka-admin/queries/list-tag-suggestions.js";
import { FonotekaAdmin } from "../../client/fonoteka-admin/services/fonoteka-admin.js";
import { ListTaxonomy } from "../../client/fonoteka-browser/queries/list-taxonomy.js";
import { FonotekaBrowser } from "../../client/fonoteka-browser/services/fonoteka-browser.js";
import { describeFailure, t } from "../../client/i18n/messages.js";
import { icon } from "../components/icon.js";
import {
  blankTag,
  fromSaved,
  hasProblems,
  isDirty,
  MAX_DESCRIPTION,
  MAX_NAME,
  MAX_TAGS,
  problemsOf,
  toDefinitions,
} from "../tags/draft.js";
import type { DraftTag } from "../tags/draft.js";
import { suggestionRows, suggestionsNote } from "../tags/suggestions-view.js";

const TaxonomyEntrySchema = listTaxonomyContract.output.fields.tags.value;

const DraftTagSchema = Schema.Struct({
  description: Schema.String,
  key: Schema.String,
  name: Schema.String,
  saved: Schema.NullOr(TaxonomyEntrySchema),
});

export const RetryTaxonomy = Command.make("RetryTaxonomy", {}, () =>
  ListTaxonomy.invalidate()
);

export const TagsSettingsMessage = UiSchema.TaggedEnum({
  AcceptedSuggestion: { filed: Schema.Int, tag: TaxonomyEntrySchema },
  AddedTag: {},
  ChangedDescription: { key: Schema.String, value: Schema.String },
  ChangedName: { key: Schema.String, value: Schema.String },
  ClickedAccept: { tag: Schema.String },
  ClickedDiscard: {},
  ClickedDismiss: { tag: Schema.String },
  ClickedSave: {},
  ClickedSuggest: {},
  ClickedTryAgain: {},
  FailedSave: { reason: Schema.String },
  FailedSuggestion: { reason: Schema.String },
  FinishedSuggestion: {},
  RemovedTag: { key: Schema.String },
  SucceededSave: {},
});

const labelOf = (tag: DraftTag) =>
  tag.name.trim() === "" ? t.tags.tag : tag.name.trim();

const savedOf = (
  result: AsyncResult.AsyncResult<
    { readonly tags: readonly TaxonomyEntry[] },
    unknown
  >
): readonly TaxonomyEntry[] =>
  AsyncResult.isSuccess(result) ? result.value.tags : [];

const loadFailure = (cause: Cause.Cause<{ readonly _tag: string }>) =>
  Option.match(Cause.findErrorOption(cause), {
    onNone: () => t.errors.outOfReach,
    onSome: describeFailure,
  });

export const TagsSettingsNoDeps = Html.component({
  message: TagsSettingsMessage,
  model: Schema.Struct({
    added: Schema.Int,
    draft: Schema.NullOr(Schema.Array(DraftTagSchema)),
    error: Schema.NullOr(Schema.String),
    saved: Schema.Boolean,
    suggestionError: Schema.NullOr(Schema.String),
    suggestionStatus: Schema.NullOr(Schema.String),
  }),
  name: "TagsSettings",
  queries: {
    suggestions: { args: () => ({ query: {} }), query: ListTagSuggestions },
    taxonomy: { args: () => ({ query: {} }), query: ListTaxonomy },
  },
}).make({
  head: () => [Head.title(t.tags.title)],
  init: () => ({
    added: 0,
    draft: null,
    error: null,
    saved: false,
    suggestionError: null,
    suggestionStatus: null,
  }),
  update: ($, message) => {
    const saved = savedOf($.queries.taxonomy);
    const draft = $.model.draft ?? fromSaved(saved);

    const edit = (next: readonly DraftTag[]) =>
      $.evolve({ draft: () => next, error: null, saved: false });

    const suggestionFailed = (error: { readonly _tag: string }) =>
      TagsSettingsMessage.FailedSuggestion({ reason: describeFailure(error) });

    const quiet = $.evolve({ suggestionError: null, suggestionStatus: null });

    return TagsSettingsMessage.match(message, {
      AcceptedSuggestion: ({ filed, tag }) =>
        $.evolve({
          draft: (current) =>
            current === null ? null : [...current, ...fromSaved([tag])],
          saved: false,
          suggestionStatus: t.suggestions.accepted(tag.name, filed),
        }),
      AddedTag: () =>
        draft.length >= MAX_TAGS
          ? $.model
          : $.evolve({
              added: (added) => added + 1,
              draft: () => [...draft, blankTag(`new:${$.model.added + 1}`)],
              error: null,
              saved: false,
            }),
      ChangedDescription: ({ key, value }) =>
        edit(
          draft.map((tag) =>
            tag.key === key ? { ...tag, description: value } : tag
          )
        ),
      ChangedName: ({ key, value }) =>
        edit(
          draft.map((tag) =>
            tag.key === key && tag.saved === null
              ? { ...tag, name: value }
              : tag
          )
        ),
      ClickedAccept: ({ tag }) =>
        quiet.run(
          AcceptTagSuggestion.make({ params: { tag }, payload: {} }).pipe(
            Command.match({
              onFailure: suggestionFailed,
              onSuccess: (accepted) =>
                TagsSettingsMessage.AcceptedSuggestion(accepted),
            })
          )
        ),
      ClickedDiscard: () =>
        $.evolve({ draft: null, error: null, saved: false }),
      ClickedDismiss: ({ tag }) =>
        quiet.run(
          DismissTagSuggestion.make({ params: { tag }, query: {} }).pipe(
            Command.match({
              onFailure: suggestionFailed,
              onSuccess: () => TagsSettingsMessage.FinishedSuggestion(),
            })
          )
        ),
      ClickedSave: () =>
        !isDirty(draft, saved) || hasProblems(problemsOf(draft))
          ? $.model
          : $.evolve({ error: null }).run(
              SetTaxonomy.make({
                payload: { tags: toDefinitions(draft) },
              }).pipe(
                Command.match({
                  onFailure: (error) =>
                    TagsSettingsMessage.FailedSave({
                      reason: describeFailure(error),
                    }),
                  onSuccess: () => TagsSettingsMessage.SucceededSave(),
                }),
                Command.afterRefetch("10 seconds")
              )
            ),
      ClickedSuggest: () =>
        quiet.run(
          SuggestTags.make({ payload: {} }).pipe(
            Command.match({
              onFailure: suggestionFailed,
              onSuccess: () => TagsSettingsMessage.FinishedSuggestion(),
            })
          )
        ),
      ClickedTryAgain: () => $.run(RetryTaxonomy.make().pipe(Command.asNoop)),
      FailedSave: ({ reason }) =>
        $.evolve({ error: t.tags.saveFailed(reason) }),
      FailedSuggestion: ({ reason }) =>
        $.evolve({ suggestionError: t.suggestions.failed(reason) }),
      FinishedSuggestion: () => $.model,
      RemovedTag: ({ key }) => edit(draft.filter((tag) => tag.key !== key)),
      SucceededSave: () => $.evolve({ draft: null, saved: true }),
    });
  },
  view: (h, model) =>
    h.section
      .class("tags-settings")
      .attr("aria-labelledby", "tags-title")
      .children(
        h.header
          .class("tags-head")
          .children(
            h.h2
              .class("visually-hidden")
              .attr("id", "tags-title")
              .children(t.tags.title),
            h.p.class("tags-lede").children(t.tags.lede)
          ),
        AsyncResult.match(h.queries.taxonomy, {
          onFailure: ({ cause }) =>
            h.div
              .class("tags-empty")
              .attr("role", "alert")
              .children(
                h.p(loadFailure(cause)),
                h.button
                  .class("button")
                  .attr("type", "button")
                  .on("click", TagsSettingsMessage.ClickedTryAgain())
                  .children(t.common.tryAgain)
              ),
          onInitial: () =>
            h.output.class("tags-loading").children(t.tags.loading),
          onSuccess: ({ value }) => {
            const draft = model.draft ?? fromSaved(value.tags);
            const problems = problemsOf(draft);
            const dirty = isDirty(draft, value.tags);
            const blocked = hasProblems(problems);
            const pending = h.isRunning(SetTaxonomy);

            const suggested = AsyncResult.isSuccess(h.queries.suggestions)
              ? {
                  busy:
                    h.isRunning(SuggestTags) ||
                    h.isRunning(AcceptTagSuggestion) ||
                    h.isRunning(DismissTagSuggestion) ||
                    h.isRunning(SetTaxonomy),
                  error: model.suggestionError,
                  onAccept: (tag: string) =>
                    TagsSettingsMessage.ClickedAccept({ tag }),
                  onDismiss: (tag: string) =>
                    TagsSettingsMessage.ClickedDismiss({ tag }),
                  onScan: TagsSettingsMessage.ClickedSuggest(),
                  scanning: h.isRunning(SuggestTags),
                  status: model.suggestionStatus,
                  value: h.queries.suggestions.value,
                }
              : null;

            const status = () => {
              if (dirty) {
                return t.tags.unsaved;
              }

              return model.saved ? t.tags.saved : "";
            };

            return h.div.class("tags-editor").children(
              draft.length === 0 &&
                (suggested === null || suggested.value.suggestions.length === 0)
                ? h.p.class("tags-empty").children(t.tags.empty)
                : h.ul.class("tags-list").children(
                    draft.map((tag, index) => {
                      const problem = problems[index];
                      const nameProblem = problem?.name ?? null;
                      const descriptionProblem = problem?.description ?? null;

                      const description = h.textarea
                        .class("tags-field")
                        .attrs({
                          "aria-invalid":
                            descriptionProblem === null ? undefined : "true",
                          "aria-label": t.tags.describe(
                            tag.name.trim() === ""
                              ? t.tags.tagAt(index + 1)
                              : tag.name.trim()
                          ),
                          maxlength: String(MAX_DESCRIPTION + 40),
                          placeholder: t.tags.describePlaceholder,
                        })
                        .disabled(pending)
                        .value(tag.description)
                        .on("input", ({ value: next }) =>
                          TagsSettingsMessage.ChangedDescription({
                            key: tag.key,
                            value: next,
                          })
                        );

                      return h.li
                        .key(tag.key)
                        .class(tag.saved === null ? "tags-row new" : "tags-row")
                        .children(
                          h.span.class("tags-dot").attrs({
                            "aria-hidden": "true",
                            "data-tone": tag.saved?.tone ?? "none",
                          }),
                          h.div.class("tags-fields").children(
                            tag.saved === null
                              ? [
                                  h.input
                                    .class("tags-field tags-name")
                                    .attrs({
                                      "aria-invalid":
                                        nameProblem === null
                                          ? undefined
                                          : "true",
                                      "aria-label": t.tags.nameOf(index + 1),
                                      maxlength: String(MAX_NAME + 8),
                                      placeholder: t.tags.namePlaceholder,
                                    })
                                    .disabled(pending)
                                    .value(tag.name)
                                    .on("input", ({ value: name }) =>
                                      TagsSettingsMessage.ChangedName({
                                        key: tag.key,
                                        value: name,
                                      })
                                    ),
                                  nameProblem === null
                                    ? null
                                    : h.span
                                        .class("tags-problem")
                                        .children(nameProblem),
                                  description,
                                ]
                              : h.details
                                  .class("tags-body")
                                  .children(
                                    h.summary.children(
                                      h.span
                                        .class("tags-label")
                                        .attr("title", t.tags.nameFixed)
                                        .children(tag.name),
                                      icon(h, "caret", 16)
                                    ),
                                    description
                                  ),
                            descriptionProblem === null
                              ? null
                              : h.span
                                  .class("tags-problem")
                                  .children(descriptionProblem)
                          ),
                          h.button
                            .class("icon-button")
                            .attrs({
                              "aria-label": t.tags.remove(labelOf(tag)),
                              type: "button",
                            })
                            .disabled(pending)
                            .on(
                              "click",
                              TagsSettingsMessage.RemovedTag({ key: tag.key })
                            )
                            .children(icon(h, "trash", 18))
                        );
                    }),
                    suggested === null ? null : suggestionRows(h, suggested)
                  ),
              suggested === null ? null : suggestionsNote(h, suggested),
              h.div.class("tags-footer").children(
                h.button
                  .class("button tags-add")
                  .attr("type", "button")
                  .disabled(draft.length >= MAX_TAGS || pending)
                  .on("click", TagsSettingsMessage.AddedTag())
                  .children(icon(h, "plus", 18), t.tags.addTag),
                h.output.class("tags-status").children(status()),
                h.p
                  .class("tags-failure")
                  .attr("role", "alert")
                  .children(model.error ?? ""),
                h.button
                  .class("button")
                  .attr("type", "button")
                  .disabled(!dirty || pending)
                  .on("click", TagsSettingsMessage.ClickedDiscard())
                  .children(t.common.discard),
                h.button
                  .class("button primary")
                  .attr("type", "button")
                  .disabled(
                    !dirty ||
                      blocked ||
                      pending ||
                      h.isRunning(AcceptTagSuggestion)
                  )
                  .on("click", TagsSettingsMessage.ClickedSave())
                  .children(pending ? t.common.saving : t.common.save)
              )
            );
          },
        })
      ),
});

export const TagsSettings = TagsSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListTaxonomy.layer.pipe(Layer.provide(FonotekaBrowser.layer)),
      Layer.mergeAll(
        AcceptTagSuggestion.layer,
        DismissTagSuggestion.layer,
        ListTagSuggestions.layer,
        SetTaxonomy.layer,
        SuggestTags.layer
      ).pipe(Layer.provide(FonotekaAdmin.layer))
    )
  )
);
