import {
  EmailTaken,
  InvitationNotFound,
  PasswordResetNotFound,
  PersonSchema,
} from "@fonoteka/core";
import type {
  Acceptance,
  NewInvitation,
  NewPasswordReset,
  PasswordChange,
  PersonId,
  WorkspaceId,
} from "@fonoteka/core";
import { hashPassword } from "better-auth/crypto";
import { and, asc, count, eq, gt, isNull } from "drizzle-orm";
import * as SQLiteNodeDrizzle from "drizzle-orm/effect-sqlite-node";
import { Context, DateTime, Effect, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";

import { AuthFailed } from "./auth-failed.js";
import {
  accounts,
  invitations,
  passwordResets,
  people,
  sessions,
} from "./people-schema.js";
import { WorkspaceAuthInstance } from "./workspace-auth.js";

const decodePerson = Schema.decodeUnknownEffect(PersonSchema);

const decodePersonId = Schema.decodeUnknownEffect(PersonSchema.fields.id);

const personColumns = {
  createdAt: people.createdAt,
  email: people.email,
  id: people.id,
  name: people.name,
  role: people.role,
};

const toPerson = (row: {
  readonly createdAt: Date;
  readonly email: string;
  readonly id: string;
  readonly name: string;
  readonly role: string;
}) =>
  decodePerson({ ...row, createdAt: row.createdAt.getTime() }).pipe(
    Effect.orDie
  );

const pending = (tokenSha256: string, at: number) =>
  and(
    eq(invitations.tokenSha256, tokenSha256),
    isNull(invitations.acceptedAt),
    gt(invitations.expiresAt, at)
  );

const buildPeopleStore = Effect.fn("PeopleStore.build")(
  function* buildPeopleStore(workspace: WorkspaceId) {
    const auth = yield* WorkspaceAuthInstance;
    const sql = yield* SqlClient.SqlClient;
    const db = yield* SQLiteNodeDrizzle.makeWithDefaults();
    const random = yield* SecureRandom.SecureRandom;

    const countPeople = db
      .select({ total: count() })
      .from(people)
      .pipe(Effect.map(([row]) => row?.total ?? 0));

    const lookup = (id: PersonId) =>
      db
        .select(personColumns)
        .from(people)
        .where(eq(people.id, id))
        .limit(1)
        .pipe(
          Effect.flatMap(([row]) =>
            row === undefined
              ? Effect.succeedNone
              : Effect.map(toPerson(row), Option.some)
          )
        );

    const list = (limit: number) =>
      db
        .select(personColumns)
        .from(people)
        .orderBy(asc(people.createdAt), asc(people.id))
        .limit(limit)
        .pipe(Effect.flatMap(Effect.forEach(toPerson)));

    const invite = (invitation: NewInvitation) =>
      db
        .insert(invitations)
        .values({
          createdAt: invitation.createdAt,
          email: invitation.email,
          expiresAt: invitation.expiresAt,
          id: invitation.id,
          invitedBy: invitation.invitedBy,
          role: invitation.role,
          tokenSha256: invitation.tokenSha256,
        })
        .pipe(Effect.asVoid);

    const withdrawSetupInvitations = db
      .delete(invitations)
      .where(
        and(
          isNull(invitations.acceptedAt),
          isNull(invitations.invitedBy),
          eq(invitations.role, "admin")
        )
      )
      .pipe(Effect.asVoid);

    const pendingInvitation = (tokenSha256: string, at: number) =>
      db
        .select({
          createdAt: invitations.createdAt,
          email: invitations.email,
          invitedBy: invitations.invitedBy,
          inviterName: people.name,
        })
        .from(invitations)
        .leftJoin(people, eq(invitations.invitedBy, people.id))
        .where(pending(tokenSha256, at))
        .limit(1)
        .pipe(
          Effect.map(([row]) =>
            row === undefined ? Option.none() : Option.some(row)
          )
        );

    const accept = (acceptance: Acceptance) =>
      Effect.gen(function* acceptInTransaction() {
        const id = yield* random.uuidV7().pipe(Effect.orDie);
        const accountId = yield* random.uuidV7().pipe(Effect.orDie);

        const password = yield* Effect.promise(
          // oxlint-disable-next-line typescript/promise-function-async -- Better Auth's password hash returns a Promise.
          () => hashPassword(acceptance.password)
        );

        return yield* Effect.gen(function* writeAccount() {
          const [claimed] = yield* db
            .update(invitations)
            .set({ acceptedAt: acceptance.at, personId: id })
            .where(pending(acceptance.tokenSha256, acceptance.at))
            .returning({ role: invitations.role });

          if (claimed === undefined) {
            return yield* new InvitationNotFound({ workspace });
          }

          const [existing] = yield* db
            .select({ id: people.id })
            .from(people)
            .where(eq(people.email, acceptance.email))
            .limit(1);

          if (existing !== undefined) {
            return yield* new EmailTaken({ email: acceptance.email });
          }

          const at = DateTime.toDateUtc(DateTime.makeUnsafe(acceptance.at));

          yield* db.insert(people).values({
            createdAt: at,
            email: acceptance.email,
            emailVerified: false,
            id,
            name: acceptance.name,
            role: claimed.role,
            updatedAt: at,
          });

          yield* db.insert(accounts).values({
            accountId: id,
            createdAt: at,
            id: accountId,
            password,
            providerId: "credential",
            updatedAt: at,
            userId: id,
          });

          return yield* toPerson({
            createdAt: at,
            email: acceptance.email,
            id,
            name: acceptance.name,
            role: claimed.role,
          });
        }).pipe(sql.withTransaction);
      });

    const remove = (id: PersonId) =>
      Effect.gen(function* removeInTransaction() {
        yield* db.delete(sessions).where(eq(sessions.userId, id));
        yield* db.delete(accounts).where(eq(accounts.userId, id));

        const removed = yield* db
          .delete(people)
          .where(eq(people.id, id))
          .returning({ id: people.id });

        return removed.length > 0;
      }).pipe(sql.withTransaction);

    const issueReset = (reset: NewPasswordReset) =>
      db
        .insert(passwordResets)
        .values({
          createdAt: reset.createdAt,
          expiresAt: reset.expiresAt,
          id: reset.id,
          personId: reset.personId,
          tokenSha256: reset.tokenSha256,
        })
        .pipe(Effect.asVoid);

    const resetPassword = (change: PasswordChange) =>
      Effect.gen(function* resetInTransaction() {
        const password = yield* Effect.promise(
          // oxlint-disable-next-line typescript/promise-function-async -- Better Auth's password hash returns a Promise.
          () => hashPassword(change.password)
        );

        return yield* Effect.gen(function* writePassword() {
          const [claimed] = yield* db
            .update(passwordResets)
            .set({ usedAt: change.at })
            .where(
              and(
                eq(passwordResets.tokenSha256, change.tokenSha256),
                isNull(passwordResets.usedAt),
                gt(passwordResets.expiresAt, change.at)
              )
            )
            .returning({ personId: passwordResets.personId });

          const person =
            claimed === undefined
              ? Option.none()
              : yield* lookup(
                  yield* decodePersonId(claimed.personId).pipe(Effect.orDie)
                );

          if (claimed === undefined || Option.isNone(person)) {
            return yield* new PasswordResetNotFound({ workspace });
          }

          yield* db
            .update(accounts)
            .set({
              password,
              updatedAt: DateTime.toDateUtc(DateTime.makeUnsafe(change.at)),
            })
            .where(
              and(
                eq(accounts.userId, claimed.personId),
                eq(accounts.providerId, "credential")
              )
            );
          yield* db
            .delete(sessions)
            .where(eq(sessions.userId, claimed.personId));

          return person.value;
        }).pipe(sql.withTransaction);
      });

    const sessionOf = (headers: Headers) =>
      Effect.tryPromise({
        catch: (cause) =>
          new AuthFailed({ cause, operation: "read a session" }),
        // oxlint-disable-next-line typescript/promise-function-async -- Better Auth's session lookup returns a Promise.
        try: () => auth.api.getSession({ headers }),
      }).pipe(
        Effect.flatMap((session) =>
          session === null
            ? Effect.succeedNone
            : decodePersonId(session.user.id).pipe(
                Effect.orDie,
                Effect.flatMap(lookup)
              )
        )
      );

    return {
      accept,
      count: countPeople,
      invite,
      issueReset,
      list,
      lookup,
      pendingInvitation,
      remove,
      resetPassword,
      sessionOf,
      withdrawSetupInvitations,
    } as const;
  }
);

export class PeopleStore extends Context.Service<
  PeopleStore,
  Effect.Success<ReturnType<typeof buildPeopleStore>>
>()("@fonoteka/vault/PeopleStore") {
  static readonly build = buildPeopleStore;
}
