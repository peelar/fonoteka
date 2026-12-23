export { AppConfig } from "./app-config.js";

export { AudioArchive, type StoredAudio } from "./audio-archive.js";

export {
  browserCapabilities,
  capabilities,
  deviceCapabilities,
  invitationCapabilities,
  noteCapabilities,
  sharedNoteCapabilities,
  workspaceAdminCapabilities,
} from "./capabilities.js";

export {
  authenticateBearer,
  authenticateSession,
  requireAdmin,
} from "./authenticate.js";

export {
  acceptInvitation,
  describeInvitation,
  ensureSetupInvitation,
  invitationPath,
  invitePerson,
  issuePasswordReset,
  listPeople,
  passwordResetPath,
  removePerson,
  resetPassword,
} from "./people-capabilities.js";

export { setNoteVisibility } from "./set-note-visibility.js";

export {
  createShareLink,
  getSharedNote,
  getSharedNoteAudio,
  sharedNotePath,
} from "./share-links.js";

export { ShareLinkNotFound } from "./share-link-not-found.js";

export { PasswordResetNotFound } from "./password-reset-not-found.js";

export { PersonNotFound } from "./person-not-found.js";

export { CannotRemoveYourself } from "./cannot-remove-yourself.js";

export { EmailTaken } from "./email-taken.js";

export { InvitationEmailMismatch } from "./invitation-email-mismatch.js";

export { InvitationNotFound } from "./invitation-not-found.js";

export { People } from "./people.js";

export {
  EmailSchema,
  InvitationIdSchema,
  InvitationTokenSchema,
  PasswordSchema,
  PersonIdSchema,
  PersonNameSchema,
  PersonSchema,
  RoleSchema,
  type Acceptance,
  type InvitationId,
  type NewInvitation,
  type NewPasswordReset,
  type PasswordChange,
  type Person,
  type PersonId,
  type Role,
} from "./person.js";

export {
  DeviceIdSchema,
  DeviceNameSchema,
  DeviceRecordSchema,
  DeviceSchema,
  type Device,
  type DeviceId,
  type DeviceRecord,
} from "./device.js";

export {
  bearerToken,
  formatDeviceToken,
  parseDeviceToken,
  type ParsedDeviceToken,
} from "./device-token.js";

export { sha256Hex } from "./digest.js";

export { Forbidden, ForbiddenResponse } from "./forbidden.js";

export { Unauthenticated, UnauthenticatedResponse } from "./unauthenticated.js";

export { captureNote } from "./capture-note.js";

export { ConfigService } from "./config-service.js";

export {
  CaptureResult,
  acceptInvitationContract,
  adminApi,
  describeInvitationContract,
  browserApi,
  invitationApi,
  sharedNoteApi,
  createShareLinkContract,
  getSharedNoteContract,
  getSharedNoteAudioContract,
  captureNoteContract,
  invitePersonContract,
  issuePasswordResetContract,
  resetPasswordContract,
  setNoteVisibilityContract,
  editTranscriptContract,
  discardTranscriptEditContract,
  getWorkspaceSettingsContract,
  setWorkspaceSettingsContract,
  listPeopleContract,
  removePersonContract,
  deleteNoteContract,
  getNoteAudioContract,
  getNoteContract,
  reprocessNoteContract,
  issueDeviceTokenContract,
  listDevicesContract,
  listTaxonomyContract,
  listDictionaryContract,
  setDictionaryContract,
  revokeDeviceContract,
  setTaxonomyContract,
  searchNotesContract,
  listNotesContract,
} from "./contracts.js";

export { issueDeviceToken, listDevices, revokeDevice } from "./devices.js";

export { deleteNote } from "./delete-note.js";

export { exportVault } from "./export-vault.js";

export { exportVaultContract } from "./contracts.js";

export { ExportFailed } from "./export-failed.js";

export { noteTitle } from "./note-title.js";

export {
  NoteProvenanceSchema,
  type NoteProvenance,
} from "./note-provenance.js";

export { editTranscript } from "./edit-transcript.js";

export { discardTranscriptEdit } from "./discard-transcript-edit.js";

export {
  getWorkspaceSettings,
  setWorkspaceSettings,
} from "./workspace-settings-capabilities.js";

export {
  DEFAULT_WORKSPACE_SETTINGS,
  WorkspaceSettingsSchema,
  WorkspaceSettingsViewSchema,
  type WorkspaceSettings,
} from "./workspace-settings.js";

export { Corrector, type Correction } from "./corrector.js";

export { CorrectionFailed } from "./correction-failed.js";

