import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Dialog, DialogEvents, Menu, MenuEvents } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";

import { MarkNoteOpened } from "../src/app/note-marks/mark-note-opened.js";
import { CopyText } from "../src/app/note/copy-text.js";
import { NotePaneEvents, NotePaneNoDeps } from "../src/app/note/note-pane.js";
import type { Session } from "../src/client/domain/session.js";
import { SetDictionary } from "../src/client/fonoteka-admin/commands/set-dictionary.js";
import { CreateShareLink } from "../src/client/fonoteka-browser/commands/create-share-link.js";
import { DeleteNote } from "../src/client/fonoteka-browser/commands/delete-note.js";
import { DiscardTranscriptEdit } from "../src/client/fonoteka-browser/commands/discard-transcript-edit.js";
import { EditTranscript } from "../src/client/fonoteka-browser/commands/edit-transcript.js";
import { ReprocessNote } from "../src/client/fonoteka-browser/commands/reprocess-note.js";
import { SetNoteVisibility } from "../src/client/fonoteka-browser/commands/set-note-visibility.js";
import { makeNote } from "./fixtures.js";

const alex: Session = {
  email: "alex@example.com",
  id: "alex",
  name: "Alex",
  role: "admin",
};

const sam: Session = {
  ...alex,
  email: "sam@example.com",
  id: "sam",
  name: "Sam",
  role: "member",
};

const privateNote = makeNote(1, {
  ownerId: "alex",
  ownerName: "Alex",
  recordedAt: 1_765_000_000_000,
  tags: ["kids"],
  title: "Leo's first full sentence",
  transcript: "More blueberries please.",
  visibility: "private",
});

const sharedNote = makeNote(1, {
  ...privateNote,
  visibility: "workspace",
});

const linkNote = makeNote(1, {
  ...privateNote,
  sharedByLink: true,
  visibility: "workspace",
});

const linkToken = "ab".repeat(32);

const shareButton = Locator.className("share-button");

const linkOption = HtmlLocator.role("menuitemradio", {
  name: /Share to anyone with a link/u,
});

const linkField = HtmlLocator.role("textbox", { name: "Link to this note" });

const openShare = MenuEvents.RequestedOpen({
  reason: "trigger-press",
  triggerId: null,
});

const samsNote = makeNote(2, {
  ownerId: "sam",
  ownerName: "Sam",
  recordedAt: 1_765_000_000_000,
  title: "Bedtime story",
  visibility: "workspace",
});

const open = (
  viewer: Session,
  shown = privateNote,
  dictionary: readonly string[] = []
) =>
  Effect.gen(function* openPane() {
    const s = yield* HtmlScene.make(NotePaneNoDeps, {
      closeHref: "#/",
      noteId: shown.id,
      viewer,
    });

    const opened = s
      .expectExact(MarkNoteOpened.make({ noteId: shown.id }))
      .resolve(MarkNoteOpened, Component.noop)
      .loaded("taxonomy", { tags: [] })
      .loaded("note", shown);

    return viewer.role === "admin"
      ? opened.loaded("dictionary", { terms: dictionary })
      : opened;
  });

