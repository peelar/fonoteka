import { captureNoteContract } from "@fonoteka/core/contracts";
import { Effect, Schema } from "effect";
import { Command } from "effect/ui";

import {
  NoteIdSchema,
  NoteSchema,
  NotesTag,
} from "../../client/domain/note.js";
import { CaptureNote } from "../../client/fonoteka-browser/commands/capture-note.js";
import { describeFailure, t } from "../../client/i18n/messages.js";
import { Takes } from "./takes.js";

export const IdempotencyKeySchema =
  captureNoteContract.input.fields.idempotencyKey;

export const VisibilitySchema = NoteSchema.fields.visibility;

export class KeepTake extends Command.Service<KeepTake>()("record/KeepTake", {
  args: {
    key: IdempotencyKeySchema,
    recordedAt: Schema.Finite,
    take: Schema.Int,
    visibility: VisibilitySchema,
  },
  error: Schema.String,
  invalidates: () => [NotesTag],
  success: NoteIdSchema,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* keepTakeLayer() {
      const takes = yield* Takes;
      const capture = yield* CaptureNote;

      return ({ key, recordedAt, take, visibility }) =>
        Effect.gen(function* keepTake() {
          const audio = yield* takes.audio(take);

          if (audio === undefined) {
            return yield* Effect.fail(t.record.noAudio);
          }

          // @effect-diagnostics-next-line asyncFunction:off -- Reading a Blob is a native browser promise.
          const bytes = yield* Effect.promise(async () => await audio.bytes());

          const { note } = yield* capture({
            payload: bytes,
            query: {
              contentType: "audio/wav",
              idempotencyKey: key,
              recordedAt,
              visibility,
            },
          }).pipe(Effect.mapError(describeFailure));

          return note.id;
        });
    })
  );
}