export { acceptedCorrection } from "./correction-guard.js";

export { reprocessNote } from "./reprocess-note.js";

export { getNote } from "./get-note.js";

export { getNoteAudio } from "./get-note-audio.js";

export { listNotes } from "./list-notes.js";

export { listTaxonomy } from "./list-taxonomy.js";

export { setTaxonomy } from "./set-taxonomy.js";

export { listDictionary } from "./list-dictionary.js";

export { setDictionary } from "./set-dictionary.js";

export {
  DictionarySchema,
  DictionaryTermSchema,
  MAX_DICTIONARY_TERM_LENGTH,
  MAX_DICTIONARY_TERMS,
  type Dictionary,
} from "./dictionary.js";

export { searchNotes } from "./search-notes.js";

export {
  MAX_TAG_DESCRIPTION_LENGTH,
  MAX_TAG_NAME_LENGTH,
  MAX_TAXONOMY_TAGS,
  planTaxonomy,
  TagDefinitionSchema,
  TagListSchema,
  TaxonomyEntrySchema,
  TONES,
  ToneSchema,
  type TagDefinition,
  type TaxonomyEntry,
  type Tone,
} from "./taxonomy.js";

export { wavDurationMs } from "./audio-duration.js";

export {
  Classifier,
  type Classification,
  type TagClassification,
} from "./classifier.js";

export { ClassificationFailed } from "./classification-failed.js";

export { NoteProcessor } from "./note-processor.js";

export {
  processMachine,
  processOutcome,
  runProcessMachine,
  type ProcessOutcome,
} from "./process-machine.js";

export { ProcessingFailed } from "./processing-failed.js";

export { ProcessingSteps, type NoteRef } from "./processing-steps.js";

export { MAX_TAGS, normalizeTags } from "./tags.js";

export {
  TagSuggester,
  type NoteDigest,
  type ProposedTag,
  type TagProposals,
  type TagSuggestionRequest,
} from "./tag-suggester.js";

export { TagSuggestionFailed } from "./tag-suggestion-failed.js";

export { TagSuggestionNotFound } from "./tag-suggestion-not-found.js";

export { TaxonomyFull } from "./taxonomy-full.js";

export {
  MAX_TAG_SUGGESTIONS,
  TagScanSchema,
  type FailedTagScan,
  type FinishedTagScan,
  type StoredTagSuggestions,
  type SuggestedTag,
} from "./tag-suggestion.js";

export { runDueTagScans } from "./tag-suggestion-scan.js";

export {
  acceptTagSuggestion,
  dismissTagSuggestion,
  listTagSuggestions,
  suggestTags,
} from "./tag-suggestion-capabilities.js";

export { Transcriber, type Transcription } from "./transcriber.js";

export { TranscriptionFailed } from "./transcription-failed.js";

export {
  AudioContentTypeSchema,
  EpochMillis,
  IdempotencyKeySchema,
  MAX_AUDIO_BYTES,
  NewCaptureSchema,
  NoteCursorSchema,
  NoteIdSchema,
  NotePageSchema,
  NoteSchema,
  ExcerptSchema,
  SearchHitSchema,
  SharedNoteSchema,
  ShareTokenSchema,
  NoteStateSchema,
  MAX_TRANSCRIPT_LENGTH,
  TranscriptTextSchema,
  PageLimit,
  VisibilitySchema,
  type Visibility,
  type AudioContentType,
  type IdempotencyKey,
  type NewCapture,
  type NewShareLink,
  type Note,
  type Excerpt,
  type SearchHit,
  type NoteCursor,
  type NoteId,
  type NotePage,
  type NoteState,
  type SharedNote,
} from "./note.js";

export { ArchiveUnavailable } from "./archive-unavailable.js";

export { AudioTooLarge } from "./audio-too-large.js";

export { EmptyAudio } from "./empty-audio.js";

export { NoteNotFound } from "./note-not-found.js";

export { VaultUnavailable } from "./vault-unavailable.js";

export {
  recordedCapture,
  Vault,
  type NoteStateChange,
  type TranscriptEdit,
  type RecordedCapture,
} from "./vault.js";

export {
  canChangeVisibility,
  canDelete,
  canManageDevice,
  canRead,
  CurrentWorkspace,
  deviceOwnerFilter,
  isOperator,
  noteReader,
  operator,
  WorkspaceIdSchema,
  type Caller,
  type WorkspaceId,
} from "./workspace.js";

export { Summarizer, type NoteSummary } from "./summarizer.js";

export { SummarizationFailed } from "./summarization-failed.js";
