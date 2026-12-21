import { assert, describe, it } from "@effect/vitest";
import { Effect, Predicate, Schema } from "effect";
import { Router, Subscription } from "effect/ui";
import { Story } from "effect/ui/testing";

import { IdempotencyKeySchema, KeepTake } from "../src/app/record/keep-take.js";
import {
  holdsAudio,
  RecorderMessage,
  RecorderNoDeps,
  RecorderPhase,
} from "../src/app/record/recorder.js";
import { AppRoute } from "../src/app/routes.js";
import { NoteIdSchema } from "../src/client/domain/note.js";
import { t } from "../src/client/i18n/messages.js";

const key = Schema.decodeSync(IdempotencyKeySchema)(
  "0199aaaa-0000-4000-8000-000000000001"
);

const noteId = Schema.decodeSync(NoteIdSchema)(
  "0199bbbb-0000-7000-8000-000000000001"
);

const recordedAt = 1_765_000_000_000;

const url = "blob:take";

const rescue = "blob:rescue";

const tapped = { startsAtOnce: true };

const blocked = Subscription.keyOf("effect/ui/Router/blocked", ["recorder"]);

const ready = (s: ReturnType<typeof Story.start<typeof RecorderNoDeps>>) =>
  s
    .send(RecorderMessage.BeganTake({ key, recordedAt }))
    .send(RecorderMessage.ClickedStop())
    .send(RecorderMessage.StoppedTake())
    .send(RecorderMessage.PreparedTake({ url }));