describe("the note pane", () => {
  it.effect(
    "shares a private note with the collection through the Share dropdown",
    () =>
      Effect.gen(function* authorShares() {
        const s = yield* open(alex, privateNote);

        s.expect(
          HtmlLocator.role("heading", { name: "Leo's first full sentence" })
        )
          .toExist()
          .expect(shareButton)
          .toHaveText("Share")
          .expect(HtmlLocator.role("radiogroup"))
          .toBeAbsent()
          .childEmit(
            Menu,
            "share",
            MenuEvents.RequestedOpen({
              reason: "trigger-press",
              triggerId: null,
            })
          )
          .expect(HtmlLocator.role("menuitemradio", { name: /Only me/u }))
          .toHaveAttribute("aria-checked", "true")
          .expect(
            HtmlLocator.role("menuitemradio", { name: /Share to collection/u })
          )
          .toHaveAttribute("aria-checked", "false")
          .expect(linkOption)
          .toHaveAttribute("aria-checked", "false")
          .childEmit(
            Menu,
            "share",
            MenuEvents.Picked({ checked: true, value: "private" })
          )
          .expectNone()
          .childEmit(
            Menu,
            "share",
            MenuEvents.RequestedOpen({
              reason: "trigger-press",
              triggerId: null,
            })
          )
          .childEmit(
            Menu,
            "share",
            MenuEvents.Picked({ checked: true, value: "workspace" })
          )
          .emitted(NotePaneEvents.ChangedVisibility({ noteId: privateNote.id }))
          .expectExact(SetNoteVisibility);

        expect(s.pending[0]?.command.args).toEqual({
          params: { noteId: privateNote.id },
          payload: { visibility: "workspace" },
        });

        s.resolve(SetNoteVisibility, sharedNote)
          .expect(HtmlLocator.role("menu"))
          .toBeAbsent();
      })
  );

  it.effect(
    "makes a link for a private note, shows it to copy, and switches it off when the author picks the collection",
    () =>
      Effect.gen(function* authorSharesByLink() {
        const s = yield* open(alex, privateNote);

        s.expect(linkField)
          .toBeAbsent()
          .childEmit(Menu, "share", openShare)
          .childEmit(
            Menu,
            "share",
            MenuEvents.Picked({ checked: true, value: "link" })
          )
          .emitted(NotePaneEvents.ChangedVisibility({ noteId: privateNote.id }))
          .expectExact(CreateShareLink);

        expect(s.pending[0]?.command.args).toEqual({
          params: { noteId: privateNote.id },
          payload: {},
        });

        s.resolve(CreateShareLink, {
          note: linkNote,
          path: `/#/s/${linkToken}`,
          token: linkToken,
        })
          .loaded("note", linkNote)
          .expect(linkField)
          .toHaveValue(`${window.location.origin}/#/s/${linkToken}`)
          .expect(shareButton)
          .toHaveText("Link")
          .click(HtmlLocator.role("button", { name: "Copy link" }))
          .expectExact(CopyText);

        expect(s.pending[0]?.command.args).toEqual({
          text: `${window.location.origin}/#/s/${linkToken}`,
        });

        s.resolve(CopyText, Component.noop)
          .expect(HtmlLocator.role("button", { name: "Copied" }))
          .toExist()
          .childEmit(Menu, "share", openShare)
          .expect(linkOption)
          .toHaveAttribute("aria-checked", "true")
          .expect(
            HtmlLocator.role("menuitemradio", { name: /Share to collection/u })
          )
          .toHaveAttribute("aria-checked", "false")
          .childEmit(
            Menu,
            "share",
            MenuEvents.Picked({ checked: true, value: "workspace" })
          )
          .emitted(NotePaneEvents.ChangedVisibility({ noteId: privateNote.id }))
          .expectExact(SetNoteVisibility);

        expect(s.pending[0]?.command.args).toEqual({
          params: { noteId: privateNote.id },
          payload: { visibility: "workspace" },
        });

        s.resolve(SetNoteVisibility, sharedNote)
          .loaded("note", sharedNote)
          .expect(linkField)
          .toBeAbsent()
          .expect(shareButton)
          .toHaveText("Shared");
      })
  );

  it.effect("shows a shared note's audience and lets the author unshare", () =>
    Effect.gen(function* authorUnshares() {
      const s = yield* open(alex, sharedNote);

      s.expect(shareButton)
        .toHaveText("Shared")
        .childEmit(
          Menu,
          "share",
          MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null })
        )
        .expect(
          HtmlLocator.role("menuitemradio", { name: /Share to collection/u })
        )
        .toHaveAttribute("aria-checked", "true")
        .childEmit(
          Menu,
          "share",
          MenuEvents.Picked({ checked: true, value: "private" })
        )
        .emitted(NotePaneEvents.ChangedVisibility({ noteId: sharedNote.id }))
        .expectExact(SetNoteVisibility);

      expect(s.pending[0]?.command.args).toEqual({
        params: { noteId: sharedNote.id },
        payload: { visibility: "private" },
      });

      s.resolve(SetNoteVisibility, privateNote);
    })
  );

  it.effect("shows someone else's note's audience without a share button", () =>
    Effect.gen(function* readerAudience() {
      const s = yield* open(sam, sharedNote);

      s.expect(shareButton)
        .toBeAbsent()
        .expect(Locator.text("Shared collection"))
        .toExist()
        .expect(HtmlLocator.role("button", { name: "Delete note" }))
        .toBeAbsent();
    })
  );

  it.effect(
    "lets an admin delete a shared note but not change its sharing",
    () =>
      Effect.gen(function* adminOnSamsNote() {
        const s = yield* open(alex, samsNote);

        s.expect(shareButton)
          .toBeAbsent()
          .expect(HtmlLocator.role("button", { name: "Delete note" }))
          .toExist();
      })
  );

  it.effect("deletes only after the confirmation, then tells the page", () =>
    Effect.gen(function* deleteNote() {
      const s = yield* open(alex, sharedNote);

      s.expect(HtmlLocator.role("button", { name: "Delete note" }))
        .toExist()
        .childEmit(
          Dialog,
          "delete",
          DialogEvents.RequestedOpen({ triggerId: null })
        )
        .expect(HtmlLocator.role("alertdialog", { name: "Delete this note?" }))
        .toExist()
        .expectNone()
        .click(HtmlLocator.role("button", { name: "Delete" }))
        .expectExact(DeleteNote)
        .resolve(DeleteNote, { deleted: true })
        .emitted(NotePaneEvents.Deleted());

      expect(s.pending).toEqual([]);
    })
  );

  it.effect(
    "lets the author fix the transcript, then offers the corrected name for the dictionary",
    () =>
      Effect.gen(function* editsAndOffers() {
        const misheard = makeNote(1, {
          ...privateNote,
          transcript: "Nie pamiętał bezry. Jakie to słodkie.",
        });

        const s = yield* open(alex, misheard, ["Ignaś"]);
        const editor = HtmlLocator.role("textbox", { name: "Transcript" });

        s.click(HtmlLocator.role("button", { name: "Edit transcript" }))
          .expect(editor)
          .toHaveValue("Nie pamiętał bezry. Jakie to słodkie.")
          .type(editor, "Nie pamiętał Ezry. Jakie to słodkie.")
          .submit(Locator.className("transcript-editor"))
          .expectExact(EditTranscript);

        expect(s.pending[0]?.command.args).toEqual({
          params: { noteId: misheard.id },
          payload: { text: "Nie pamiętał Ezry. Jakie to słodkie." },
        });

        s.resolve(
          EditTranscript,
          makeNote(1, {
            ...misheard,
            transcript: "Nie pamiętał Ezry. Jakie to słodkie.",
          })
        )
          .expect(HtmlLocator.role("textbox", { name: "Add to dictionary" }))
          .toHaveValue("Ezry")
          .submit(Locator.className("dictionary-offer-form"))
          .expectExact(SetDictionary);

        expect(s.pending[0]?.command.args).toEqual({
          payload: { terms: ["Ignaś", "Ezry"] },
        });

        s.resolve(SetDictionary, { terms: ["Ignaś", "Ezry"] })
          .expect(HtmlLocator.role("textbox", { name: "Add to dictionary" }))
          .toBeAbsent();
      })
  );

  it.effect(
    "lets a member edit their own transcript without offering the admins' dictionary",
    () =>
      Effect.gen(function* memberEdits() {
        const s = yield* open(sam, samsNote);
        const editor = HtmlLocator.role("textbox", { name: "Transcript" });

        s.click(HtmlLocator.role("button", { name: "Edit transcript" }))
          .type(editor, "Bedtime story about Ezra")
          .submit(Locator.className("transcript-editor"))
          .expectExact(EditTranscript)
          .resolve(EditTranscript, samsNote)
          .expect(HtmlLocator.role("textbox", { name: "Add to dictionary" }))
          .toBeAbsent();
      })
  );

  it.effect("offers no edit button on someone else's note", () =>
    Effect.gen(function* readerOnly() {
      const s = yield* open(sam, sharedNote);

      s.expect(
        HtmlLocator.role("button", { name: "Edit transcript" })
      ).toBeAbsent();
    })
  );

  it.effect("re-transcribes a note on request", () =>
    Effect.gen(function* retranscribes() {
      const s = yield* open(alex, privateNote);

      s.click(
        HtmlLocator.role("button", { name: "Re-transcribe" })
      ).expectExact(ReprocessNote);

      expect(s.pending[0]?.command.args).toEqual({
        params: { noteId: privateNote.id },
        payload: {},
      });

      s.expect(Locator.text("Transcribing again…"))
        .toExist()
        .resolve(ReprocessNote, privateNote)
        .expect(HtmlLocator.role("button", { name: "Re-transcribe" }))
        .toExist();
    })
  );

  it.effect("shows a failed note's transcript and lets its author retry", () =>
    Effect.gen(function* retriesFailed() {
      const failed = makeNote(1, { ...privateNote, state: "failed" });

      const s = yield* open(alex, failed);

      s.expect(Locator.text("Couldn’t process"))
        .toExist()
        .expect(Locator.text("More blueberries please."))
        .toExist()
        .click(HtmlLocator.role("button", { name: "Re-transcribe" }))
        .expectExact(ReprocessNote)
        .resolve(ReprocessNote, privateNote);
    })
  );

  it.effect(
    "keeps a correction shown when a newer transcript arrives, and lets the author choose",
    () =>
      Effect.gen(function* choosesTranscript() {
        const corrected = makeNote(1, {
          ...privateNote,
          newTranscript: "Nie pamiętał Ezry wcale.",
          transcript: "Nie pamiętał Ezry.",
        });

        const s = yield* open(alex, corrected);

        s.expect(Locator.text("A new transcript is ready."))
          .toExist()
          .expect(Locator.text("Nie pamiętał Ezry."))
          .toExist()
          .click(HtmlLocator.role("button", { name: "Keep mine" }))
          .expectExact(EditTranscript);

        expect(s.pending[0]?.command.args).toEqual({
          params: { noteId: corrected.id },
          payload: { text: "Nie pamiętał Ezry." },
        });

        s.resolve(EditTranscript, corrected)
          .click(HtmlLocator.role("button", { name: "Use it" }))
          .expectExact(DiscardTranscriptEdit);

        expect(s.pending[0]?.command.args).toEqual({
          params: { noteId: corrected.id },
          query: {},
        });

        s.resolve(DiscardTranscriptEdit, corrected);
      })
  );

  it.effect(
    "shows a reader neither the banner nor the transcript actions",
    () =>
      Effect.gen(function* readerSeesNoChoice() {
        const s = yield* open(
          sam,
          makeNote(1, {
            ...sharedNote,
            newTranscript: "Nie pamiętał Ezry wcale.",
          })
        );

        s.expect(Locator.text("A new transcript is ready."))
          .toBeAbsent()
          .expect(HtmlLocator.role("button", { name: "Re-transcribe" }))
          .toBeAbsent();
      })
  );
});
