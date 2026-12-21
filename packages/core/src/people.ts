import { Context } from "effect";
import type { Effect, Option } from "effect";

import type { EmailTaken } from "./email-taken.js";
import type { InvitationNotFound } from "./invitation-not-found.js";
import type { PasswordResetNotFound } from "./password-reset-not-found.js";
import type {
  Acceptance,
  NewInvitation,
  NewPasswordReset,
  PasswordChange,
  Person,
  PersonId,
} from "./person.js";
import type { VaultUnavailable } from "./vault-unavailable.js";
import type { WorkspaceId } from "./workspace.js";

export class People extends Context.Service<
  People,
  {
    readonly count: (
      workspace: WorkspaceId
    ) => Effect.Effect<number, VaultUnavailable>;
    readonly lookup: (
      workspace: WorkspaceId,
      id: PersonId
    ) => Effect.Effect<Option.Option<Person>, VaultUnavailable>;
    readonly list: (
      workspace: WorkspaceId,
      limit: number
    ) => Effect.Effect<readonly Person[], VaultUnavailable>;
    readonly invite: (
      workspace: WorkspaceId,
      invitation: NewInvitation
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly withdrawSetupInvitations: (
      workspace: WorkspaceId
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly pendingInvitation: (
      workspace: WorkspaceId,
      tokenSha256: string,
      at: number
    ) => Effect.Effect<
      Option.Option<{
        readonly createdAt: number;
        readonly email: string | null;
        readonly invitedBy: string | null;
        readonly inviterName: string | null;
      }>,
      VaultUnavailable
    >;
    readonly accept: (
      workspace: WorkspaceId,
      acceptance: Acceptance
    ) => Effect.Effect<
      Person,
      EmailTaken | InvitationNotFound | VaultUnavailable
    >;
    readonly issueReset: (
      workspace: WorkspaceId,
      reset: NewPasswordReset
    ) => Effect.Effect<void, VaultUnavailable>;
    readonly resetPassword: (
      workspace: WorkspaceId,
      change: PasswordChange
    ) => Effect.Effect<Person, PasswordResetNotFound | VaultUnavailable>;
    readonly sessionOf: (
      workspace: WorkspaceId,
      headers: Headers
    ) => Effect.Effect<Option.Option<Person>, VaultUnavailable>;
    readonly remove: (
      workspace: WorkspaceId,
      id: PersonId
    ) => Effect.Effect<boolean, VaultUnavailable>;
  }
>()("@fonoteka/core/People") {}
