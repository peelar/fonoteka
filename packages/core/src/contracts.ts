import { defineContract } from "@fonoteka/capability/contract";
import { defineHttpApi } from "@fonoteka/capability/http-api-definition";
import { Schema } from "effect";

import { ArchiveUnavailable } from "./archive-unavailable.js";
import { AudioTooLarge } from "./audio-too-large.js";
import { CannotRemoveYourself } from "./cannot-remove-yourself.js";
import { DeviceIdSchema, DeviceNameSchema, DeviceSchema } from "./device.js";
import { DictionarySchema } from "./dictionary.js";
import { EmailTaken } from "./email-taken.js";
import { EmptyAudio } from "./empty-audio.js";
import { ExportFailed } from "./export-failed.js";
import { ForbiddenResponse } from "./forbidden.js";
import { InvitationEmailMismatch } from "./invitation-email-mismatch.js";
import { InvitationNotFound } from "./invitation-not-found.js";
import { NoteNotFound } from "./note-not-found.js";
import {
  AudioContentTypeSchema,
  EpochMillis,
  IdempotencyKeySchema,
  NoteIdSchema,
  NotePageSchema,
  NoteSchema,
  PageLimit,
  SearchHitSchema,
  SharedNoteSchema,
  ShareTokenSchema,
  TranscriptTextSchema,
  VisibilitySchema,
} from "./note.js";
import { PasswordResetNotFound } from "./password-reset-not-found.js";
import { PersonNotFound } from "./person-not-found.js";
import {
  EmailSchema,
  InvitationTokenSchema,
  PasswordSchema,
  PersonIdSchema,
  PersonNameSchema,
  PersonSchema,
  RoleSchema,
} from "./person.js";
import { ProcessingFailed } from "./processing-failed.js";
import { ShareLinkNotFound } from "./share-link-not-found.js";
import { TagSuggestionFailed } from "./tag-suggestion-failed.js";
import { TagSuggestionNotFound } from "./tag-suggestion-not-found.js";
import { TagSuggestionsSchema } from "./tag-suggestion.js";
import { TaxonomyFull } from "./taxonomy-full.js";
import { TagListSchema, TaxonomyEntrySchema } from "./taxonomy.js";
import { UnauthenticatedResponse } from "./unauthenticated.js";
import { VaultUnavailable } from "./vault-unavailable.js";
import {
  WorkspaceSettingsSchema,
  WorkspaceSettingsViewSchema,
} from "./workspace-settings.js";
import { CurrentWorkspace } from "./workspace.js";

export { Forbidden } from "./forbidden.js";

export {
  MAX_DICTIONARY_TERM_LENGTH,
  MAX_DICTIONARY_TERMS,
} from "./dictionary.js";

export const CaptureResult = Schema.Struct({
  duplicate: Schema.Boolean,
  note: NoteSchema,
});

export const captureNoteContract = defineContract("captureNote", {
  annotations: { idempotent: true },
  description:
    "Store one voice recording as a new note. Replaying the same idempotencyKey returns the existing note and writes nothing.",
  failure: Schema.Union([
    AudioTooLarge,
    EmptyAudio,
    ArchiveUnavailable,
    VaultUnavailable,
  ]),
  http: {
    body: { contentType: "audio/wav", field: "audio" },
    method: "POST",
    path: "/notes",
  },
  input: Schema.Struct({
    audio: Schema.Uint8Array,
    contentType: AudioContentTypeSchema,
    idempotencyKey: IdempotencyKeySchema.annotate({
      description: "UUID the device generates once per recording",
    }),
    recordedAt: EpochMillis.annotate({
      description: "Device clock at the start of the recording, epoch ms",
    }),
    visibility: Schema.optional(VisibilitySchema),
  }),
  output: CaptureResult,
});

