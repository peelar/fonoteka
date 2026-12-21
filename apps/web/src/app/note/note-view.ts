import type { Note } from "../../client/domain/note.js";
import type { Session } from "../../client/domain/session.js";
import { t } from "../../client/i18n/messages.js";
import type { IconName } from "../components/icon.js";

export type Audience = "private" | "workspace" | "link";

export interface AudienceOption {
  readonly description: string;
  readonly icon: IconName;
  readonly label: string;
  readonly menuLabel: string;
  readonly short: string;
  readonly value: Audience;
}

const ONLY_ME = {
  ...t.audience.onlyMe,
  icon: "lock",
  value: "private",
} as const satisfies AudienceOption;

const COLLECTION = {
  ...t.audience.collection,
  icon: "users",
  value: "workspace",
} as const satisfies AudienceOption;

const ANYONE_WITH_LINK: AudienceOption = {
  ...t.audience.link,
  icon: "link",
  value: "link",
};

export const CAPTURE_AUDIENCES = [ONLY_ME, COLLECTION] as const;

export const AUDIENCES: readonly AudienceOption[] = [
  ...CAPTURE_AUDIENCES,
  ANYONE_WITH_LINK,
];

const sharedAudience = (note: Note) =>
  note.sharedByLink ? ANYONE_WITH_LINK : COLLECTION;

export const audienceOf = (note: Note) =>
  note.visibility === "private" ? ONLY_ME : sharedAudience(note);

export const canChangeAudience = (note: Note, viewer: Session) =>
  note.ownerId === null ? viewer.role === "admin" : note.ownerId === viewer.id;

export const canEditTranscript = canChangeAudience;

export const canDelete = (note: Note, viewer: Session) =>
  note.ownerId === viewer.id ||
  (viewer.role === "admin" && note.visibility === "workspace");
