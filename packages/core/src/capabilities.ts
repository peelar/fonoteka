import { captureNote } from "./capture-note.js";
import { deleteNote } from "./delete-note.js";
import { issueDeviceToken, listDevices, revokeDevice } from "./devices.js";
import { discardTranscriptEdit } from "./discard-transcript-edit.js";
import { editTranscript } from "./edit-transcript.js";
import { exportVault } from "./export-vault.js";
import { getNoteAudio } from "./get-note-audio.js";
import { getNote } from "./get-note.js";
import { listDictionary } from "./list-dictionary.js";
import { listNotes } from "./list-notes.js";
import { listTaxonomy } from "./list-taxonomy.js";
import {
  acceptInvitation,
  describeInvitation,
  invitePerson,
  issuePasswordReset,
  listPeople,
  removePerson,
  resetPassword,
} from "./people-capabilities.js";
import { reprocessNote } from "./reprocess-note.js";
import { searchNotes } from "./search-notes.js";
import { setDictionary } from "./set-dictionary.js";
import { setNoteVisibility } from "./set-note-visibility.js";
import { setTaxonomy } from "./set-taxonomy.js";
import {
  createShareLink,
  getSharedNote,
  getSharedNoteAudio,
} from "./share-links.js";
import {
  acceptTagSuggestion,
  dismissTagSuggestion,
  listTagSuggestions,
  suggestTags,
} from "./tag-suggestion-capabilities.js";
import {
  getWorkspaceSettings,
  setWorkspaceSettings,
} from "./workspace-settings-capabilities.js";

export const noteCapabilities = [
  captureNote,
  getNote,
  getNoteAudio,
  listNotes,
  listTaxonomy,
  searchNotes,
] as const;

export const deviceCapabilities = [
  issueDeviceToken,
  listDevices,
  revokeDevice,
] as const;

export const browserCapabilities = [
  ...noteCapabilities,
  deleteNote,
  setNoteVisibility,
  editTranscript,
  discardTranscriptEdit,
  reprocessNote,
  createShareLink,
  ...deviceCapabilities,
] as const;

export const workspaceAdminCapabilities = [
  invitePerson,
  issuePasswordReset,
  listPeople,
  removePerson,
  setTaxonomy,
  listTagSuggestions,
  suggestTags,
  acceptTagSuggestion,
  dismissTagSuggestion,
  listDictionary,
  setDictionary,
  getWorkspaceSettings,
  setWorkspaceSettings,
] as const;

export const invitationCapabilities = [
  acceptInvitation,
  describeInvitation,
  resetPassword,
] as const;

export const sharedNoteCapabilities = [
  getSharedNote,
  getSharedNoteAudio,
] as const;

export const operatorCapabilities = [exportVault] as const;

export const capabilities = [
  ...browserCapabilities,
  ...workspaceAdminCapabilities,
  ...invitationCapabilities,
  ...sharedNoteCapabilities,
  ...operatorCapabilities,
] as const;
