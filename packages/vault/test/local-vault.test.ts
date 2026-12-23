import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  DeviceIdSchema,
  IdempotencyKeySchema,
  NoteIdSchema,
  PersonIdSchema,
  recordedCapture,
  Vault,
  WorkspaceIdSchema,
} from "@fonoteka/core";
import type {
  NewCapture,
  Note,
  NoteCursor,
  PersonId,
  Visibility,
} from "@fonoteka/core";
import { Effect, FileSystem, Layer, Option, Redacted, Schema } from "effect";
import * as Arbitrary from "effect/Arbitrary";
import { SecureRandom } from "effect/crypto";

import { localVaultLayer } from "../src/index.js";

const primary = Schema.decodeSync(WorkspaceIdSchema)("primary");

const vaultAt = (directory: string) =>
  localVaultLayer({
    auth: {
      baseUrl: Option.some("http://fonoteka.test"),
      secret: Redacted.make("test-secret-that-is-long-enough-for-better-auth"),
    },
    directory,
  });

const owners = ["ada", "grace"].map((name) =>
  Schema.decodeSync(PersonIdSchema)(name)
);

const neighbour = Schema.decodeSync(WorkspaceIdSchema)("neighbour");

const makeCapture = Effect.fn("makeCapture")(function* makeCapture(
  receivedAt: number,
  ownerId: PersonId | null = null,
  visibility: Visibility = "workspace"
) {
  const random = yield* SecureRandom.SecureRandom;

  const id = yield* random
    .uuidV7()
    .pipe(Effect.flatMap(Schema.decodeEffect(NoteIdSchema)));

  const idempotencyKey = yield* random
    .uuidV4()
    .pipe(Effect.flatMap(Schema.decodeEffect(IdempotencyKeySchema)));

  return {
    audioKey: `audio/${id}.wav`,
    byteLength: 4,
    contentType: "audio/wav",
    deviceId: null,
    durationMs: null,
    id,
    idempotencyKey,
    ownerId,
    receivedAt,
    recordedAt: receivedAt,
    sha256: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    visibility,
  } satisfies NewCapture;
});

const inTempVault = <A, E, R>(
  use: (directory: string) => Effect.Effect<A, E, R>
) =>
  Effect.gen(function* provisionTempVault() {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = yield* fileSystem.makeTempDirectoryScoped();

    return yield* use(directory);
  });

const readAllPages = Effect.fn("readAllPages")(function* readAllPages(
  limit: number,
  maximumPages: number,
  owner: Option.Option<PersonId | null> = Option.none()
) {
  const vault = yield* Vault;
  const seen: Note[] = [];
  let after = Option.none<NoteCursor>();

  for (let pages = 0; pages < maximumPages; pages += 1) {
    const page = yield* vault.listNotes(primary, limit, after, owner);
    seen.push(...page.notes);

    if (page.next === null) {
      return seen;
    }

    after = Option.some(page.next);
  }

  return yield* Effect.die(
    new Error(`paging did not finish within ${maximumPages} pages`)
  );
});

const tag = (name: string, description = `About ${name}`) => ({
  description,
  name,
});

const suggest = (name: string, noteIds: readonly Note["id"][]) => ({
  at: 5000,
  model: "fake-suggester",
  noteCount: 9,
  suggestions: [{ ...tag(name), noteIds, tag: name.toLowerCase() }],
});

const summary = (entries: readonly { tag: string; tone: string }[]) =>
  entries.map((entry) => `${entry.tag}:${entry.tone}`);

const PagingScenario = Schema.Struct({
  limit: Schema.Int.check(Schema.isBetween({ maximum: 7, minimum: 1 })),
  receivedTimes: Schema.Array(
    Schema.Struct({
      owner: Schema.Int.check(Schema.isBetween({ maximum: 2, minimum: 0 })),
      private: Schema.Boolean,
      time: Schema.Int.check(Schema.isBetween({ maximum: 4, minimum: 0 })),
    })
  ).check(Schema.isMaxLength(20)),
});

interface Ordered {
  readonly id: string;
  readonly receivedAt: number;
}

const newestFirst = (left: Ordered, right: Ordered) =>
  right.receivedAt - left.receivedAt || (right.id > left.id ? 1 : -1);

