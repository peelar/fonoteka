import type { searchNotesContract } from "@fonoteka/core/contracts";
import { getNoteContract, listNotesContract } from "@fonoteka/core/contracts";
import { Query } from "effect/ui";

export const NotesTag = Query.Tag("notes");

export const NoteIdSchema = getNoteContract.input.fields.noteId;

export type NoteId = typeof NoteIdSchema.Type;

export const NoteSchema = getNoteContract.output;

export type Note = typeof NoteSchema.Type;

export const isProcessing = (note: Note) =>
  note.state !== "ready" && note.state !== "failed";

export const NoteCursorSchema = listNotesContract.input.fields.after.schema;

export type NoteCursor = typeof NoteCursorSchema.Type;

export type SearchHit =
  (typeof searchNotesContract.output.Type)["notes"][number];

export type Excerpt = NonNullable<SearchHit["excerpt"]>;
