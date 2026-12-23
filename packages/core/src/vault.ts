import { Context, Data } from "effect";
import type { Effect, Option } from "effect";

import type { Classification } from "./classifier.js";
import type { Correction } from "./corrector.js";
import type { Device, DeviceId, DeviceRecord } from "./device.js";
import type { Dictionary } from "./dictionary.js";
import type { NoteProvenance } from "./note-provenance.js";
import type {
  IdempotencyKey,
  NewCapture,
  NewShareLink,
  Note,
  SearchHit,
  NoteCursor,
  NoteId,
  NotePage,
  NoteState,
  Visibility,
} from "./note.js";
import type { PersonId } from "./person.js";
import type {
  FailedTagScan,
  FinishedTagScan,
  StoredTagSuggestions,
} from "./tag-suggestion.js";
import type { TagDefinition, TaxonomyEntry } from "./taxonomy.js";
import type { Transcription } from "./transcriber.js";
import type { VaultUnavailable } from "./vault-unavailable.js";
import type { WorkspaceSettings } from "./workspace-settings.js";
import type { WorkspaceId } from "./workspace.js";

export interface TranscriptEdit {
  readonly at: number;
  readonly editedBy: PersonId | null;
  readonly text: string;
}

export interface NoteStateChange {
  readonly at: number;
  readonly attempt: number;
  readonly failure: string | null;
  readonly state: NoteState;
}

export type RecordedCapture = Data.TaggedEnum<{
  Duplicate: { readonly note: Note };
  Recorded: { readonly note: Note };
}>;

export const recordedCapture = Data.taggedEnum<RecordedCapture>();

export class Vault extends Context.Service<
  Vault,
  {
    readonly recordCapture: (
      workspace: WorkspaceId,
      capture: NewCapture
    ) => Effect.Effect<RecordedCapture, VaultUnavailable>;
    readonly findByIdempotencyKey: (
      workspace: WorkspaceId,
      key: IdempotencyKey
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly getNote: (
      workspace: WorkspaceId,
      id: NoteId
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly registerDevice: (
      workspace: WorkspaceId,
      device: Omit<DeviceRecord, "revokedAt">
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly findDevice: (
      workspace: WorkspaceId,
      id: DeviceId
    ) => Effect.Effect<Option.Option<DeviceRecord>, VaultUnavailable>;
    readonly revokeDevice: (
      workspace: WorkspaceId,
      id: DeviceId,
      at: number
    ) => Effect.Effect<boolean, VaultUnavailable>;
    readonly listDevices: (
      workspace: WorkspaceId,
      owner: Option.Option<PersonId | null>
    ) => Effect.Effect<readonly Device[], VaultUnavailable>;
    readonly deleteNote: (
      workspace: WorkspaceId,
      id: NoteId
    ) => Effect.Effect<Option.Option<string>, VaultUnavailable>;
    readonly getTaxonomy: (
      workspace: WorkspaceId
    ) => Effect.Effect<readonly TaxonomyEntry[], VaultUnavailable>;
    readonly setTaxonomy: (
      workspace: WorkspaceId,
      tags: readonly TagDefinition[]
    ) => Effect.Effect<readonly TaxonomyEntry[], VaultUnavailable>;
    readonly getTagSuggestions: (
      workspace: WorkspaceId,
      reader: Option.Option<PersonId | null>
    ) => Effect.Effect<StoredTagSuggestions, VaultUnavailable>;
    readonly finishTagScan: (
      workspace: WorkspaceId,
      reader: Option.Option<PersonId | null>,
      scan: FinishedTagScan
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly failTagScan: (
      workspace: WorkspaceId,
      reader: Option.Option<PersonId | null>,
      scan: FailedTagScan
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly acceptTagSuggestion: (
      workspace: WorkspaceId,
      reader: Option.Option<PersonId | null>,
      tag: string
    ) => Effect.Effect<
      Option.Option<{ readonly filed: number; readonly tag: TaxonomyEntry }>,
      VaultUnavailable
    >;
    readonly dismissTagSuggestion: (
      workspace: WorkspaceId,
      reader: Option.Option<PersonId | null>,
      tag: string
    ) => Effect.Effect<boolean, VaultUnavailable>;
    readonly getDictionary: (
      workspace: WorkspaceId
    ) => Effect.Effect<Dictionary, VaultUnavailable>;
    readonly setDictionary: (
      workspace: WorkspaceId,
      terms: Dictionary
    ) => Effect.Effect<Dictionary, VaultUnavailable>;
    readonly editTranscript: (
      workspace: WorkspaceId,
      id: NoteId,
      edit: TranscriptEdit
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly discardTranscriptEdit: (
      workspace: WorkspaceId,
      id: NoteId
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly saveCorrection: (
      workspace: WorkspaceId,
      id: NoteId,
      correction: Correction,
      at: number
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly getSettings: (
      workspace: WorkspaceId
    ) => Effect.Effect<WorkspaceSettings, VaultUnavailable>;
    readonly setSettings: (
      workspace: WorkspaceId,
      settings: WorkspaceSettings
    ) => Effect.Effect<WorkspaceSettings, VaultUnavailable>;
    readonly setVisibility: (
      workspace: WorkspaceId,
      id: NoteId,
      visibility: Visibility,
      owner: Option.Option<PersonId>
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly shareByLink: (
      workspace: WorkspaceId,
      id: NoteId,
      link: NewShareLink
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly findSharedNote: (
      workspace: WorkspaceId,
      tokenSha256: string
    ) => Effect.Effect<Option.Option<Note>, VaultUnavailable>;
    readonly findAudioKey: (
      workspace: WorkspaceId,
      id: NoteId
    ) => Effect.Effect<Option.Option<string>, VaultUnavailable>;
    readonly findProvenance: (
      workspace: WorkspaceId,
      id: NoteId
    ) => Effect.Effect<Option.Option<NoteProvenance>, VaultUnavailable>;
    readonly recordState: (
      workspace: WorkspaceId,
      id: NoteId,
      change: NoteStateChange
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly saveTranscript: (
      workspace: WorkspaceId,
      id: NoteId,
      transcription: Transcription,
      at: number
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly saveClassification: (
      workspace: WorkspaceId,
      id: NoteId,
      classification: Classification,
      at: number
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly findUnfinished: (
      workspace: WorkspaceId,
      limit: number
    ) => Effect.Effect<readonly NoteId[], VaultUnavailable>;
    readonly search: (
      workspace: WorkspaceId,
      query: string,
      limit: number,
      reader: Option.Option<PersonId | null>
    ) => Effect.Effect<readonly SearchHit[], VaultUnavailable>;
    readonly listNotes: (
      workspace: WorkspaceId,
      limit: number,
      after: Option.Option<NoteCursor>,
      reader: Option.Option<PersonId | null>
    ) => Effect.Effect<NotePage, VaultUnavailable>;
  }
>()("@fonoteka/core/Vault") {}