export const getNoteContract = defineContract("getNote", {
  annotations: { idempotent: true, readOnly: true },
  description: "Read one note by id",
  failure: Schema.Union([NoteNotFound, VaultUnavailable]),
  http: { method: "GET", path: "/notes/:noteId" },
  input: Schema.Struct({ noteId: NoteIdSchema }),
  output: NoteSchema,
});

export const reprocessNoteContract = defineContract("reprocessNote", {
  description:
    "Rebuild a finished note's transcription and enabled derivations from its stored audio, using the current providers and dictionary. A person's correction stays shown; the new transcript waits beside it. Only the note's author, or an admin for a note without one, can ask. Waits for processing to finish.",
  failure: Schema.Union([NoteNotFound, VaultUnavailable, ProcessingFailed]),
  http: { method: "POST", path: "/notes/:noteId/reprocess" },
  input: Schema.Struct({ noteId: NoteIdSchema }),
  needsApproval: true,
  output: NoteSchema,
});

export const listNotesContract = defineContract("listNotes", {
  annotations: { idempotent: true, readOnly: true },
  description:
    "List notes newest first. Pass the returned next cursor to read the following page.",
  failure: VaultUnavailable,
  input: Schema.Struct({
    after: Schema.optional(
      Schema.Struct({ id: NoteIdSchema, receivedAt: EpochMillis })
    ),
    limit: PageLimit,
  }),
  output: NotePageSchema,
});

export const getNoteAudioContract = defineContract("getNoteAudio", {
  annotations: { idempotent: true, readOnly: true },
  description: "Read the original recording of a note",
  failure: Schema.Union([NoteNotFound, ArchiveUnavailable, VaultUnavailable]),
  http: {
    method: "GET",
    path: "/notes/:noteId/audio",
    response: { contentType: "audio/wav" },
  },
  input: Schema.Struct({ noteId: NoteIdSchema }),
  output: Schema.Uint8Array,
});

export const issueDeviceTokenContract = defineContract("issueDeviceToken", {
  description:
    "Register a device and mint its bearer token. The token is shown once and cannot be recovered.",
  failure: VaultUnavailable,
  http: { method: "POST", path: "/devices" },
  input: Schema.Struct({ name: DeviceNameSchema }),
  needsApproval: true,
  output: Schema.Struct({
    deviceId: DeviceIdSchema,
    token: Schema.String,
    workspace: Schema.String,
  }),
});

export const revokeDeviceContract = defineContract("revokeDevice", {
  annotations: { destructive: true, idempotent: true },
  description: "Revoke a device so its token stops working",
  failure: VaultUnavailable,
  http: { method: "DELETE", path: "/devices/:deviceId" },
  input: Schema.Struct({ deviceId: DeviceIdSchema }),
  needsApproval: true,
  output: Schema.Struct({ revoked: Schema.Boolean }),
});

export const listDevicesContract = defineContract("listDevices", {
  annotations: { idempotent: true, readOnly: true },
  description: "List registered devices, including revoked ones",
  failure: VaultUnavailable,
  http: { method: "GET", path: "/devices" },
  input: Schema.Struct({}),
  output: Schema.Struct({ devices: Schema.Array(DeviceSchema) }),
});

export const deleteNoteContract = defineContract("deleteNote", {
  annotations: { destructive: true, idempotent: true },
  description:
    "Delete a note: its capture record, every derivation, and its recording. Deleting a note that is already gone changes nothing.",
  failure: Schema.Union([ArchiveUnavailable, VaultUnavailable]),
  http: { method: "DELETE", path: "/notes/:noteId" },
  input: Schema.Struct({ noteId: NoteIdSchema }),
  needsApproval: true,
  output: Schema.Struct({ deleted: Schema.Boolean }),
});

export const listTaxonomyContract = defineContract("listTaxonomy", {
  annotations: { idempotent: true, readOnly: true },
  description:
    "List the tags notes are filed under, in order, with the colour each keeps. Empty until tags are set, and notes are not classified while it is empty.",
  failure: VaultUnavailable,
  http: { method: "GET", path: "/taxonomy" },
  input: Schema.Struct({}),
  output: Schema.Struct({ tags: Schema.Array(TaxonomyEntrySchema) }),
});

