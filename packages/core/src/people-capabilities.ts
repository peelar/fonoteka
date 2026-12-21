import { implement } from "@fonoteka/capability/implement";
import { Clock, Effect, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import { CannotRemoveYourself } from "./cannot-remove-yourself.js";
import {
  acceptInvitationContract,
  describeInvitationContract,
  invitePersonContract,
  issuePasswordResetContract,
  listPeopleContract,
  removePersonContract,
  resetPasswordContract,
} from "./contracts.js";
import { sha256Hex } from "./digest.js";
import { InvitationEmailMismatch } from "./invitation-email-mismatch.js";
import { InvitationNotFound } from "./invitation-not-found.js";
import { People } from "./people.js";
import { PersonNotFound } from "./person-not-found.js";
import { InvitationIdSchema } from "./person.js";
import type { PersonId, Role } from "./person.js";
import { CurrentWorkspace } from "./workspace.js";
import type { WorkspaceId } from "./workspace.js";

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const SETUP_TTL_MS = 24 * 60 * 60 * 1000;

export const invitationPath = (token: string) => `/#/invite/${token}`;

export const passwordResetPath = (token: string) => `/#/reset/${token}`;

const RESET_TTL_MS = 24 * 60 * 60 * 1000;

const mintSecret = Effect.gen(function* mintSecret() {
  const random = yield* SecureRandom.SecureRandom;

  const id = yield* random
    .uuidV7()
    .pipe(
      Effect.flatMap(Schema.decodeEffect(InvitationIdSchema)),
      Effect.orDie
    );

  const halves = yield* Effect.all([random.uuidV4(), random.uuidV4()]).pipe(
    Effect.orDie
  );

  return { id, token: halves.join("").replaceAll("-", "") };
});

const digest = (secret: string) => sha256Hex(new TextEncoder().encode(secret));

const mintInvitation = Effect.fn("mintInvitation")(function* mintInvitation(
  workspace: WorkspaceId,
  invitation: {
    readonly email: string | null;
    readonly invitedBy: PersonId | null;
    readonly role: Role;
    readonly ttlMs: number;
  }
) {
  const people = yield* People;
  const { id, token } = yield* mintSecret;
  const createdAt = yield* Clock.currentTimeMillis;
  const expiresAt = createdAt + invitation.ttlMs;

  yield* people.invite(workspace, {
    createdAt,
    email: invitation.email,
    expiresAt,
    id,
    invitedBy: invitation.invitedBy,
    role: invitation.role,
    tokenSha256: yield* digest(token),
  });

  return { expiresAt, path: invitationPath(token), token };
});

type InviteInput = typeof invitePersonContract.input.Type;

const runInvitePerson = Effect.fn("invitePerson")(function* invitePerson({
  email,
  role,
}: InviteInput) {
  const caller = yield* CurrentWorkspace;

  return yield* mintInvitation(caller.id, {
    email: email?.toLowerCase() ?? null,
    invitedBy: caller.person,
    role,
    ttlMs: INVITATION_TTL_MS,
  });
});

type AcceptInput = typeof acceptInvitationContract.input.Type;

const runAcceptInvitation = Effect.fn("acceptInvitation")(
  function* acceptInvitation({ email, name, password, token }: AcceptInput) {
    const { id: workspace } = yield* CurrentWorkspace;
    const people = yield* People;
    const at = yield* Clock.currentTimeMillis;
    const tokenSha256 = yield* digest(token);
    const address = email.toLowerCase();
    const invited = yield* people.pendingInvitation(workspace, tokenSha256, at);

    if (Option.isNone(invited)) {
      return yield* new InvitationNotFound({ workspace });
    }

    if (invited.value.email !== null && invited.value.email !== address) {
      return yield* new InvitationEmailMismatch({
        invited: invited.value.email,
      });
    }

    return yield* people.accept(workspace, {
      at,
      email: address,
      name,
      password,
      tokenSha256,
    });
  }
);

type DescribeInput = typeof describeInvitationContract.input.Type;

const runDescribeInvitation = Effect.fn("describeInvitation")(
  function* describeInvitation({ token }: DescribeInput) {
    const { id: workspace } = yield* CurrentWorkspace;
    const people = yield* People;
    const at = yield* Clock.currentTimeMillis;

    const invited = yield* people.pendingInvitation(
      workspace,
      yield* digest(token),
      at
    );

    if (Option.isNone(invited)) {
      return yield* new InvitationNotFound({ workspace });
    }

    const invitation = invited.value;
    const accounts = yield* people.list(workspace, 2);
    const [first, second] = accounts;

    const operatorName =
      invitation.invitedBy === null &&
      first?.role === "admin" &&
      first.createdAt <= invitation.createdAt &&
      (second === undefined || second.createdAt > invitation.createdAt)
        ? first.name
        : null;

    return {
      email: invitation.email,
      firstAccount: first === undefined,
      inviterName: invitation.inviterName ?? operatorName,
    };
  }
);

const PEOPLE_LIMIT = 100;

const runListPeople = Effect.fn("listPeople")(function* listPeople() {
  const { id: workspace } = yield* CurrentWorkspace;
  const people = yield* People;

  return { people: yield* people.list(workspace, PEOPLE_LIMIT) };
});

type RemoveInput = typeof removePersonContract.input.Type;

const runRemovePerson = Effect.fn("removePerson")(function* removePerson({
  personId,
}: RemoveInput) {
  const caller = yield* CurrentWorkspace;

  if (caller.person === personId) {
    return yield* new CannotRemoveYourself({ personId });
  }

  const people = yield* People;

  return { removed: yield* people.remove(caller.id, personId) };
});

export const ensureSetupInvitation = Effect.fn("ensureSetupInvitation")(
  function* ensureSetupInvitation(workspace: WorkspaceId) {
    const people = yield* People;

    if ((yield* people.count(workspace)) > 0) {
      return Option.none();
    }

    yield* people.withdrawSetupInvitations(workspace);

    return Option.some(
      yield* mintInvitation(workspace, {
        email: null,
        invitedBy: null,
        role: "admin",
        ttlMs: SETUP_TTL_MS,
      })
    );
  }
);

type IssueResetInput = typeof issuePasswordResetContract.input.Type;

const runIssuePasswordReset = Effect.fn("issuePasswordReset")(
  function* issuePasswordReset({ personId }: IssueResetInput) {
    const { id: workspace } = yield* CurrentWorkspace;
    const people = yield* People;

    if (Option.isNone(yield* people.lookup(workspace, personId))) {
      return yield* new PersonNotFound({ personId });
    }

    const { id, token } = yield* mintSecret;
    const createdAt = yield* Clock.currentTimeMillis;
    const expiresAt = createdAt + RESET_TTL_MS;

    yield* people.issueReset(workspace, {
      createdAt,
      expiresAt,
      id,
      personId,
      tokenSha256: yield* digest(token),
    });

    return { expiresAt, path: passwordResetPath(token), token };
  }
);

type ResetInput = typeof resetPasswordContract.input.Type;

const runResetPassword = Effect.fn("resetPassword")(function* resetPassword({
  password,
  token,
}: ResetInput) {
  const { id: workspace } = yield* CurrentWorkspace;
  const people = yield* People;

  return yield* people.resetPassword(workspace, {
    at: yield* Clock.currentTimeMillis,
    password,
    tokenSha256: yield* digest(token),
  });
});

export const issuePasswordReset = implement(
  issuePasswordResetContract,
  runIssuePasswordReset
);

export const resetPassword = implement(resetPasswordContract, runResetPassword);

export const invitePerson = implement(invitePersonContract, runInvitePerson);

export const acceptInvitation = implement(
  acceptInvitationContract,
  runAcceptInvitation
);

export const describeInvitation = implement(
  describeInvitationContract,
  runDescribeInvitation
);

export const listPeople = implement(listPeopleContract, runListPeople);

export const removePerson = implement(removePersonContract, runRemovePerson);
