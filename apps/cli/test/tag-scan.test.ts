import { expect, it } from "@effect/vitest";
import { Approval } from "@fonoteka/capability";
import {
  acceptInvitation,
  CurrentWorkspace,
  IdempotencyKeySchema,
  invitePerson,
  NoteIdSchema,
  operator,
  runDueTagScans,
  TagSuggester,
  TagSuggestionFailed,
  Vault,
  WorkspaceIdSchema,
} from "@fonoteka/core";
import type { PersonId, Role, TagSuggestionRequest } from "@fonoteka/core";
import { localVaultLayer } from "@fonoteka/vault";
import { Clock, Effect, FileSystem, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";

import { nodePlatform } from "../src/node-platform.js";
import { testAuth } from "./fixtures.js";

const workspace = Schema.decodeSync(WorkspaceIdSchema)("scans");

const vault = Layer.unwrap(
  Effect.gen(function* provisionVault() {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = yield* fileSystem.makeTempDirectoryScoped();

    return localVaultLayer({ auth: testAuth, directory });
  })
).pipe(
  Layer.provideMerge(Layer.succeed(CurrentWorkspace, operator(workspace))),
  Layer.provideMerge(nodePlatform)
);

const suggesterInto = (
  asked: TagSuggestionRequest[],
  answers: { failing: boolean }
) =>
  Layer.succeed(TagSuggester, {
    model: "fake-suggester",
    suggest: (request) =>
      Effect.suspend(() => {
        asked.push(request);

        return answers.failing
          ? Effect.fail(new TagSuggestionFailed({ reason: "provider is down" }))
          : Effect.succeed({
              model: "fake-suggester",
              tags: [
                {
                  description: "The dog",
                  name: "Karmel",
                  noteIds: request.notes.slice(0, 3).map(({ id }) => id),
                },
              ],
            });
      }),
  });

const join = Effect.fn("join")(function* join(role: Role, name: string) {
  const { token } = yield* invitePerson
    .handler({ role })
    .pipe(Effect.provide(Approval.allowAll));

  return yield* acceptInvitation.handler({
    email: `${name}@example.com`,
    name,
    password: "correct horse battery",
    token,
  });
});

const record = Effect.fn("record")(function* record(
  ownerId: PersonId,
  text: string,
  visibility: "private" | "workspace"
) {
  const random = yield* SecureRandom.SecureRandom;
  const store = yield* Vault;
  const at = yield* Clock.currentTimeMillis;

  const id = yield* random
    .uuidV7()
    .pipe(Effect.flatMap(Schema.decodeEffect(NoteIdSchema)));

  yield* store.recordCapture(workspace, {
    audioKey: `audio/${id}.wav`,
    byteLength: 4,
    contentType: "audio/wav",
    deviceId: null,
    durationMs: null,
    id,
    idempotencyKey: yield* random
      .uuidV4()
      .pipe(Effect.flatMap(Schema.decodeEffect(IdempotencyKeySchema))),
    ownerId,
    receivedAt: at,
    recordedAt: at,
    sha256: "0".repeat(64),
    visibility,
  });
  yield* store.saveTranscript(
    workspace,
    id,
    { language: "en", model: "fake-stt", text },
    at
  );
});

const texts = (request: TagSuggestionRequest | undefined) =>
  (request?.notes ?? []).map(({ text }) => text);

it.effect(
  "scans each admin's readable notes once a week, never another admin's private ones",
  () => {
    const asked: TagSuggestionRequest[] = [];

    return Effect.gen(function* weekly() {
      const ada = yield* join("admin", "ada");
      const grace = yield* join("admin", "grace");
      const sam = yield* join("member", "sam");

      for (let index = 0; index < 6; index += 1) {
        yield* record(ada.id, `ada shared ${index}`, "workspace");
      }

      yield* record(ada.id, "ada secret", "private");
      yield* record(sam.id, "sam secret", "private");
      yield* TestClock.adjust("1 minute");
      yield* runDueTagScans(workspace);

      expect(asked).toHaveLength(2);
      expect(texts(asked[0])).toContain("ada secret");
      expect(texts(asked[1])).not.toContain("ada secret");
      expect(asked.flatMap(texts)).not.toContain("sam secret");

      yield* TestClock.adjust("1 hour");
      yield* record(ada.id, "a week later", "workspace");
      yield* runDueTagScans(workspace);

      expect(asked).toHaveLength(2);

      yield* TestClock.adjust("7 days");
      yield* runDueTagScans(workspace);

      expect(asked).toHaveLength(4);

      yield* TestClock.adjust("30 days");
      yield* runDueTagScans(workspace);

      expect(asked).toHaveLength(4);

      const store = yield* Vault;

      const waiting = yield* store.getTagSuggestions(
        workspace,
        Option.some(grace.id)
      );

      expect(waiting.suggestions.map(({ tag }) => tag)).toEqual(["karmel"]);
      expect(yield* store.getTaxonomy(workspace)).toEqual([]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(vault, suggesterInto(asked, { failing: false }))
      )
    );
  }
);

it.effect("waits a day after a failed scan, then tries again", () => {
  const asked: TagSuggestionRequest[] = [];
  const answers = { failing: true };

  return Effect.gen(function* retries() {
    const store = yield* Vault;
    const ada = yield* join("admin", "ada");
    const reader = Option.some(ada.id);

    for (let index = 0; index < 6; index += 1) {
      yield* record(ada.id, `note ${index}`, "private");
    }

    yield* runDueTagScans(workspace);
    yield* TestClock.adjust("23 hours");
    yield* runDueTagScans(workspace);

    expect(asked).toHaveLength(1);
    expect((yield* store.getTagSuggestions(workspace, reader)).scan).toEqual(
      expect.objectContaining({ failure: "provider is down", noteCount: 6 })
    );

    answers.failing = false;
    yield* TestClock.adjust("1 hour");
    yield* runDueTagScans(workspace);

    const recovered = yield* store.getTagSuggestions(workspace, reader);

    expect(asked).toHaveLength(2);
    expect(recovered.scan?.failure).toBeNull();
    expect(recovered.suggestions).toHaveLength(1);
  }).pipe(Effect.provide(Layer.mergeAll(vault, suggesterInto(asked, answers))));
});