export const setTaxonomyContract = defineContract("setTaxonomy", {
  annotations: { idempotent: true },
  description:
    "Replace the tags notes are filed under with this ordered list. A tag whose name matches an existing one keeps its colour. Tags left out are no longer offered to the classifier; notes already filed under them keep them. An empty list turns classification off.",
  failure: VaultUnavailable,
  http: { method: "PUT", path: "/taxonomy" },
  input: Schema.Struct({ tags: TagListSchema }),
  output: Schema.Struct({ tags: Schema.Array(TaxonomyEntrySchema) }),
});

export const listTagSuggestionsContract = defineContract("listTagSuggestions", {
  annotations: { idempotent: true, readOnly: true },
  description:
    "List the tags suggested to you from the notes you can read, with the notes each would file and when they were last scanned. Suggestions are not applied until you accept them.",
  failure: VaultUnavailable,
  http: { method: "GET", path: "/tag-suggestions" },
  input: Schema.Struct({}),
  output: TagSuggestionsSchema,
});

export const suggestTagsContract = defineContract("suggestTags", {
  annotations: { openWorld: true },
  description:
    "Read your most recent notes now and suggest new tags for the subjects that keep coming back. Replaces the suggestions still waiting; dismissed ones do not return. Nothing is filed until you accept a suggestion.",
  failure: Schema.Union([TagSuggestionFailed, VaultUnavailable]),
  http: { method: "POST", path: "/tag-suggestions" },
  input: Schema.Struct({}),
  output: TagSuggestionsSchema,
});

export const acceptTagSuggestionContract = defineContract(
  "acceptTagSuggestion",
  {
    description:
      "Add a suggested tag to the workspace tags and file the existing notes it was suggested for. Later notes are classified under it like any other tag.",
    failure: Schema.Union([
      TagSuggestionNotFound,
      TaxonomyFull,
      VaultUnavailable,
    ]),
    http: { method: "POST", path: "/tag-suggestions/:tag/accept" },
    input: Schema.Struct({ tag: Schema.NonEmptyString }),
    output: Schema.Struct({
      filed: Schema.Int.annotate({
        description: "How many existing notes got the tag",
      }),
      tag: TaxonomyEntrySchema,
    }),
  }
);

export const dismissTagSuggestionContract = defineContract(
  "dismissTagSuggestion",
  {
    annotations: { idempotent: true },
    description: "Turn down a suggested tag. It is not suggested to you again.",
    failure: VaultUnavailable,
    http: { method: "DELETE", path: "/tag-suggestions/:tag" },
    input: Schema.Struct({ tag: Schema.NonEmptyString }),
    output: Schema.Struct({ dismissed: Schema.Boolean }),
  }
);

export const listDictionaryContract = defineContract("listDictionary", {
  annotations: { idempotent: true, readOnly: true },
  description:
    "List the dictionary: names, words, and phrases the transcriber is asked to spell as written. Empty until terms are set.",
  failure: VaultUnavailable,
  http: { method: "GET", path: "/dictionary" },
  input: Schema.Struct({}),
  output: Schema.Struct({ terms: DictionarySchema }),
});

export const setDictionaryContract = defineContract("setDictionary", {
  annotations: { idempotent: true },
  description:
    "Replace the dictionary with this list. Every later transcription, including a reprocessed note, asks the transcriber to favour these spellings. Notes already transcribed keep their text until reprocessed. An empty list sends no dictionary.",
  failure: VaultUnavailable,
  http: { method: "PUT", path: "/dictionary" },
  input: Schema.Struct({ terms: DictionarySchema }),
  output: Schema.Struct({ terms: DictionarySchema }),
});

