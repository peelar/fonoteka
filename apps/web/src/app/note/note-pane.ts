import { Layer, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { AlertDialog, Menu } from "effect/ui/kit";

import { isProcessing, NoteIdSchema } from "../../client/domain/note.js";
import type { Note } from "../../client/domain/note.js";
import { SessionSchema } from "../../client/domain/session.js";
import type { Session } from "../../client/domain/session.js";
import { SetDictionary } from "../../client/fonoteka-admin/commands/set-dictionary.js";
import { ListDictionary } from "../../client/fonoteka-admin/queries/list-dictionary.js";
import { FonotekaAdmin } from "../../client/fonoteka-admin/services/fonoteka-admin.js";
import { CreateShareLink } from "../../client/fonoteka-browser/commands/create-share-link.js";
import { DeleteNote } from "../../client/fonoteka-browser/commands/delete-note.js";
import { DiscardTranscriptEdit } from "../../client/fonoteka-browser/commands/discard-transcript-edit.js";
import { EditTranscript } from "../../client/fonoteka-browser/commands/edit-transcript.js";
import { ReprocessNote } from "../../client/fonoteka-browser/commands/reprocess-note.js";
import { SetNoteVisibility } from "../../client/fonoteka-browser/commands/set-note-visibility.js";
import { PlaybackSource } from "../../client/fonoteka-browser/queries/get-note-playback.js";
import { GetNote } from "../../client/fonoteka-browser/queries/get-note.js";
import { ListTaxonomy } from "../../client/fonoteka-browser/queries/list-taxonomy.js";
import { FonotekaBrowser } from "../../client/fonoteka-browser/services/fonoteka-browser.js";
import { describeFailure, t } from "../../client/i18n/messages.js";
import { icon } from "../components/icon.js";
import { headingOf, paragraphsOf, progressLabel } from "../lib/notes.js";
import { displayName } from "../lib/tags.js";
import { currentTime, momentLabel } from "../lib/time.js";
import { MarkNoteOpened } from "../note-marks/mark-note-opened.js";
import { NoteMarksStore } from "../note-marks/note-marks-store.js";
import { recorderName } from "../timeline/timeline-view.js";
import { CopyText } from "./copy-text.js";
import { dictionaryOffers } from "./dictionary-offers.js";
import {
  AUDIENCES,
  audienceOf,
  canChangeAudience,
  canDelete,
  canEditTranscript,
} from "./note-view.js";
import { Player } from "./player.js";

const VisibilitySchema = Schema.Literals(["private", "workspace"]);

const linkOf = (path: string) => `${window.location.origin}${path}`;

export const NotePaneMessage = UiSchema.TaggedEnum({
  AcceptedOffer: { term: Schema.String },
  ChangedOffer: { index: Schema.Int, value: Schema.String },
  ChangedTranscript: { value: Schema.String },
  ClosedDeleteDialog: {},
  ClosedEditor: {},
  ClosedLink: {},
  ClosedShare: {},
  ConfirmedDelete: {},
  CopiedLink: {},
  DismissedOffer: { index: Schema.Int },
  FailedDelete: { reason: Schema.String },
  FailedEdit: { reason: Schema.String },
  FailedLink: { reason: Schema.String },
  FailedOffer: { reason: Schema.String },
  FailedRetranscribe: { reason: Schema.String },
  FailedVisibility: { reason: Schema.String },
  KeptMine: {},
  OpenedDeleteDialog: {},
  OpenedEditor: {},
  OpenedShare: {},
  PickedLink: {},
  PickedShare: { visibility: VisibilitySchema },
  RequestedCopy: {},
  RequestedRetranscribe: {},
  SubmittedTranscript: {},
  SucceededChoice: {},
  SucceededDelete: {},
  SucceededEdit: { offers: Schema.Array(Schema.String) },
  SucceededLink: { path: Schema.String },
  SucceededOffer: { term: Schema.String },
  SucceededVisibility: {},
  UsedNewTranscript: {},
});

export const NotePaneEvents = UiSchema.TaggedEnum({
  ChangedVisibility: { noteId: NoteIdSchema },
  Deleted: {},
});

const toneOf = (
  tag: string,
  taxonomy: readonly { readonly tag: string; readonly tone: string }[]
) => taxonomy.find((entry) => entry.tag === tag)?.tone ?? "none";

export const NotePaneNoDeps = Html.component({
  events: NotePaneEvents,
  message: NotePaneMessage,
  model: Schema.Struct({
    confirming: Schema.Boolean,
    copied: Schema.Boolean,
    deleting: Schema.Boolean,
    draft: Schema.NullOr(Schema.String),
    error: Schema.NullOr(Schema.String),
    linkPath: Schema.NullOr(Schema.String),
    offers: Schema.Array(Schema.String),
    shareOpen: Schema.Boolean,
  }),
  name: "NotePane",
  props: Schema.Struct({
    closeHref: Schema.String,
    noteId: NoteIdSchema,
    viewer: SessionSchema,
  }),
  queries: {
    dictionary: {
      args: ({ props }) =>
        props.viewer.role === "admin" ? { query: {} } : undefined,
      query: ListDictionary,
    },
    note: {
      args: ({ props }) => ({ params: { noteId: props.noteId }, query: {} }),
      query: GetNote,
    },
    taxonomy: { args: () => ({ query: {} }), query: ListTaxonomy },
  },
}).make({
  head: ({ queries }) => [
    Head.title(
      AsyncResult.isSuccess(queries.note)
        ? headingOf(queries.note.value).title
        : t.note.title
    ),
  ],
  init: ($) =>
    $.set({
      confirming: false,
      copied: false,
      deleting: false,
      draft: null,
      error: null,
      linkPath: null,
      offers: [],
      shareOpen: false,
    }).run(MarkNoteOpened.make({ noteId: $.props.noteId })),
  update: {
    AcceptedOffer: ($, { term }) => {
      const saved = AsyncResult.isSuccess($.queries.dictionary)
        ? $.queries.dictionary.value.terms
        : null;

      const trimmed = term.trim();

      if (saved === null || trimmed === "") {
        return $.model;
      }

      return $.evolve({ error: null }).run(
        SetDictionary.make({
          payload: { terms: [...new Set([...saved, trimmed])] },
        }).pipe(
          Command.match({
            onFailure: (error) =>
              NotePaneMessage.FailedOffer({ reason: describeFailure(error) }),
            onSuccess: () => NotePaneMessage.SucceededOffer({ term }),
          })
        )
      );
    },
    ChangedOffer: ($, { index, value }) =>
      $.evolve({
        offers: (offers) =>
          offers.map((offer, at) => (at === index ? value : offer)),
      }),
    ChangedTranscript: ($, { value }) => $.evolve({ draft: value }),
    ClosedDeleteDialog: ($) =>
      $.model.deleting ? $.model : $.evolve({ confirming: false }),
    ClosedEditor: ($) => $.evolve({ draft: null, error: null }),
    ClosedLink: ($) => $.evolve({ copied: false, linkPath: null }),
    ClosedShare: ($) => $.evolve({ shareOpen: false }),
    ConfirmedDelete: ($) =>
      $.model.deleting
        ? $.model
        : $.evolve({ deleting: true, error: null }).run(
            DeleteNote.make({
              params: { noteId: $.props.noteId },
              query: {},
            }).pipe(
              Command.match({
                onFailure: (error) =>
                  NotePaneMessage.FailedDelete({
                    reason: describeFailure(error),
                  }),
                onSuccess: () => NotePaneMessage.SucceededDelete(),
              })
            )
          ),
    CopiedLink: ($) => $.evolve({ copied: true }),
    DismissedOffer: ($, { index }) =>
      $.evolve({ offers: (offers) => offers.filter((_, at) => at !== index) }),
    FailedDelete: ($, { reason }) =>
      $.evolve({
        confirming: false,
        deleting: false,
        error: t.note.deleteFailed(reason),
      }),
    FailedEdit: ($, { reason }) =>
      $.evolve({ error: t.note.editFailed(reason) }),
    FailedLink: ($, { reason }) => $.evolve({ error: reason }),
    FailedOffer: ($, { reason }) =>
      $.evolve({ error: t.note.offerFailed(reason) }),
    FailedRetranscribe: ($, { reason }) =>
      $.evolve({ error: t.note.retranscribeFailed(reason) }),
    FailedVisibility: ($, { reason }) =>
      $.evolve({ error: t.note.visibilityFailed(reason) }),
    KeptMine: ($) =>
      AsyncResult.isSuccess($.queries.note)
        ? $.evolve({ error: null }).run(
            EditTranscript.make({
              params: { noteId: $.props.noteId },
              payload: { text: $.queries.note.value.transcript ?? "" },
            }).pipe(
              Command.match({
                onFailure: (error) =>
                  NotePaneMessage.FailedEdit({
                    reason: describeFailure(error),
                  }),
                onSuccess: () => NotePaneMessage.SucceededChoice(),
              })
            )
          )
        : $.model,
    OpenedDeleteDialog: ($) => $.evolve({ confirming: true, error: null }),
    OpenedEditor: ($) =>
      AsyncResult.isSuccess($.queries.note)
        ? $.evolve({
            draft: $.queries.note.value.transcript ?? "",
            error: null,
            offers: [],
          })
        : $.model,
    OpenedShare: ($) => $.evolve({ error: null, shareOpen: true }),
    PickedLink: ($) =>
      $.evolve({ copied: false, error: null, linkPath: null, shareOpen: false })
        .emit(NotePaneEvents.ChangedVisibility({ noteId: $.props.noteId }))
        .run(
          CreateShareLink.make({
            params: { noteId: $.props.noteId },
            payload: {},
          }).pipe(
            Command.match({
              onFailure: (error) =>
                NotePaneMessage.FailedLink({
                  reason: t.note.linkFailed(describeFailure(error)),
                }),
              onSuccess: ({ path }) => NotePaneMessage.SucceededLink({ path }),
            })
          )
        ),
    PickedShare: ($, { visibility }) => {
      const current = AsyncResult.isSuccess($.queries.note)
        ? audienceOf($.queries.note.value).value
        : null;

      if (current === visibility) {
        return $.evolve({ error: null, shareOpen: false });
      }

      return $.evolve({
        copied: false,
        error: null,
        linkPath: null,
        shareOpen: false,
      })
        .emit(NotePaneEvents.ChangedVisibility({ noteId: $.props.noteId }))
        .run(
          SetNoteVisibility.make({
            params: { noteId: $.props.noteId },
            payload: { visibility },
          }).pipe(
            Command.match({
              onFailure: (error) =>
                NotePaneMessage.FailedVisibility({
                  reason: describeFailure(error),
                }),
              onSuccess: () => NotePaneMessage.SucceededVisibility(),
            })
          )
        );
    },
    RequestedCopy: ($) =>
      $.model.linkPath === null
        ? $.model
        : $.evolve({ error: null }).run(
            CopyText.make({ text: linkOf($.model.linkPath) }).pipe(
              Command.match({
                onFailure: (reason) => NotePaneMessage.FailedLink({ reason }),
                onSuccess: () => NotePaneMessage.CopiedLink(),
              })
            )
          ),
    RequestedRetranscribe: ($) =>
      $.evolve({ error: null, offers: [] }).run(
        ReprocessNote.make({
          params: { noteId: $.props.noteId },
          payload: {},
        }).pipe(
          Command.match({
            onFailure: (error) =>
              NotePaneMessage.FailedRetranscribe({
                reason: Predicate.isTagged(error, "ProcessingFailed")
                  ? error.reason
                  : describeFailure(error),
              }),
            onSuccess: () => NotePaneMessage.SucceededChoice(),
          })
        )
      ),
    SubmittedTranscript: ($) => {
      const { draft } = $.model;

      if (draft === null || !AsyncResult.isSuccess($.queries.note)) {
        return $.model;
      }

      const before = $.queries.note.value.transcript ?? "";

      const offers = AsyncResult.isSuccess($.queries.dictionary)
        ? dictionaryOffers(before, draft, $.queries.dictionary.value.terms)
        : [];

      return $.evolve({ error: null }).run(
        EditTranscript.make({
          params: { noteId: $.props.noteId },
          payload: { text: draft },
        }).pipe(
          Command.match({
            onFailure: (error) =>
              NotePaneMessage.FailedEdit({ reason: describeFailure(error) }),
            onSuccess: () => NotePaneMessage.SucceededEdit({ offers }),
          })
        )
      );
    },
    SucceededChoice: ($) => $.model,
    SucceededDelete: ($) =>
      $.evolve({ confirming: false, deleting: false }).emit(
        NotePaneEvents.Deleted()
      ),
    SucceededEdit: ($, { offers }) => $.evolve({ draft: null, offers }),
    SucceededLink: ($, { path }) => $.evolve({ linkPath: path }),
    SucceededOffer: ($, { term }) =>
      $.evolve({
        offers: (offers) => offers.filter((offer) => offer !== term),
      }),
    SucceededVisibility: ($) => $.model,
    UsedNewTranscript: ($) =>
      $.evolve({ error: null }).run(
        DiscardTranscriptEdit.make({
          params: { noteId: $.props.noteId },
          query: {},
        }).pipe(
          Command.match({
            onFailure: (error) =>
              NotePaneMessage.FailedEdit({ reason: describeFailure(error) }),
            onSuccess: () => NotePaneMessage.SucceededChoice(),
          })
        )
      ),
  },
  view: (h, model) => {
    const viewer: Session = h.props.viewer;

    const taxonomy = AsyncResult.isSuccess(h.queries.taxonomy)
      ? h.queries.taxonomy.value.tags
      : [];

    const deleteDialog = () =>
      AlertDialog(h, {
        key: "delete",
        onEmit: (event) => {
          if (Predicate.isTagged(event, "RequestedOpen")) {
            return NotePaneMessage.OpenedDeleteDialog();
          }

          return Predicate.isTagged(event, "RequestedClose")
            ? NotePaneMessage.ClosedDeleteDialog()
            : undefined;
        },
        props: { open: model.confirming },
        view: (dialog) =>
          h.div.class("dialog-anchor").children(
            dialog
              .trigger(
                h.button
                  .class("icon-button danger")
                  .attrs({ "aria-label": t.note.deleteNote, type: "button" })
              )
              .children(icon(h, "trash", 22)),
            dialog.portal(h.div)?.children(
              dialog.backdrop(h.div.class("dialog-backdrop")),
              dialog.viewport(h.div.class("dialog-viewport")).children(
                dialog.popup(h.div.class("dialog")).children(
                  dialog
                    .title(h.h2.class("dialog-title"))
                    .children(t.note.deleteTitle),
                  dialog
                    .description(h.p.class("dialog-text"))
                    .children(t.note.deleteText),
                  h.div.class("dialog-actions").children(
                    dialog
                      .initialFocus(
                        dialog.close(
                          h.button.class("button").attr("type", "button")
                        )
                      )
                      .children(t.common.cancel),
                    h.button
                      .class("button danger")
                      .attr("type", "button")
                      .disabled(model.deleting)
                      .on("click", NotePaneMessage.ConfirmedDelete())
                      .children(
                        model.deleting ? t.note.deleting : t.note.delete
                      )
                  )
                )
              )
            )
          ),
      });

    const shareControl = (note: Note) => {
      if (!canChangeAudience(note, viewer)) {
        return h.span
          .class("audience-label")
          .children(icon(h, audienceOf(note).icon, 16), audienceOf(note).label);
      }

      const audience = audienceOf(note);
      const shared = audience.value !== "private";

      const items = AUDIENCES.map((option) => ({
        checked: option.value === audience.value,
        label: option.menuLabel,
        value: option.value,
      }));

      const describe = (option: (typeof AUDIENCES)[number]) =>
        option.value === "link" && note.sharedByLink
          ? t.audience.link.descriptionOn
          : option.description;

      return Menu(h, {
        key: "share",
        onEmit: (event) => {
          if (Predicate.isTagged(event, "Picked")) {
            return event.value === "private" || event.value === "workspace"
              ? NotePaneMessage.PickedShare({ visibility: event.value })
              : NotePaneMessage.PickedLink();
          }

          if (Predicate.isTagged(event, "RequestedOpen")) {
            return NotePaneMessage.OpenedShare();
          }

          return Predicate.isTagged(event, "RequestedClose")
            ? NotePaneMessage.ClosedShare()
            : undefined;
        },
        props: {
          align: "end",
          disabled:
            h.isRunning(SetNoteVisibility) || h.isRunning(CreateShareLink),
          items,
          open: model.shareOpen,
        },
        view: (menu) =>
          h.div.class("share-anchor").children(
            menu
              .trigger({
                element: h.button.class("pill share-button").attrs({
                  "aria-label": {
                    link: t.note.shareSharedByLink,
                    private: t.note.share,
                    workspace: t.note.shareSharedToCollection,
                  }[audience.value],
                  "data-active": shared ? "" : undefined,
                  type: "button",
                }),
              })
              .children(
                icon(h, audience.icon, 16),
                h.span
                  .class("pill-text")
                  .children(shared ? audience.short : t.note.share),
                icon(h, "caret", 15)
              ),
            menu.positioner(h.div.class("menu-positioner")).children(
              menu.popup(h.div.class("menu share-menu")).children(
                h.div.class("share-menu-head").children(
                  {
                    link: t.note.sharedByLink,
                    private: t.note.privateNote,
                    workspace: t.note.sharedToCollection,
                  }[audience.value]
                ),
                menu.radioGroup(h.div.class("share-menu-group")).children(
                  AUDIENCES.map((option) =>
                    menu
                      .radioItem({
                        element: h.div.class("menu-item share-item"),
                        value: option.value,
                      })
                      .children(
                        h.span
                          .class("share-item-icon")
                          .children(icon(h, option.icon, 18)),
                        h.span
                          .class("share-item-copy")
                          .children(
                            h.span
                              .class("share-item-title")
                              .children(option.menuLabel),
                            h.span
                              .class("share-item-desc")
                              .children(describe(option))
                          ),
                        menu
                          .radioItemIndicator({
                            element: h.span.class("share-item-check"),
                            value: option.value,
                          })
                          ?.children(icon(h, "check", 18))
                      )
                  )
                )
              )
            )
          ),
      });
    };

    const noteHead = (meta: string, note: Note | null) =>
      h.header.class("note-head").children(
        h.a
          .class("icon-button back")
          .attrs({ "aria-label": t.note.backToNotes, href: h.props.closeHref })
          .children(icon(h, "back", 22)),
        h.span.class("note-meta").children(meta),
        h.span.class("spacer"),
        note === null ? null : shareControl(note),
        note !== null && canDelete(note, viewer) ? deleteDialog() : null,
        h.a
          .class("icon-button close")
          .attrs({ "aria-label": t.note.close, href: h.props.closeHref })
          .children(icon(h, "close", 22))
      );

    const shareLink = () =>
      model.linkPath === null
        ? null
        : h.aside
            .class("share-link")
            .attr("aria-label", t.note.linkField)
            .children(
              h.p.class("share-link-text").children(t.note.linkReady),
              h.div.class("share-link-row").children(
                h.input
                  .class("share-link-input")
                  .attrs({
                    "aria-label": t.note.linkField,
                    readonly: "",
                    type: "text",
                  })
                  .value(linkOf(model.linkPath)),
                h.button
                  .class("button primary small")
                  .attr("type", "button")
                  .on("click", NotePaneMessage.RequestedCopy())
                  .children(model.copied ? t.note.linkCopied : t.note.copyLink),
                h.button
                  .class("button small")
                  .attr("type", "button")
                  .on("click", NotePaneMessage.ClosedLink())
                  .children(t.note.linkDone)
              )
            );

    const offers = () =>
      model.offers.length === 0
        ? null
        : h.ul
            .class("dictionary-offers")
            .attr("aria-label", "Add to the dictionary")
            .children(
              model.offers.map((offer, index) =>
                h.li
                  .key(String(index))
                  .class("dictionary-offer")
                  .children(
                    h.form
                      .class("dictionary-offer-form")
                      .on(
                        "submit",
                        NotePaneMessage.AcceptedOffer({ term: offer })
                      )
                      .children(
                        h.label
                          .class("dictionary-offer-label")
                          .attr("for", `offer-${String(index)}`)
                          .children(t.note.addToDictionary),
                        h.input
                          .class("dictionary-offer-input")
                          .attrs({
                            autocapitalize: "off",
                            id: `offer-${String(index)}`,
                            spellcheck: "false",
                          })
                          .value(offer)
                          .on("input", ({ value }) =>
                            NotePaneMessage.ChangedOffer({ index, value })
                          ),
                        h.button
                          .class("button primary small")
                          .attr("type", "submit")
                          .disabled(h.isRunning(SetDictionary))
                          .children(t.note.add),
                        h.button
                          .class("icon-button")
                          .attrs({
                            "aria-label": t.note.dontAdd(offer),
                            type: "button",
                          })
                          .on(
                            "click",
                            NotePaneMessage.DismissedOffer({ index })
                          )
                          .children(icon(h, "close", 20))
                      )
                  )
              )
            );

    const newTranscript = (note: Note) =>
      note.newTranscript === null ||
      model.draft !== null ||
      !canEditTranscript(note, viewer)
        ? null
        : h.aside
            .class("new-transcript")
            .attr("aria-label", t.note.newTranscript)
            .children(
              h.p.class("new-transcript-text").children(t.note.newTranscript),
              h.details
                .class("new-transcript-compare")
                .children(
                  h.summary.children(t.note.compare),
                  h.div
                    .class("transcript new-transcript-body")
                    .children(
                      paragraphsOf(note.newTranscript).map((text) => h.p(text))
                    )
                ),
              h.div
                .class("new-transcript-actions")
                .children(
                  h.button
                    .class("button small")
                    .attr("type", "button")
                    .disabled(h.isRunning(EditTranscript))
                    .on("click", NotePaneMessage.KeptMine())
                    .children(t.note.keepMine),
                  h.button
                    .class("button primary small")
                    .attr("type", "button")
                    .disabled(h.isRunning(DiscardTranscriptEdit))
                    .on("click", NotePaneMessage.UsedNewTranscript())
                    .children(t.note.useNew)
                )
            );

    const transcriptActions = (note: Note) => {
      if (
        !canEditTranscript(note, viewer) ||
        model.draft !== null ||
        isProcessing(note)
      ) {
        return null;
      }

      return h.div.class("transcript-tools").children(
        h.isRunning(ReprocessNote)
          ? h.output.class("transcript-status").children(t.note.retranscribing)
          : h.button
              .class("icon-button")
              .attrs({ "aria-label": t.note.retranscribe, type: "button" })
              .on("click", NotePaneMessage.RequestedRetranscribe())
              .children(icon(h, "refresh", 20)),
        h.button
          .class("icon-button")
          .attrs({ "aria-label": t.note.editTranscript, type: "button" })
          .disabled(h.isRunning(ReprocessNote))
          .on("click", NotePaneMessage.OpenedEditor())
          .children(icon(h, "pencil", 20))
      );
    };

    const editor = (draft: string) =>
      h.form
        .class("transcript-editor")
        .on("submit", NotePaneMessage.SubmittedTranscript())
        .children(
          h.textarea
            .class("transcript-input")
            .attrs({ "aria-label": t.note.transcript })
            .value(draft)
            .on("input", ({ value }) =>
              NotePaneMessage.ChangedTranscript({ value })
            ),
          h.div.class("transcript-actions").children(
            h.button
              .class("button")
              .attr("type", "button")
              .on("click", NotePaneMessage.ClosedEditor())
              .children(t.common.cancel),
            h.button
              .class("button primary")
              .attr("type", "submit")
              .disabled(h.isRunning(EditTranscript))
              .children(
                h.isRunning(EditTranscript) ? t.common.saving : t.common.save
              )
          )
        );

    const transcript = (note: Note) => {
      if (model.draft !== null) {
        return editor(model.draft);
      }

      const progress = isProcessing(note) ? progressLabel(note) : null;

      if (progress !== null) {
        return h.p.class("transcript-quiet").children(`${progress}…`);
      }

      const paragraphs = paragraphsOf(note.transcript ?? "");

      return paragraphs.length === 0
        ? h.p.class("transcript-quiet").children(t.note.noWords)
        : h.div
            .class("transcript")
            .children(paragraphs.map((text) => h.p(text)));
    };

    return AsyncResult.match(h.queries.note, {
      onFailure: (failure) =>
        h.article.class("note").children(
          noteHead("", null),
          h.p
            .class("note-missing")
            .attr("role", "alert")
            .children(
              Option.exists(
                AsyncResult.error(failure),
                Predicate.isTagged("NoteNotFound")
              )
                ? t.note.gone
                : t.note.didntLoad
            )
        ),
      onInitial: () =>
        h.article
          .class("note loading")
          .attr("aria-busy", "true")
          .children(
            noteHead("", null),
            h.div.class("note-title-skeleton"),
            h.div.class("player-skeleton")
          ),
      onSuccess: ({ value: note }) =>
        h.article.class("note").children(
          noteHead(
            `${momentLabel(note.recordedAt, currentTime())} · ${recorderName(note)}`,
            note
          ),
          model.error === null
            ? null
            : h.p
                .class("note-error")
                .attr("role", "alert")
                .children(model.error),
          shareLink(),
          note.state === "failed"
            ? h.p
                .class("note-error")
                .attr("role", "status")
                .children(t.progress.failed)
            : null,
          h.h1.class("note-title").children(headingOf(note).title),
          Player(h, {
            key: note.id,
            props: {
              durationMs: note.durationMs,
              source: PlaybackSource.Note({ noteId: note.id }),
            },
          }),
          note.tags.length === 0
            ? null
            : h.div.class("note-under").children(
                h.ul
                  .class("note-tags")
                  .attr("aria-label", t.note.tags)
                  .children(
                    note.tags.map((tag) =>
                      h.li
                        .key(tag)
                        .class("tag")
                        .attr("data-tone", toneOf(tag, taxonomy))
                        .children(displayName(tag))
                    )
                  )
              ),
          h.div
            .class("transcript-head")
            .children(
              h.h2.children(t.note.transcript),
              transcriptActions(note)
            ),
          newTranscript(note),
          offers(),
          transcript(note)
        ),
    });
  },
});

export const NotePane = NotePaneNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      CreateShareLink.layer,
      DeleteNote.layer,
      DiscardTranscriptEdit.layer,
      EditTranscript.layer,
      ReprocessNote.layer,
      GetNote.layer,
      ListTaxonomy.layer,
      SetNoteVisibility.layer
    ).pipe(Layer.provide(FonotekaBrowser.layer))
  ),
  Component.provide(
    Layer.mergeAll(ListDictionary.layer, SetDictionary.layer).pipe(
      Layer.provide(FonotekaAdmin.layer)
    )
  ),
  Component.provide(
    MarkNoteOpened.layer.pipe(Layer.provide(NoteMarksStore.layer))
  ),
  Component.provide(CopyText.layer)
);