it.layer(
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layerDigest,
    NodeCrypto.layerSecureRandom
  )
)("local SQLite vault", (test) => {
  describe("captures", () => {
    test.effect("replaying an idempotency key writes nothing", () =>
      inTempVault((directory) =>
        Effect.gen(function* replay() {
          const vault = yield* Vault;
          const capture = yield* makeCapture(1000);
          const first = yield* vault.recordCapture(primary, capture);

          const replayed = yield* vault.recordCapture(primary, {
            ...capture,
            id: (yield* makeCapture(2000)).id,
          });

          const page = yield* vault.listNotes(
            primary,
            100,
            Option.none(),
            Option.none()
          );

          expect(recordedCapture.$is("Recorded")(first)).toBe(true);
          expect(recordedCapture.$is("Duplicate")(replayed)).toBe(true);
          expect(replayed.note.id).toBe(capture.id);
          expect(page.notes.map((note) => note.id)).toEqual([capture.id]);
          expect(page.notes[0]?.state).toBe("captured");
        }).pipe(Effect.provide(vaultAt(directory)))
      )
    );

    test.effect("keeps workspaces apart", () =>
      inTempVault((directory) =>
        Effect.gen(function* isolation() {
          const vault = yield* Vault;
          const capture = yield* makeCapture(1000);
          yield* vault.recordCapture(primary, capture);

          expect(Option.isSome(yield* vault.getNote(primary, capture.id))).toBe(
            true
          );
          expect(
            Option.isNone(yield* vault.getNote(neighbour, capture.id))
          ).toBe(true);
          expect(
            Option.isNone(
              yield* vault.findByIdempotencyKey(
                neighbour,
                capture.idempotencyKey
              )
            )
          ).toBe(true);
        }).pipe(Effect.provide(vaultAt(directory)))
      )
    );

    test.effect("survives closing and reopening the workspace file", () =>
      inTempVault((directory) =>
        Effect.gen(function* reopen() {
          const capture = yield* makeCapture(1000);

          yield* Vault.use((vault) =>
            vault.recordCapture(primary, capture)
          ).pipe(Effect.provide(vaultAt(directory)));

          const found = yield* Vault.use((vault) =>
            vault.getNote(primary, capture.id)
          ).pipe(Effect.provide(vaultAt(directory)));

          expect(Option.getOrUndefined(found)?.sha256).toBe(capture.sha256);
        })
      )
    );

    test.effect(
      "reads back the capture's duration and its recording device's name",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* deviceAndDuration() {
            const vault = yield* Vault;
            const random = yield* SecureRandom.SecureRandom;

            const deviceId = yield* random
              .uuidV7()
              .pipe(Effect.flatMap(Schema.decodeEffect(DeviceIdSchema)));

            yield* vault.registerDevice(primary, {
              createdAt: 500,
              id: deviceId,
              name: "Kitchen",
              ownerId: null,
              tokenSha256: "unused",
            });

            const fromDevice = {
              ...(yield* makeCapture(1000)),
              deviceId,
              durationMs: 48_250,
            };

            const anonymous = yield* makeCapture(2000);
            yield* vault.recordCapture(primary, fromDevice);
            yield* vault.recordCapture(primary, anonymous);

            const recorded = Option.getOrUndefined(
              yield* vault.getNote(primary, fromDevice.id)
            );

            const unattributed = Option.getOrUndefined(
              yield* vault.getNote(primary, anonymous.id)
            );

            expect(recorded?.deviceName).toBe("Kitchen");
            expect(recorded?.durationMs).toBe(48_250);
            expect(unattributed?.deviceName).toBeNull();
            expect(unattributed?.durationMs).toBeNull();
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "claims an ownerless note on visibility change without overwriting an existing owner",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* claimOwner() {
            const vault = yield* Vault;
            const [ada, grace] = owners;

            if (ada === undefined || grace === undefined) {
              throw new Error("Expected two test owners.");
            }

            const unowned = yield* makeCapture(1000, null, "workspace");
            const owned = yield* makeCapture(2000, grace, "workspace");
            yield* vault.recordCapture(primary, unowned);
            yield* vault.recordCapture(primary, owned);

            const claimed = Option.getOrUndefined(
              yield* vault.setVisibility(
                primary,
                unowned.id,
                "private",
                Option.some(ada)
              )
            );

            const unchangedOwner = Option.getOrUndefined(
              yield* vault.setVisibility(
                primary,
                owned.id,
                "private",
                Option.some(ada)
              )
            );

            expect(claimed?.visibility).toBe("private");
            expect(claimed?.ownerId).toBe(ada);
            expect(unchangedOwner?.visibility).toBe("private");
            expect(unchangedOwner?.ownerId).toBe(grace);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("search", () => {
    const noteWith = Effect.fn("noteWith")(function* noteWith(
      title: string,
      text: string,
      owner: PersonId | null = null,
      visibility: Visibility = "workspace"
    ) {
      const vault = yield* Vault;
      const capture = yield* makeCapture(1000, owner, visibility);
      yield* vault.recordCapture(primary, capture);
      yield* vault.saveTranscript(
        primary,
        capture.id,
        { language: "pl", model: "test", text },
        2000
      );
      yield* vault.saveClassification(
        primary,
        capture.id,
        { model: "test", summary: "", tags: [], title },
        2000
      );

      return capture.id;
    });

    test.effect(
      "puts notes with the words as typed first, then near spellings and other forms, ignoring accents and hidden notes",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* fuzzySearch() {
            const vault = yield* Vault;
            const [ada, grace] = owners;

            if (ada === undefined || grace === undefined) {
              throw new Error("Expected two test owners.");
            }

            const rug = yield* noteWith(
              "Wpadka w salonie",
              "Dziecko zrobiło kupę na dywan"
            );

            const leaves = yield* noteWith("Jesień", "Wielka kupa liści");
            yield* noteWith("Zakupy", "Kupiłem chleb i mleko");
            const budget = yield* noteWith("Budget", "The quarterly budget");

            const hidden = yield* noteWith(
              "Spacer",
              "Pies zostawił kupą",
              grace,
              "private"
            );

            const ids = (query: string, reader = Option.some(ada)) =>
              vault
                .search(primary, query, 10, reader)
                .pipe(Effect.map((hits) => hits.map((hit) => hit.id)));

            expect(yield* ids("kupa")).toEqual([leaves, rug]);
            expect(yield* ids("kupę")).toEqual([rug, leaves]);
            expect(yield* ids("kupa", Option.none())).toContain(hidden);
            expect(yield* ids("budzet")).toEqual([budget]);
            expect(yield* ids("bugdet")).toEqual([budget]);
            expect(yield* ids("dywanu salon")).toEqual([rug]);
            expect(yield* ids("kupa budget")).toEqual([]);
            expect(yield* ids("zzz")).toEqual([]);

            const [first, second] = yield* vault.search(
              primary,
              "kupa",
              10,
              Option.some(ada)
            );

            expect(first?.excerpt).toEqual([
              { match: false, text: "Wielka " },
              { match: true, text: "kupa" },
              { match: false, text: " liści" },
            ]);
            expect(
              second?.excerpt?.filter((part) => part.match).map((p) => p.text)
            ).toEqual(["kupę"]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("deleting", () => {
    test.effect(
      "removes a note with its derivations, keeps its neighbours, and is idempotent",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* deletion() {
            const vault = yield* Vault;
            const doomed = yield* makeCapture(1000);
            const kept = yield* makeCapture(2000);
            yield* vault.recordCapture(primary, doomed);
            yield* vault.recordCapture(primary, kept);

            for (const capture of [doomed, kept]) {
              yield* vault.saveTranscript(
                primary,
                capture.id,
                {
                  language: "en",
                  model: "test",
                  text: "tomatoes by the fence",
                },
                3000
              );
              yield* vault.saveClassification(
                primary,
                capture.id,
                {
                  model: "test",
                  summary: "",
                  tags: ["garden"],
                  title: "Tomatoes",
                },
                3000
              );
            }

            const removed = yield* vault.deleteNote(primary, doomed.id);
            const again = yield* vault.deleteNote(primary, doomed.id);

            const page = yield* vault.listNotes(
              primary,
              100,
              Option.none(),
              Option.none()
            );

            const found = yield* vault.search(
              primary,
              "tomatoes",
              10,
              Option.none()
            );

            expect(Option.getOrUndefined(removed)).toBe(doomed.audioKey);
            expect(Option.isNone(again)).toBe(true);
            expect(
              Option.isNone(yield* vault.getNote(primary, doomed.id))
            ).toBe(true);
            expect(page.notes.map((note) => note.id)).toEqual([kept.id]);
            expect(found.map((note) => note.id)).toEqual([kept.id]);
            expect(page.notes[0]?.tags).toEqual(["garden"]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("share links", () => {
    test.effect(
      "shares a private note with the workspace and by one link, which a newer link or a visibility change switches off",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* shareLinks() {
            const vault = yield* Vault;
            const [ada] = owners;

            if (ada === undefined) {
              throw new Error("Expected a test owner.");
            }

            const secret = yield* makeCapture(1000, ada, "private");
            const other = yield* makeCapture(2000, ada, "private");
            yield* vault.recordCapture(primary, secret);
            yield* vault.recordCapture(primary, other);
            yield* vault.recordCapture(neighbour, yield* makeCapture(3000));

            const shared = Option.getOrUndefined(
              yield* vault.shareByLink(primary, secret.id, {
                at: 4000,
                createdBy: ada,
                tokenSha256: "first",
              })
            );

            const behind = (workspace: typeof primary, tokenSha256: string) =>
              vault
                .findSharedNote(workspace, tokenSha256)
                .pipe(Effect.map((found) => Option.getOrUndefined(found)?.id));

            expect(shared?.visibility).toBe("workspace");
            expect(shared?.sharedByLink).toBe(true);
            expect(yield* behind(primary, "first")).toBe(secret.id);
            expect(yield* behind(primary, "second")).toBeUndefined();
            expect(yield* behind(neighbour, "first")).toBeUndefined();
            expect(
              Option.getOrUndefined(yield* vault.getNote(primary, other.id))
                ?.sharedByLink
            ).toBe(false);

            yield* vault.shareByLink(primary, secret.id, {
              at: 5000,
              createdBy: ada,
              tokenSha256: "second",
            });

            expect(yield* behind(primary, "first")).toBeUndefined();
            expect(yield* behind(primary, "second")).toBe(secret.id);

            const narrowed = Option.getOrUndefined(
              yield* vault.setVisibility(
                primary,
                secret.id,
                "workspace",
                Option.none()
              )
            );

            expect(narrowed?.visibility).toBe("workspace");
            expect(narrowed?.sharedByLink).toBe(false);
            expect(yield* behind(primary, "second")).toBeUndefined();
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "leaves no link behind for a deleted note or one that never existed",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* danglingLinks() {
            const vault = yield* Vault;
            const doomed = yield* makeCapture(1000);
            const never = yield* makeCapture(2000);
            yield* vault.recordCapture(primary, doomed);

            yield* vault.shareByLink(primary, doomed.id, {
              at: 3000,
              createdBy: null,
              tokenSha256: "doomed",
            });
            yield* vault.deleteNote(primary, doomed.id);

            const missing = yield* vault.shareByLink(primary, never.id, {
              at: 4000,
              createdBy: null,
              tokenSha256: "never",
            });

            expect(Option.isNone(missing)).toBe(true);
            expect(
              Option.isNone(yield* vault.findSharedNote(primary, "doomed"))
            ).toBe(true);
            expect(
              Option.isNone(yield* vault.findSharedNote(primary, "never"))
            ).toBe(true);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("transcript edits", () => {
    test.effect(
      "shows and searches the edit, and keeps it through a new transcription until discarded",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* edits() {
            const vault = yield* Vault;
            const capture = yield* makeCapture(1000);
            yield* vault.recordCapture(primary, capture);

            const machine = (text: string, at: number) =>
              vault.saveTranscript(
                primary,
                capture.id,
                { language: "pl", model: "test", text },
                at
              );

            const found = (query: string) =>
              vault
                .search(primary, query, 10, Option.none())
                .pipe(Effect.map((notes) => notes.map((note) => note.id)));

            yield* machine("nie pamiętał bezry", 2000);

            const edited = yield* vault.editTranscript(primary, capture.id, {
              at: 3000,
              editedBy: null,
              text: "nie pamiętał Ezry",
            });

            expect(edited.pipe(Option.map((note) => note.transcript))).toEqual(
              Option.some("nie pamiętał Ezry")
            );
            expect(yield* found("Ezry")).toEqual([capture.id]);
            expect(yield* found("bezry")).toEqual([]);

            yield* machine("nie pamiętał Ezry wcale", 4000);

            const note = yield* vault.getNote(primary, capture.id);

            expect(
              note.pipe(
                Option.map(({ newTranscript, transcript }) => ({
                  newTranscript,
                  transcript,
                }))
              )
            ).toEqual(
              Option.some({
                newTranscript: "nie pamiętał Ezry wcale",
                transcript: "nie pamiętał Ezry",
              })
            );
            expect(yield* found("wcale")).toEqual([]);

            yield* vault.saveCorrection(
              primary,
              capture.id,
              { model: "fixer", text: "nie pamiętał Ezry wcale!" },
              5000
            );

            const discarded = yield* vault.discardTranscriptEdit(
              primary,
              capture.id
            );

            expect(
              discarded.pipe(
                Option.map(({ newTranscript, transcript }) => ({
                  newTranscript,
                  transcript,
                }))
              )
            ).toEqual(
              Option.some({
                newTranscript: null,
                transcript: "nie pamiętał Ezry wcale!",
              })
            );
            expect(yield* found("wcale")).toEqual([capture.id]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect("finds no note to edit after it is deleted", () =>
      inTempVault((directory) =>
        Effect.gen(function* missing() {
          const vault = yield* Vault;
          const capture = yield* makeCapture(1000);
          yield* vault.recordCapture(primary, capture);
          yield* vault.editTranscript(primary, capture.id, {
            at: 3000,
            editedBy: null,
            text: "Ezry",
          });
          yield* vault.deleteNote(primary, capture.id);

          const edited = yield* vault.editTranscript(primary, capture.id, {
            at: 4000,
            editedBy: null,
            text: "Ezry",
          });

          expect(Option.isNone(edited)).toBe(true);
          expect(
            yield* vault.search(primary, "Ezry", 10, Option.none())
          ).toEqual([]);
        }).pipe(Effect.provide(vaultAt(directory)))
      )
    );
  });

  describe("provenance", () => {
    test.effect(
      "names the models and language behind a note's text, and nothing for a note that has none",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* provenance() {
            const vault = yield* Vault;
            const capture = yield* makeCapture(1000);
            const stranger = yield* makeCapture(1000);
            yield* vault.recordCapture(primary, capture);

            const bare = yield* vault.findProvenance(primary, capture.id);

            yield* vault.saveTranscript(
              primary,
              capture.id,
              { language: "pl", model: "stt-1", text: "nie pamiętał bezry" },
              2000
            );
            yield* vault.saveCorrection(
              primary,
              capture.id,
              { model: "fixer-2", text: "nie pamiętał Ezry" },
              2500
            );
            yield* vault.saveClassification(
              primary,
              capture.id,
              {
                model: "text:writer-3;tagger-4",
                summary: "O Ezrze.",
                tags: ["family"],
                title: "Ezra",
              },
              3000
            );
            yield* vault.editTranscript(primary, capture.id, {
              at: 4000,
              editedBy: null,
              text: "Nie pamiętał Ezry.",
            });

            expect(bare).toEqual(
              Option.some({
                classificationModel: null,
                correctionModel: null,
                editedAt: null,
                language: null,
                transcriptModel: null,
              })
            );
            expect(yield* vault.findProvenance(primary, capture.id)).toEqual(
              Option.some({
                classificationModel: "text:writer-3;tagger-4",
                correctionModel: "fixer-2",
                editedAt: 4000,
                language: "pl",
                transcriptModel: "stt-1",
              })
            );
            expect(
              Option.isNone(yield* vault.findProvenance(primary, stranger.id))
            ).toBe(true);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("workspace settings", () => {
    test.effect("start with correction on and keep what is saved", () =>
      inTempVault((directory) =>
        Effect.gen(function* settings() {
          yield* Effect.gen(function* save() {
            const vault = yield* Vault;

            expect(yield* vault.getSettings(primary)).toEqual({
              correctTranscripts: true,
            });
            expect(
              yield* vault.setSettings(primary, { correctTranscripts: false })
            ).toEqual({ correctTranscripts: false });
          }).pipe(Effect.provide(vaultAt(directory)));

          yield* Effect.gen(function* reopen() {
            const vault = yield* Vault;

            expect(yield* vault.getSettings(primary)).toEqual({
              correctTranscripts: false,
            });
            expect(yield* vault.getSettings(neighbour)).toEqual({
              correctTranscripts: true,
            });
          }).pipe(Effect.provide(vaultAt(directory)));
        })
      )
    );
  });

  describe("dictionary", () => {
    test.effect(
      "starts empty, keeps terms in order, and replaces them whole",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* savesTerms() {
            const vault = yield* Vault;

            expect(yield* vault.getDictionary(primary)).toEqual([]);

            const saved = yield* vault.setDictionary(primary, [
              "Ignaś",
              "Pilarczyk",
              "Gabi",
            ]);

            expect(saved).toEqual(["Ignaś", "Pilarczyk", "Gabi"]);
            expect(yield* vault.getDictionary(primary)).toEqual(saved);

            yield* vault.setDictionary(primary, ["Gabi", "żłobek"]);

            expect(yield* vault.getDictionary(primary)).toEqual([
              "Gabi",
              "żłobek",
            ]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "an empty list clears the terms, and terms stay within their workspace and survive reopening",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* clearsAndIsolates() {
            yield* Effect.gen(function* saveBoth() {
              const vault = yield* Vault;
              yield* vault.setDictionary(primary, ["Ignaś"]);
              yield* vault.setDictionary(neighbour, ["Kraków"]);
            }).pipe(Effect.provide(vaultAt(directory)));

            yield* Effect.gen(function* reopen() {
              const vault = yield* Vault;

              expect(yield* vault.getDictionary(primary)).toEqual(["Ignaś"]);

              yield* vault.setDictionary(primary, []);

              expect(yield* vault.getDictionary(primary)).toEqual([]);
              expect(yield* vault.getDictionary(neighbour)).toEqual(["Kraków"]);
            }).pipe(Effect.provide(vaultAt(directory)));
          })
        )
    );
    test.effect(
      "rejects invalid replacements before changing saved terms",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* rejectsInvalidTerms() {
            const vault = yield* Vault;
            const saved = yield* vault.setDictionary(primary, ["Ignaś"]);

            const invalid = [
              ["Gabi", "Gabi"],
              ["Gabi", " Gabi "],
              ["   "],
              ["x".repeat(101)],
              Array.from({ length: 101 }, (_, index) => `term ${index}`),
            ];

            for (const terms of invalid) {
              const failure = yield* Effect.flip(
                vault.setDictionary(primary, terms)
              );

              expect(failure._tag).toBe("VaultUnavailable");
              expect(yield* vault.getDictionary(primary)).toEqual(saved);
            }
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("tags", () => {
    test.effect(
      "starts empty and keeps tags in the order they were saved",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* savesInOrder() {
            const vault = yield* Vault;

            expect(yield* vault.getTaxonomy(primary)).toEqual([]);

            const saved = yield* vault.setTaxonomy(primary, [
              tag("Family"),
              tag("Home Garden"),
              tag("Walks"),
            ]);

            expect(summary(saved)).toEqual([
              "family:1",
              "home-garden:2",
              "walks:3",
            ]);
            expect(yield* vault.getTaxonomy(primary)).toEqual(saved);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "keeps a tag's colour through reordering, renaming its description, and removing others",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* keepsColours() {
            const vault = yield* Vault;

            yield* vault.setTaxonomy(primary, [
              tag("Family"),
              tag("Walks"),
              tag("Home"),
            ]);

            const second = yield* vault.setTaxonomy(primary, [
              tag("Home"),
              tag("Family", "Parents and grandparents"),
              tag("Kids"),
            ]);

            expect(summary(second)).toEqual(["home:3", "family:1", "kids:2"]);
            expect(second[1]?.description).toBe("Parents and grandparents");
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "an empty list clears the tags, and tags stay within their workspace",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* clearsAndIsolates() {
            const vault = yield* Vault;
            yield* vault.setTaxonomy(primary, [tag("Family")]);
            yield* vault.setTaxonomy(neighbour, [tag("Work")]);

            expect(summary(yield* vault.getTaxonomy(neighbour))).toEqual([
              "work:1",
            ]);

            yield* vault.setTaxonomy(primary, []);

            expect(yield* vault.getTaxonomy(primary)).toEqual([]);
            expect(summary(yield* vault.getTaxonomy(neighbour))).toEqual([
              "work:1",
            ]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "keeps tags after the workspace file is closed and reopened",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* survivesReopen() {
            yield* Vault.use((vault) =>
              vault.setTaxonomy(primary, [tag("Family"), tag("Walks")])
            ).pipe(Effect.provide(vaultAt(directory)));

            const again = yield* Vault.use((vault) =>
              vault.getTaxonomy(primary)
            ).pipe(Effect.provide(vaultAt(directory)));

            expect(summary(again)).toEqual(["family:1", "walks:2"]);
          })
        )
    );

    test.effect("rejects invalid replacements before changing saved tags", () =>
      inTempVault((directory) =>
        Effect.gen(function* rejectsInvalidTags() {
          const vault = yield* Vault;
          const saved = yield* vault.setTaxonomy(primary, [tag("Family")]);

          const invalid = [
            [tag("Family"), tag("family!")],
            [tag("!!!")],
            [tag("Family", "")],
            Array.from({ length: 25 }, (_, index) => tag(`Tag ${index}`)),
          ];

          for (const definitions of invalid) {
            const failure = yield* Effect.flip(
              vault.setTaxonomy(primary, definitions)
            );

            expect(failure._tag).toBe("VaultUnavailable");
            expect(yield* vault.getTaxonomy(primary)).toEqual(saved);
          }
        }).pipe(Effect.provide(vaultAt(directory)))
      )
    );

    const Names = Schema.Literals([
      "Family",
      "Walks",
      "Home",
      "Kids",
      "Work",
      "Ideas",
    ]);

    test.effect.prop(
      "after any run of saves, the store holds exactly the last list, in order, with distinct colours while they last",
      {
        saves: Arbitrary.schema(
          Schema.Array(Schema.Array(Names).check(Schema.isMaxLength(6))).check(
            Schema.isMinLength(1),
            Schema.isMaxLength(5)
          )
        ),
      },
      ({ saves }) =>
        inTempVault((directory) =>
          Effect.gen(function* runsOfSaves() {
            const vault = yield* Vault;
            const lists = saves.map((names) => [...new Set(names)]);

            for (const names of lists) {
              yield* vault.setTaxonomy(
                primary,
                names.map((name) => tag(name))
              );
            }

            const last = lists.at(-1) ?? [];
            const stored = yield* vault.getTaxonomy(primary);

            expect(stored.map((entry) => entry.name)).toEqual(last);
            expect(new Set(stored.map((entry) => entry.tag)).size).toBe(
              last.length
            );
            expect(new Set(stored.map((entry) => entry.tone)).size).toBe(
              last.length
            );
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("suggested tags", () => {
    const [ada, grace] = owners;
    const adaReads = Option.fromUndefinedOr(ada);
    const graceReads = Option.fromUndefinedOr(grace);

    test.effect(
      "files only notes the reader can still read, and makes them searchable",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* filesReadable() {
            const vault = yield* Vault;
            const mine = yield* makeCapture(1000, ada, "private");
            const shared = yield* makeCapture(2000, grace, "workspace");
            const hidden = yield* makeCapture(3000, grace, "workspace");
            const captures = [mine, shared, hidden];

            for (const capture of captures) {
              yield* vault.recordCapture(primary, capture);
            }

            yield* vault.saveClassification(
              primary,
              mine.id,
              {
                model: "jev",
                summary: "",
                tags: ["family"],
                title: "Kept title",
              },
              4000
            );
            yield* vault.setTaxonomy(primary, [tag("Family")]);
            yield* vault.finishTagScan(
              primary,
              adaReads,
              suggest(
                "Podróże",
                captures.map(({ id }) => id)
              )
            );
            yield* vault.setVisibility(
              primary,
              hidden.id,
              "private",
              Option.none()
            );

            const listed = yield* vault.getTagSuggestions(primary, adaReads);

            expect(listed.suggestions[0]?.noteIds).toEqual([
              mine.id,
              shared.id,
            ]);
            expect(
              (yield* vault.getTagSuggestions(primary, graceReads)).suggestions
            ).toEqual([]);
            expect(
              yield* vault.acceptTagSuggestion(primary, graceReads, "podróże")
            ).toEqual(Option.none());

            const accepted = Option.getOrThrow(
              yield* vault.acceptTagSuggestion(primary, adaReads, "podróże")
            );

            expect(accepted.filed).toBe(2);
            expect(summary(yield* vault.getTaxonomy(primary))).toEqual([
              "family:1",
              "podróże:2",
            ]);

            const tagsOf = (id: Note["id"]) =>
              vault
                .getNote(primary, id)
                .pipe(Effect.map((note) => Option.getOrThrow(note).tags));

            expect(yield* tagsOf(mine.id)).toEqual(["family", "podróże"]);
            expect(yield* tagsOf(shared.id)).toEqual(["podróże"]);
            expect(yield* tagsOf(hidden.id)).toEqual([]);

            const found = yield* vault.search(
              primary,
              "podróże",
              10,
              Option.none()
            );

            expect(found.map(({ id }) => id).toSorted()).toEqual(
              [mine.id, shared.id].toSorted()
            );
            expect(found.find(({ id }) => id === mine.id)?.title).toBe(
              "Kept title"
            );
            expect(
              Option.getOrThrow(yield* vault.findProvenance(primary, mine.id))
                .classificationModel
            ).toBe("jev;suggested:fake-suggester");
            expect(
              (yield* vault.getTagSuggestions(primary, adaReads)).suggestions
            ).toEqual([]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "remembers a dismissal per reader, even when a scan finishes later",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* remembersDismissal() {
            const vault = yield* Vault;
            const capture = yield* makeCapture(1000);
            const scan = suggest("Garden", [capture.id]);
            yield* vault.recordCapture(primary, capture);
            yield* vault.finishTagScan(primary, adaReads, scan);
            yield* vault.finishTagScan(primary, graceReads, scan);

            expect(
              yield* vault.dismissTagSuggestion(primary, adaReads, "garden")
            ).toBe(true);
            expect(
              yield* vault.dismissTagSuggestion(primary, adaReads, "garden")
            ).toBe(false);

            yield* vault.finishTagScan(primary, adaReads, scan);

            expect(yield* vault.getTagSuggestions(primary, adaReads)).toEqual({
              dismissed: ["Garden"],
              scan: { at: 5000, failure: null, noteCount: 9 },
              suggestions: [],
            });
            expect(
              (yield* vault.getTagSuggestions(primary, graceReads)).suggestions
            ).toHaveLength(1);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );

    test.effect(
      "keeps waiting suggestions when a scan fails, and drops deleted notes",
      () =>
        inTempVault((directory) =>
          Effect.gen(function* survivesFailure() {
            const vault = yield* Vault;
            const kept = yield* makeCapture(1000);
            const deleted = yield* makeCapture(2000);
            yield* vault.recordCapture(primary, kept);
            yield* vault.recordCapture(primary, deleted);
            yield* vault.finishTagScan(
              primary,
              adaReads,
              suggest("Garden", [deleted.id, kept.id])
            );
            yield* vault.failTagScan(primary, adaReads, {
              at: 6000,
              failure: "HTTP 500",
              noteCount: 2,
            });
            yield* vault.deleteNote(primary, deleted.id);

            const listed = yield* vault.getTagSuggestions(primary, adaReads);

            expect(listed.scan?.failure).toBe("HTTP 500");
            expect(listed.suggestions.map(({ noteIds }) => noteIds)).toEqual([
              [kept.id],
            ]);
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });

  describe("paging", () => {
    test.effect.prop(
      "reads every note exactly once, newest first, for any page size, and hides other people's private notes",
      { scenario: Arbitrary.schema(PagingScenario) },
      ({ scenario: { limit, receivedTimes } }) =>
        inTempVault((directory) =>
          Effect.gen(function* paging() {
            const vault = yield* Vault;

            const captures = yield* Effect.all(
              receivedTimes.map((planned) =>
                makeCapture(
                  planned.time,
                  owners[planned.owner] ?? null,
                  planned.private ? "private" : "workspace"
                )
              )
            );

            yield* Effect.all(
              captures.map((capture) => vault.recordCapture(primary, capture))
            );

            const pages = yield* readAllPages(limit, receivedTimes.length + 1);

            const ada = yield* readAllPages(
              limit,
              receivedTimes.length + 1,
              Option.some(owners[0] ?? null)
            );

            expect(pages.map((note) => note.id)).toEqual(
              captures.toSorted(newestFirst).map((capture) => capture.id)
            );
            expect(new Set(pages.map((note) => note.id)).size).toBe(
              captures.length
            );
            expect(ada.map((note) => note.id)).toEqual(
              captures
                .filter(
                  (capture) =>
                    capture.visibility === "workspace" ||
                    capture.ownerId === owners[0]
                )
                .toSorted(newestFirst)
                .map((capture) => capture.id)
            );
          }).pipe(Effect.provide(vaultAt(directory)))
        )
    );
  });
});