export const searchNotesContract = defineContract("searchNotes", {
  annotations: { idempotent: true, readOnly: true },
  description:
    "Search transcripts, titles, summaries, and tags, forgiving typos and word endings. Notes that contain every word as typed come first, with the last word matching as a prefix; then notes where each word matches a near spelling or another form of it. Accents never matter. Each note carries an excerpt with the matching words marked.",
  failure: VaultUnavailable,
  http: { method: "GET", path: "/search" },
  input: Schema.Struct({
    limit: PageLimit,
    query: Schema.NonEmptyString.check(Schema.isMaxLength(200)),
  }),
  output: Schema.Struct({ notes: Schema.Array(SearchHitSchema) }),
});

export const invitePersonContract = defineContract("invitePerson", {
  description:
    "Invite someone to this workspace. Returns a one-time link, valid for seven days; whoever opens it chooses their name and password.",
  failure: VaultUnavailable,
  http: { method: "POST", path: "/invitations" },
  input: Schema.Struct({
    email: Schema.optional(
      EmailSchema.annotate({
        description: "Only this address may accept the invitation",
      })
    ),
    role: RoleSchema,
  }),
  needsApproval: true,
  output: Schema.Struct({
    expiresAt: EpochMillis,
    path: Schema.String,
    token: InvitationTokenSchema,
  }),
});

export const acceptInvitationContract = defineContract("acceptInvitation", {
  description:
    "Create an account from an invitation link. Sign in with the same email and password afterwards.",
  failure: Schema.Union([
    EmailTaken,
    InvitationEmailMismatch,
    InvitationNotFound,
    VaultUnavailable,
  ]),
  http: { method: "POST", path: "/invitations/accept" },
  input: Schema.Struct({
    email: EmailSchema,
    name: PersonNameSchema,
    password: PasswordSchema,
    token: InvitationTokenSchema,
  }),
  output: PersonSchema,
});

export const describeInvitationContract = defineContract("describeInvitation", {
  annotations: { idempotent: true, readOnly: true },
  description:
    "Read what an invitation link offers before accepting it: who invited you, the allowed email address, and whether it creates the workspace's first account.",
  failure: Schema.Union([InvitationNotFound, VaultUnavailable]),
  http: { method: "POST", path: "/invitations/describe" },
  input: Schema.Struct({ token: InvitationTokenSchema }),
  output: Schema.Struct({
    email: Schema.NullOr(EmailSchema),
    firstAccount: Schema.Boolean,
    inviterName: Schema.NullOr(PersonNameSchema),
  }),
});

export const listPeopleContract = defineContract("listPeople", {
  annotations: { idempotent: true, readOnly: true },
  description: "List the people who have an account in this workspace",
  failure: VaultUnavailable,
  http: { method: "GET", path: "/people" },
  input: Schema.Struct({}),
  output: Schema.Struct({ people: Schema.Array(PersonSchema) }),
});

export const removePersonContract = defineContract("removePerson", {
  annotations: { destructive: true, idempotent: true },
  description:
    "Remove a person's account and sign them out everywhere. Their devices stop working; their notes stay in the vault for admins.",
  failure: Schema.Union([CannotRemoveYourself, VaultUnavailable]),
  http: { method: "DELETE", path: "/people/:personId" },
  input: Schema.Struct({ personId: PersonIdSchema }),
  needsApproval: true,
  output: Schema.Struct({ removed: Schema.Boolean }),
});

export const setNoteVisibilityContract = defineContract("setNoteVisibility", {
  annotations: { idempotent: true },
  description:
    "Make a note readable by everyone in the workspace, or private to the person who recorded it. Either choice switches off the note's share link. Only that person can change it.",
  failure: Schema.Union([NoteNotFound, VaultUnavailable]),
  http: { method: "PUT", path: "/notes/:noteId/visibility" },
  input: Schema.Struct({ noteId: NoteIdSchema, visibility: VisibilitySchema }),
  output: NoteSchema,
});

