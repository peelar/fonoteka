import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Drawer, DrawerEvents } from "effect/ui/kit";
import { Locator, Scene } from "effect/ui/testing";

import { AppMessage, AppNoDeps } from "../src/app/app.js";
import { IdempotencyKeySchema, KeepTake } from "../src/app/record/keep-take.js";
import { RecordTake, TakeReport } from "../src/app/record/record-take.js";
import { Recorder, RecorderNoDeps } from "../src/app/record/recorder.js";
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

const heading = (name: string) => HtmlLocator.role("heading", { name });

const status = HtmlLocator.role("status");

const alert = HtmlLocator.role("alert");

const start = HtmlLocator.role("button", { name: "Record" });

const stop = HtmlLocator.role("button", { name: "Stop recording" });

const keep = HtmlLocator.role("button", { name: "Keep" });

const saving = HtmlLocator.role("button", { name: "Saving" });

const discard = HtmlLocator.role("button", { name: "Discard" });

const onlyMe = HtmlLocator.role("radio", { name: /^Only me/u });

const collection = HtmlLocator.role("radio", { name: /^Shared collection/u });

const clock = Locator.className("record-sheet-clock");

const tapped = { startsAtOnce: true };

describe("the record sheet", () => {
  it.effect("waits for a tap when the page opened on it", () =>
    Effect.gen(function* waits() {
      const s = yield* HtmlScene.make(RecorderNoDeps, { startsAtOnce: false });

      s.expect(status)
        .toBeAbsent()
        .click(start)
        .expectMount(RecordTake({ stopping: false, take: 1 }))
        .expect(status)
        .toHaveText("Waiting for the microphone");
    })
  );

  it.effect(
    "records with a live clock, then keeps the take and retries a failed save",
    () =>
      Effect.gen(function* records() {
        const s = yield* HtmlScene.make(RecorderNoDeps, tapped);

        s.expect(heading("New note"))
          .toExist()
          .expectMount(RecordTake({ stopping: false, take: 1 }))
          .expect(status)
          .toHaveText("Waiting for the microphone")
          .mounted(RecordTake, TakeReport.Began({ key, recordedAt }))
          .expect(clock)
          .toHaveText("0:00")
          .mounted(RecordTake, TakeReport.Ticked({ seconds: 65 }))
          .expect(clock)
          .toHaveText("1:05")
          .click(stop)
          .expectMount(RecordTake({ stopping: true, take: 1 }))
          .mounted(RecordTake, TakeReport.Stopped())
          .expectMount(RecordTake({ stopping: false, take: 1 }))
          .expect(status)
          .toHaveText("Preparing")
          .mounted(RecordTake, TakeReport.Prepared({ url: "blob:take" }))
          .expect(heading("Keep this note?"))
          .toExist()
          .expect(Locator.className("record-sheet-preview"))
          .toHaveAttribute("src", "blob:take")
          .expect(onlyMe)
          .toBeChecked()
          .expect(collection)
          .toBeChecked(false)
          .change(collection, { checked: true })
          .expect(onlyMe)
          .toBeChecked(false)
          .expect(collection)
          .toBeChecked()
          .click(keep)
          .expectExact(KeepTake)
          .expect(saving)
          .toBeDisabled()
          .expect(discard)
          .toBeDisabled()
          .expect(onlyMe)
          .toBeDisabled()
          .expect(collection)
          .toBeDisabled()
          .fail(KeepTake, "Fonoteka is out of reach.")
          .expect(alert)
          .toHaveText(t.record.captureFailed("Fonoteka is out of reach."))
          .click(keep)
          .expectExact(KeepTake);

        assert.deepStrictEqual(s.pending[0]?.command.args, {
          key,
          recordedAt,
          take: 1,
          visibility: "workspace",
        });

        s.resolve(KeepTake, noteId)
          .expectExact(Router.Replace)
          .resolve(Router.Replace, "navigated");
      })
  );

  it.effect("refuses a swipe or Escape while recording", () =>
    Effect.gen(function* refuses() {
      const s = yield* HtmlScene.make(RecorderNoDeps, tapped);

      s.expectMount(RecordTake({ stopping: false, take: 1 }))
        .mounted(RecordTake, TakeReport.Began({ key, recordedAt }))
        .childEmit(
          Drawer,
          "sheet",
          DrawerEvents.RequestedClose({ reason: "swipe" })
        )
        .childEmit(
          Drawer,
          "sheet",
          DrawerEvents.RequestedClose({ reason: "escape-key" })
        )
        .expectNone()
        .expect(stop)
        .toExist();
    })
  );

  it.effect("closes back to the notes when nothing was recorded", () =>
    Effect.gen(function* closes() {
      const s = yield* HtmlScene.make(RecorderNoDeps, tapped);

      s.expectMount(RecordTake({ stopping: false, take: 1 }))
        .childEmit(
          Drawer,
          "sheet",
          DrawerEvents.RequestedClose({ reason: "outside-press" })
        )
        .expectExact(Router.Replace);

      assert.deepStrictEqual(s.pending[0]?.command.args, {
        route: AppRoute.Home({ search: { show: "all", tag: [] } }),
      });
      s.resolve(Router.Replace, "navigated");
    })
  );

  it.effect(
    "offers the original audio when conversion fails, and tries again with a new take",
    () =>
      Effect.gen(function* rescues() {
        const s = yield* HtmlScene.make(RecorderNoDeps, tapped);

        s.expectMount(RecordTake({ stopping: false, take: 1 }))
          .mounted(RecordTake, TakeReport.Began({ key, recordedAt }))
          .click(stop)
          .expectMount(RecordTake({ stopping: true, take: 1 }))
          .mounted(RecordTake, TakeReport.Stopped())
          .expectMount(RecordTake({ stopping: false, take: 1 }))
          .mounted(
            RecordTake,
            TakeReport.Failed({
              reason: t.record.noSound,
              rescue: "blob:original",
            })
          )
          .expect(alert)
          .toHaveText(t.record.noSound)
          .expect(HtmlLocator.role("link", { name: t.record.downloadOriginal }))
          .toHaveAttributes({
            download: "fonoteka-recording",
            href: "blob:original",
          })
          .click(HtmlLocator.role("button", { name: "Try again" }))
          .expectMount(RecordTake({ stopping: false, take: 2 }))
          .mounted(
            RecordTake,
            TakeReport.Failed({ reason: t.record.micDenied, rescue: null })
          )
          .expect(alert)
          .toHaveText(t.record.micDenied)
          .expect(HtmlLocator.role("link"))
          .toBeAbsent()
          .click(HtmlLocator.role("button", { name: "Close" }))
          .expectExact(Router.Replace)
          .resolve(Router.Replace, "navigated");
      })
  );
});

const recorders = (view: Parameters<typeof Scene.children>[0]) =>
  Scene.children(view, Recorder).map(({ props }) => props);

describe("the app at the record address", () => {
  const viewer = {
    email: "grace@example.com",
    id: "grace",
    name: "Grace",
    role: "member",
  } as const;

  it.effect("records at once when someone taps Record", () =>
    Effect.gen(function* taps() {
      const s = yield* HtmlScene.make(AppNoDeps, {
        route: AppRoute.Home({ search: { show: "all", tag: [] } }),
      });

      const [routeChanges] = s.subscriptions;
      assert.isDefined(routeChanges);

      s.loaded("session", viewer).subscription(
        routeChanges,
        AppMessage.ChangedRoute({ route: AppRoute.Record() })
      );

      assert.deepStrictEqual(recorders(s.view), [{ startsAtOnce: true }]);
    })
  );

  it.effect("leaves the microphone off when the page opens there", () =>
    Effect.gen(function* opens() {
      const s = yield* HtmlScene.make(AppNoDeps, { route: AppRoute.Record() });

      s.loaded("session", viewer).expectNone();

      assert.deepStrictEqual(recorders(s.view), [{ startsAtOnce: false }]);
    })
  );
});