describe("the recorder", () => {
  it.effect("records a take, keeps it privately, then opens the new note", () =>
    Effect.gen(function* keeps() {
      const s = yield* Story.make(RecorderNoDeps, tapped);

      assert.deepStrictEqual(s.model.phase, RecorderPhase.Requesting());
      assert.strictEqual(s.model.take, 1);
      assert.deepStrictEqual(s.subscriptions, []);

      s.send(RecorderMessage.BeganTake({ key, recordedAt })).send(
        RecorderMessage.TickedClock({ seconds: 4 })
      );
      assert.deepStrictEqual(
        s.model.phase,
        RecorderPhase.Recording({
          key,
          recordedAt,
          seconds: 4,
          stopping: false,
        })
      );
      assert.deepStrictEqual(s.subscriptions, [blocked]);

      s.send(RecorderMessage.ClickedStop())
        .send(RecorderMessage.StoppedTake())
        .send(RecorderMessage.PreparedTake({ url }));
      assert.deepStrictEqual(
        s.model.phase,
        RecorderPhase.Ready({
          capturing: false,
          error: null,
          key,
          recordedAt,
          url,
          visibility: "private",
        })
      );

      s.send(RecorderMessage.ClickedKeep()).expectExact(KeepTake);
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        key,
        recordedAt,
        take: 1,
        visibility: "private",
      });

      s.resolve(KeepTake, noteId).expectExact(Router.Replace);
      assert.deepStrictEqual(s.model.phase, RecorderPhase.Idle());
      assert.deepStrictEqual(s.subscriptions, []);
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        route: AppRoute.Note({
          params: { noteId },
          search: { show: "all", tag: [] },
        }),
      });
      s.resolve(Router.Replace, "navigated");
    })
  );

  it.effect(
    "shares a take with the workspace when Shared collection is picked",
    () =>
      Effect.gen(function* shares() {
        const s = yield* Story.make(RecorderNoDeps, tapped);

        ready(s)
          .send(RecorderMessage.PickedAudience({ visibility: "workspace" }))
          .send(RecorderMessage.ClickedKeep())
          .expectExact(KeepTake);
        assert.deepInclude(s.pending[0]?.command.args, {
          visibility: "workspace",
        });
        s.resolve(KeepTake, noteId).resolve(Router.Replace, "navigated");
      })
  );

  it.effect(
    "keeps the draft and its key when Keep fails, so a retry is safe",
    () =>
      Effect.gen(function* retries() {
        const s = yield* Story.make(RecorderNoDeps, tapped);

        ready(s).send(RecorderMessage.ClickedKeep()).expectExact(KeepTake);
        const first = s.pending[0]?.command.args;

        s.fail(KeepTake, "Fonoteka is out of reach.");
        assert.deepStrictEqual(
          s.model.phase,
          RecorderPhase.Ready({
            capturing: false,
            error: t.record.captureFailed("Fonoteka is out of reach."),
            key,
            recordedAt,
            url,
            visibility: "private",
          })
        );
        assert.deepStrictEqual(s.subscriptions, [blocked]);

        s.send(RecorderMessage.ClickedKeep()).expectExact(KeepTake);
        assert.deepStrictEqual(s.pending[0]?.command.args, first);
        s.resolve(KeepTake, noteId).resolve(Router.Replace, "navigated");
      })
  );

  it.effect("refuses to close while it holds audio or saves it", () =>
    Effect.gen(function* refuses() {
      const s = yield* Story.make(RecorderNoDeps, tapped);

      s.send(RecorderMessage.BeganTake({ key, recordedAt }))
        .send(RecorderMessage.RequestedClose())
        .expectNone();
      assert.strictEqual(s.model.phase._tag, "Recording");

      s.send(RecorderMessage.ClickedStop())
        .send(RecorderMessage.StoppedTake())
        .send(RecorderMessage.RequestedClose())
        .expectNone()
        .send(RecorderMessage.PreparedTake({ url }))
        .send(RecorderMessage.RequestedClose())
        .expectNone()
        .send(RecorderMessage.ClickedKeep())
        .expectExact(KeepTake)
        .keepPending(KeepTake)
        .send(RecorderMessage.RequestedClose())
        .send(RecorderMessage.ClickedDiscard())
        .send(RecorderMessage.ClickedKeep())
        .expectExact(KeepTake);
      assert.strictEqual(s.model.phase._tag, "Ready");
      s.resolve(KeepTake, noteId).resolve(Router.Replace, "navigated");
    })
  );

  it.effect("discards a ready take and goes back to the notes", () =>
    Effect.gen(function* discards() {
      const s = yield* Story.make(RecorderNoDeps, tapped);

      ready(s)
        .send(RecorderMessage.ClickedDiscard())
        .expectExact(Router.Replace);
      assert.deepStrictEqual(s.model.phase, RecorderPhase.Idle());
      assert.deepStrictEqual(s.subscriptions, []);
      assert.deepStrictEqual(s.pending[0]?.command.args, {
        route: AppRoute.Home({ search: { show: "all", tag: [] } }),
      });
      s.resolve(Router.Replace, "navigated");
    })
  );

  it.effect(
    "guards a failed take's rescue until it's closed, and retries with a new take",
    () =>
      Effect.gen(function* rescues() {
        const s = yield* Story.make(RecorderNoDeps, tapped);

        s.send(RecorderMessage.BeganTake({ key, recordedAt }))
          .send(RecorderMessage.ClickedStop())
          .send(RecorderMessage.StoppedTake())
          .send(RecorderMessage.FailedTake({ reason: "No sound.", rescue }));
        assert.deepStrictEqual(
          s.model.phase,
          RecorderPhase.Failed({ reason: "No sound.", rescue })
        );
        assert.deepStrictEqual(s.subscriptions, [blocked]);

        s.send(RecorderMessage.ClickedStart());
        assert.strictEqual(s.model.take, 2);
        assert.strictEqual(s.model.phase._tag, "Requesting");

        s.send(
          RecorderMessage.FailedTake({
            reason: t.record.micDenied,
            rescue: null,
          })
        );
        assert.deepStrictEqual(s.subscriptions, []);
        s.send(RecorderMessage.ClickedClose()).expectExact(Router.Replace);
        s.resolve(Router.Replace, "navigated");
      })
  );

  it("ignores a take's late reports once it was discarded", () => {
    const s = Story.start(RecorderNoDeps, tapped);

    ready(s)
      .send(RecorderMessage.ClickedDiscard())
      .resolve(Router.Replace, "navigated")
      .send(RecorderMessage.StoppedTake())
      .send(RecorderMessage.PreparedTake({ url: "blob:late" }))
      .send(RecorderMessage.BeganTake({ key, recordedAt }))
      .send(RecorderMessage.TickedClock({ seconds: 9 }));
    assert.deepStrictEqual(s.model.phase, RecorderPhase.Idle());
  });

  it("never saves twice at once, and every save carries the take's key", () => {
    const otherKey = Schema.decodeSync(IdempotencyKeySchema)(
      "0199aaaa-0000-4000-8000-000000000002"
    );

    const { states } = Story.explore(
      RecorderNoDeps,
      { startsAtOnce: false },
      {
        commands: [
          [KeepTake, { error: ["offline"], success: [noteId] }],
          [Router.Replace, { success: ["navigated"] }],
        ],
        depth: 9,
        invariant: ({ model, pending, subscriptions }) => {
          const saves = pending.filter(
            ({ command }) => command.name === "record/KeepTake"
          );

          assert.isAtMost(saves.length, 1);
          assert.strictEqual(
            Predicate.isTagged(model.phase, "Ready") && model.phase.capturing,
            saves.length === 1
          );

          for (const { command } of saves) {
            assert.strictEqual(model.phase._tag, "Ready");
            assert.deepInclude(command.args, {
              key: Predicate.isTagged(model.phase, "Ready")
                ? model.phase.key
                : null,
              take: model.take,
            });
          }

          assert.strictEqual(
            subscriptions().includes(blocked),
            holdsAudio(model.phase)
          );
        },
        messages: [
          RecorderMessage.ClickedStart(),
          RecorderMessage.BeganTake({ key, recordedAt }),
          RecorderMessage.BeganTake({ key: otherKey, recordedAt }),
          RecorderMessage.ClickedStop(),
          RecorderMessage.StoppedTake(),
          RecorderMessage.PreparedTake({ url }),
          RecorderMessage.FailedTake({ reason: "No sound.", rescue }),
          RecorderMessage.ClickedKeep(),
          RecorderMessage.PickedAudience({ visibility: "workspace" }),
          RecorderMessage.ClickedDiscard(),
          RecorderMessage.RequestedClose(),
        ],
        transition: ({ after, before, message }) => {
          if (
            (Predicate.isTagged(message, "RequestedClose") ||
              Predicate.isTagged(message, "ClickedClose")) &&
            (Predicate.isTagged(before.phase, "Recording") ||
              Predicate.isTagged(before.phase, "Preparing") ||
              Predicate.isTagged(before.phase, "Ready"))
          ) {
            assert.deepStrictEqual(after, before);
          }

          if (
            Predicate.isTagged(before.phase, "Ready") &&
            Predicate.isTagged(after.phase, "Ready") &&
            before.phase.capturing
          ) {
            assert.strictEqual(after.phase.key, before.phase.key);
            assert.strictEqual(after.phase.visibility, before.phase.visibility);
          }
        },
      }
    );

    assert.isAbove(states, 20);
  });
});