export const createShareLinkContract = defineContract("createShareLink", {
  description:
    "Make a link that lets anyone who has it hear one note and read its transcript, without an account. The note becomes shared with the workspace too. A new link replaces the note's previous one, and setNoteVisibility switches the link off. Only the note's author, or an admin for a note without one, can ask.",
  failure: Schema.Union([NoteNotFound, VaultUnavailable]),
  http: { method: "POST", path: "/notes/:noteId/share-link" },
  input: Schema.Struct({ noteId: NoteIdSchema }),
  needsApproval: true,
  output: Schema.Struct({
    note: NoteSchema,
    path: Schema.String,
    token: ShareTokenSchema,
  }),
});

export const getSharedNoteContract = defineContract("getSharedNote", {
  annotations: { idempotent: true, readOnly: true },
  description: "Read the one note a share link points to",
  failure: Schema.Union([ShareLinkNotFound, VaultUnavailable]),
  http: { method: "GET", path: "/notes/:token" },
  input: Schema.Struct({ token: ShareTokenSchema }),
  output: SharedNoteSchema,
});

export const getSharedNoteAudioContract = defineContract("getSharedNoteAudio", {
  annotations: { idempotent: true, readOnly: true },
  description: "Read the recording of the note a share link points to",
  failure: Schema.Union([
    ShareLinkNotFound,
    ArchiveUnavailable,
    VaultUnavailable,
  ]),
  http: {
    method: "GET",
    path: "/notes/:token/audio",
    response: { contentType: "audio/wav" },
  },
  input: Schema.Struct({ token: ShareTokenSchema }),
  output: Schema.Uint8Array,
});

export const editTranscriptContract = defineContract("editTranscript", {
  annotations: { idempotent: true },
  description:
    "Replace a note's transcript with a corrected one. The note shows and searches the correction; the model's transcript is kept apart and a requested re-transcription replaces the correction. Only the note's author, or an admin for a note without one, can edit it.",
  failure: Schema.Union([NoteNotFound, VaultUnavailable]),
  http: { method: "PUT", path: "/notes/:noteId/transcript" },
  input: Schema.Struct({ noteId: NoteIdSchema, text: TranscriptTextSchema }),
  output: NoteSchema,
});

export const discardTranscriptEditContract = defineContract(
  "discardTranscriptEdit",
  {
    annotations: { destructive: true, idempotent: true },
    description:
      "Drop a person's correction so the note shows the model's transcript again. Only the note's author, or an admin for a note without one, can do it.",
    failure: Schema.Union([NoteNotFound, VaultUnavailable]),
    http: { method: "DELETE", path: "/notes/:noteId/transcript/edit" },
    input: Schema.Struct({ noteId: NoteIdSchema }),
    output: NoteSchema,
  }
);

export const getWorkspaceSettingsContract = defineContract(
  "getWorkspaceSettings",
  {
    annotations: { idempotent: true, readOnly: true },
    description:
      "Read the workspace settings, with the correction model this server is configured with, or null when it has none.",
    failure: VaultUnavailable,
    http: { method: "GET", path: "/settings" },
    input: Schema.Struct({}),
    output: WorkspaceSettingsViewSchema,
  }
);

export const setWorkspaceSettingsContract = defineContract(
  "setWorkspaceSettings",
  {
    annotations: { idempotent: true },
    description:
      "Replace the workspace settings. Turning transcript correction off stops it for later transcriptions; corrections already made stay.",
    failure: VaultUnavailable,
    http: { method: "PUT", path: "/settings" },
    input: WorkspaceSettingsSchema,
    output: WorkspaceSettingsViewSchema,
  }
);

