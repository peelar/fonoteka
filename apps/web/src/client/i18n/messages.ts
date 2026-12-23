import { en } from "./en.js";
import type { Messages } from "./en.js";
import type { Locale } from "./locale.js";
import { locale } from "./locale.js";
import { pl } from "./pl.js";

export type { Messages } from "./en.js";

export const CATALOGS: Readonly<Record<Locale, Messages>> = { en, pl };

export const t: Messages = CATALOGS[locale];

const failureTexts = ({ errors }: Messages) => ({
  ArchiveUnavailable: errors.archiveUnavailable,
  AudioTooLarge: errors.audioTooLarge,
  CannotRemoveYourself: errors.cannotRemoveYourself,
  EmailTaken: errors.emailTaken,
  EmptyAudio: errors.emptyAudio,
  Forbidden: errors.adminOnly,
  InvitationEmailMismatch: errors.invitationEmailMismatch,
  InvitationNotFound: errors.invitationNotFound,
  NoteNotFound: errors.noteNotFound,
  PasswordResetNotFound: errors.passwordResetNotFound,
  ShareLinkNotFound: errors.shareLinkNotFound,
  TagSuggestionFailed: errors.tagSuggestionFailed,
  TagSuggestionNotFound: errors.tagSuggestionNotFound,
  TaxonomyFull: errors.taxonomyFull,
  VaultUnavailable: errors.vaultUnavailable,
});

const FAILURE_TEXTS = new Map(Object.entries(failureTexts(t)));

export const namedFailure = (tag: string) => FAILURE_TEXTS.get(tag);

export interface TaggedFailure {
  readonly _tag: string;
}

export const describeFailure = (failure: TaggedFailure) =>
  namedFailure(failure._tag) ?? t.errors.outOfReach;
