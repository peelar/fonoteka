import { Layer, Predicate, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { Command, Component, Mount, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Drawer } from "effect/ui/kit";

import { NoteIdSchema } from "../../client/domain/note.js";
import { CaptureNote } from "../../client/fonoteka-browser/commands/capture-note.js";
import { FonotekaBrowser } from "../../client/fonoteka-browser/services/fonoteka-browser.js";
import { t } from "../../client/i18n/messages.js";
import { icon } from "../components/icon.js";
import { durationLabel } from "../lib/time.js";
import { CAPTURE_AUDIENCES } from "../note/note-view.js";
import { AppRoute } from "../routes.js";
import {
  IdempotencyKeySchema,
  KeepTake,
  VisibilitySchema,
} from "./keep-take.js";
import { Microphone } from "./microphone.js";
import { RecordTake, TakeReport } from "./record-take.js";
import { Takes } from "./takes.js";

const AppNavigation = Router.navigable(AppRoute);

const ALL_NOTES = { show: "all", tag: [] } as const;

const draft = {
  key: IdempotencyKeySchema,
  recordedAt: Schema.Finite,
};

export const RecorderPhase = UiSchema.TaggedEnum({
  Failed: { reason: Schema.String, rescue: Schema.NullOr(Schema.String) },
  Idle: {},
  Preparing: draft,
  Ready: {
    ...draft,
    capturing: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    url: Schema.String,
    visibility: VisibilitySchema,
  },
  Recording: { ...draft, seconds: Schema.Int, stopping: Schema.Boolean },
  Requesting: {},
});

export const RecorderMessage = UiSchema.TaggedEnum({
  BeganTake: draft,
  ClickedClose: {},
  ClickedDiscard: {},
  ClickedKeep: {},
  ClickedStart: {},
  ClickedStop: {},
  FailedKeep: { reason: Schema.String },
  FailedTake: {
    reason: Schema.String,
    rescue: Schema.NullOr(Schema.String),
  },
  PickedAudience: { visibility: VisibilitySchema },
  PreparedTake: { url: Schema.String },
  RequestedClose: {},
  StoppedTake: {},
  SucceededKeep: { noteId: NoteIdSchema },
  TickedClock: { seconds: Schema.Int },
});

export const holdsAudio = (phase: typeof RecorderPhase.Type) =>
  RecorderPhase.match(phase, {
    Failed: ({ rescue }) => rescue !== null,
    Idle: () => false,
    Preparing: () => true,
    Ready: () => true,
    Recording: () => true,
    Requesting: () => false,
  });

export const canClose = (phase: typeof RecorderPhase.Type) =>
  Predicate.isTagged(phase, "Idle") ||
  Predicate.isTagged(phase, "Requesting") ||
  Predicate.isTagged(phase, "Failed");

const fromReport = (report: typeof TakeReport.Type) =>
  TakeReport.match(report, {
    Began: ({ key, recordedAt }) =>
      RecorderMessage.BeganTake({ key, recordedAt }),
    Failed: ({ reason, rescue }) =>
      RecorderMessage.FailedTake({ reason, rescue }),
    Prepared: ({ url }) => RecorderMessage.PreparedTake({ url }),
    Stopped: () => RecorderMessage.StoppedTake(),
    Ticked: ({ seconds }) => RecorderMessage.TickedClock({ seconds }),
  });

const closeToNotes = () =>
  AppNavigation.Home.replace({ search: ALL_NOTES }).pipe(Command.asNoop);

export const RecorderNoDeps = Html.component({
  message: RecorderMessage,
  model: Schema.Struct({ phase: RecorderPhase, take: Schema.Int }),
  name: "Recorder",
  props: Schema.Struct({ startsAtOnce: Schema.Boolean }),
  restore: false,
}).make({
  init: ($) =>
    $.props.startsAtOnce
      ? { phase: RecorderPhase.Requesting(), take: 1 }
      : { phase: RecorderPhase.Idle(), take: 0 },
  subscriptions: ({ model }) => [
    holdsAudio(model.phase) && Router.blocked("recorder"),
  ],
  update: {
    BeganTake: ($, { key, recordedAt }) =>
      Predicate.isTagged($.model.phase, "Requesting")
        ? $.evolve({
            phase: RecorderPhase.Recording({
              key,
              recordedAt,
              seconds: 0,
              stopping: false,
            }),
          })
        : $.model,
    ClickedClose: ($) =>
      canClose($.model.phase)
        ? $.evolve({ phase: RecorderPhase.Idle() }).run(closeToNotes())
        : $.model,
    ClickedDiscard: ($) =>
      Predicate.isTagged($.model.phase, "Ready") && !$.model.phase.capturing
        ? $.evolve({ phase: RecorderPhase.Idle() }).run(closeToNotes())
        : $.model,
    ClickedKeep: ($) => {
      const { phase } = $.model;

      if (!Predicate.isTagged(phase, "Ready") || phase.capturing) {
        return $.model;
      }

      return $.evolve({
        phase: { ...phase, capturing: true, error: null },
      }).run(
        KeepTake.make({
          key: phase.key,
          recordedAt: phase.recordedAt,
          take: $.model.take,
          visibility: phase.visibility,
        }).pipe(
          Command.match({
            onFailure: (reason) => RecorderMessage.FailedKeep({ reason }),
            onSuccess: (noteId) => RecorderMessage.SucceededKeep({ noteId }),
          })
        )
      );
    },
    ClickedStart: ($) =>
      Predicate.isTagged($.model.phase, "Idle") ||
      Predicate.isTagged($.model.phase, "Failed")
        ? $.evolve({
            phase: RecorderPhase.Requesting(),
            take: (take) => take + 1,
          })
        : $.model,
    ClickedStop: ($) =>
      Predicate.isTagged($.model.phase, "Recording")
        ? $.evolve({ phase: { ...$.model.phase, stopping: true } })
        : $.model,
    FailedKeep: ($, { reason }) =>
      Predicate.isTagged($.model.phase, "Ready") && $.model.phase.capturing
        ? $.evolve({
            phase: {
              ...$.model.phase,
              capturing: false,
              error: t.record.captureFailed(reason),
            },
          })
        : $.model,
    FailedTake: ($, { reason, rescue }) => {
      const { phase } = $.model;

      return Predicate.isTagged(phase, "Requesting") ||
        Predicate.isTagged(phase, "Recording") ||
        Predicate.isTagged(phase, "Preparing")
        ? $.evolve({ phase: RecorderPhase.Failed({ reason, rescue }) })
        : $.model;
    },
    PickedAudience: ($, { visibility }) =>
      Predicate.isTagged($.model.phase, "Ready") && !$.model.phase.capturing
        ? $.evolve({ phase: { ...$.model.phase, visibility } })
        : $.model,
    PreparedTake: ($, { url }) =>
      Predicate.isTagged($.model.phase, "Preparing")
        ? $.evolve({
            phase: RecorderPhase.Ready({
              capturing: false,
              error: null,
              key: $.model.phase.key,
              recordedAt: $.model.phase.recordedAt,
              url,
              visibility: "private",
            }),
          })
        : $.model,
    RequestedClose: ($) =>
      canClose($.model.phase)
        ? $.evolve({ phase: RecorderPhase.Idle() }).run(closeToNotes())
        : $.model,
    StoppedTake: ($) =>
      Predicate.isTagged($.model.phase, "Recording")
        ? $.evolve({
            phase: RecorderPhase.Preparing({
              key: $.model.phase.key,
              recordedAt: $.model.phase.recordedAt,
            }),
          })
        : $.model,
    SucceededKeep: ($, { noteId }) =>
      Predicate.isTagged($.model.phase, "Ready") && $.model.phase.capturing
        ? $.evolve({ phase: RecorderPhase.Idle() }).run(
            AppNavigation.Note.replace({
              params: { noteId },
              search: ALL_NOTES,
            }).pipe(Command.asNoop)
          )
        : $.model,
    TickedClock: ($, { seconds }) =>
      Predicate.isTagged($.model.phase, "Recording")
        ? $.evolve({ phase: { ...$.model.phase, seconds } })
        : $.model,
  },
  view: (h, model) => {
    const { phase } = model;

    const resting = (status: string | null) => [
      h.div
        .class("record-sheet-stage")
        .attr("aria-hidden", "true")
        .children(h.div.class("record-sheet-resting")),
      status === null
        ? null
        : h.output.class("record-sheet-status").children(status),
    ];

    const actions = h.div.class("record-sheet-actions");

    const button = (tone: "outline" | "primary") =>
      h.button
        .class(tone === "primary" ? "button primary" : "button")
        .attr("type", "button");

    const takeBody = () =>
      RecorderPhase.match(phase, {
        Failed: (current) => [
          h.p
            .class("record-sheet-error")
            .attr("role", "alert")
            .children(current.reason),
          current.rescue === null
            ? null
            : h.a
                .class("record-sheet-rescue")
                .attrs({ download: "fonoteka-recording", href: current.rescue })
                .children(t.record.downloadOriginal),
          actions.children(
            button("outline")
              .on("click", RecorderMessage.ClickedClose())
              .children(t.common.close),
            button("primary")
              .on("click", RecorderMessage.ClickedStart())
              .children(t.common.tryAgain)
          ),
        ],
        Idle: () => [],
        Preparing: () => resting(t.record.preparing),
        Ready: (current) => [
          h.audio.class("record-sheet-preview").attrs({
            "aria-label": t.record.listenBack,
            controls: "",
            preload: "metadata",
            src: current.url,
          }),
          h.fieldset.class("record-sheet-audience").children(
            h.legend.children(t.record.audience),
            CAPTURE_AUDIENCES.map((option) =>
              h.label.class("share-item").children(
                h.span
                  .class("share-item-icon")
                  .children(icon(h, option.icon, 18)),
                h.span
                  .class("share-item-copy")
                  .children(
                    h.span.class("share-item-title").children(option.label),
                    h.span.class("share-item-desc").children(option.description)
                  ),
                h.input
                  .attrs({
                    name: "record-audience",
                    type: "radio",
                    value: option.value,
                  })
                  .checked(current.visibility === option.value)
                  .disabled(current.capturing)
                  .on("change", ({ checked }) =>
                    checked
                      ? RecorderMessage.PickedAudience({
                          visibility: option.value,
                        })
                      : undefined
                  )
              )
            )
          ),
          current.error === null
            ? null
            : h.p
                .class("record-sheet-error")
                .attr("role", "alert")
                .children(current.error),
          actions.children(
            button("outline")
              .disabled(current.capturing)
              .on("click", RecorderMessage.ClickedDiscard())
              .children(t.common.discard),
            button("primary")
              .disabled(current.capturing)
              .on("click", RecorderMessage.ClickedKeep())
              .children(current.capturing ? t.common.saving : t.record.keep)
          ),
        ],
        Recording: (current) => [
          h.div
            .class("record-sheet-stage")
            .attr("aria-hidden", "true")
            .children(
              h.div.class("record-sheet-halo"),
              h.div.class("record-sheet-orb")
            ),
          h.p
            .class("record-sheet-clock")
            .attr("aria-live", "off")
            .children(durationLabel(current.seconds * 1000)),
          h.button
            .class("record-sheet-stop")
            .attrs({ "aria-label": t.record.stopRecording, type: "button" })
            .on("click", RecorderMessage.ClickedStop())
            .children(h.span),
        ],
        Requesting: () => resting(t.record.waitingForMicrophone),
      });

    const body = Predicate.isTagged(phase, "Idle")
      ? [
          ...resting(null),
          actions.children(
            button("primary")
              .on("click", RecorderMessage.ClickedStart())
              .children(t.record.startRecording)
          ),
        ]
      : [
          h.div
            .class("record-sheet-take")
            .key(`take-${model.take}`)
            .onMount(
              RecordTake({
                stopping:
                  Predicate.isTagged(phase, "Recording") && phase.stopping,
                take: model.take,
              }).pipe(Mount.map(fromReport))
            )
            .children(takeBody()),
        ];

    return Drawer(h, {
      key: "sheet",
      onEmit: (event) =>
        Predicate.isTagged(event, "RequestedClose")
          ? RecorderMessage.RequestedClose()
          : undefined,
      props: { open: true },
      view: (drawer) =>
        h.div
          .class("record-sheet-anchor")
          .children(
            drawer
              .portal(h.div)
              ?.children(
                drawer.backdrop(h.div.class("record-sheet-backdrop")),
                drawer
                  .viewport(h.div.class("record-sheet-viewport"))
                  .children(
                    drawer
                      .popup(h.div.class("record-sheet"))
                      .children(
                        h.div
                          .class("record-sheet-handle")
                          .attr("aria-hidden", "true"),
                        drawer
                          .content(h.div.class("record-sheet-content"))
                          .children(
                            drawer
                              .title(h.h2.class("record-sheet-title"))
                              .children(
                                Predicate.isTagged(phase, "Ready")
                                  ? t.record.keepThisNote
                                  : t.record.newNote
                              ),
                            ...body
                          )
                      )
                  )
              )
          ),
    });
  },
});

export const Recorder = RecorderNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      Microphone.layer,
      SecureRandom.layerWebCrypto,
      KeepTake.layer.pipe(
        Layer.provideMerge(Takes.layer),
        Layer.provide(
          CaptureNote.layer.pipe(Layer.provide(FonotekaBrowser.layer))
        )
      )
    ),
    { local: true }
  )
);