export const issuePasswordResetContract = defineContract("issuePasswordReset", {
  description:
    "Create a one-time link, valid for 24 hours, that lets a person choose a new password. Using it signs them out everywhere.",
  failure: Schema.Union([PersonNotFound, VaultUnavailable]),
  http: { method: "POST", path: "/people/:personId/password-reset" },
  input: Schema.Struct({ personId: PersonIdSchema }),
  needsApproval: true,
  output: Schema.Struct({
    expiresAt: EpochMillis,
    path: Schema.String,
    token: InvitationTokenSchema,
  }),
});

export const resetPasswordContract = defineContract("resetPassword", {
  description:
    "Choose a new password with a reset link. Every existing session of that person ends.",
  failure: Schema.Union([PasswordResetNotFound, VaultUnavailable]),
  http: { method: "POST", path: "/password-resets/accept" },
  input: Schema.Struct({
    password: PasswordSchema,
    token: InvitationTokenSchema,
  }),
  output: PersonSchema,
});

export const exportVaultContract = defineContract("exportVault", {
  annotations: { idempotent: true },
  description:
    "Write every note as a Markdown file with its recording beside it, in a folder per year, for reading in a file manager or Obsidian. Private notes are included, because whoever runs this command on the server can already read every note; pass --excludePrivate to leave them out. Running it again into the same directory rewrites the same files and renames a note whose title changed. The vault stays the system of record.",
  failure: Schema.Union([ExportFailed, ArchiveUnavailable, VaultUnavailable]),
  input: Schema.Struct({
    directory: Schema.NonEmptyString.annotate({
      description:
        "Directory to write into, created when missing. A relative path starts where the command runs",
    }),
    excludePrivate: Schema.Boolean.annotate({
      description: "Leave out notes marked private",
    }),
  }),
  needsApproval: true,
  output: Schema.Struct({
    directory: Schema.String,
    exported: Schema.Int,
    privateLeftOut: Schema.Int,
    skipped: Schema.Int,
    skippedNotes: Schema.Array(
      Schema.Struct({ noteId: NoteIdSchema, reason: Schema.String })
    ).annotate({
      description: "The first 100 notes that were not written, with the reason",
    }),
  }),
});

export const browserApi = defineHttpApi(
  "FonotekaBrowser",
  [
    captureNoteContract,
    getNoteContract,
    getNoteAudioContract,
    listNotesContract,
    listTaxonomyContract,
    searchNotesContract,
    deleteNoteContract,
    setNoteVisibilityContract,
    editTranscriptContract,
    discardTranscriptEditContract,
    reprocessNoteContract,
    createShareLinkContract,
    issueDeviceTokenContract,
    listDevicesContract,
    revokeDeviceContract,
  ],
  {
    guards: [{ failure: UnauthenticatedResponse, tag: CurrentWorkspace }],
    prefix: "/browser",
  }
);

export const adminApi = defineHttpApi(
  "FonotekaAdmin",
  [
    invitePersonContract,
    issuePasswordResetContract,
    listPeopleContract,
    removePersonContract,
    setTaxonomyContract,
    listTagSuggestionsContract,
    suggestTagsContract,
    acceptTagSuggestionContract,
    dismissTagSuggestionContract,
    listDictionaryContract,
    setDictionaryContract,
    getWorkspaceSettingsContract,
    setWorkspaceSettingsContract,
  ],
  {
    guards: [{ failure: ForbiddenResponse, tag: CurrentWorkspace }],
    prefix: "/browser/admin",
  }
);

export const invitationApi = defineHttpApi(
  "FonotekaInvitations",
  [acceptInvitationContract, describeInvitationContract, resetPasswordContract],
  {
    guards: [{ failure: UnauthenticatedResponse, tag: CurrentWorkspace }],
    prefix: "/browser/welcome",
  }
);

export const sharedNoteApi = defineHttpApi(
  "FonotekaShared",
  [getSharedNoteContract, getSharedNoteAudioContract],
  {
    guards: [{ failure: UnauthenticatedResponse, tag: CurrentWorkspace }],
    prefix: "/browser/shared",
  }
);
