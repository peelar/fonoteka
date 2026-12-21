import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  InvitationIdSchema,
  People,
  sha256Hex,
  WorkspaceIdSchema,
} from "@fonoteka/core";
import type { Role } from "@fonoteka/core";
import { Effect, FileSystem, Layer, Option, Redacted, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import { localVaultLayer, WorkspaceAuth } from "../src/index.js";

const workspace = Schema.decodeSync(WorkspaceIdSchema)("primary");

const ORIGIN = "http://fonoteka.test";

const PASSWORD = "correct horse battery";

const NOW = 1_800_000_000_000;

const inTempVault = <A, E, R>(
  use: Effect.Effect<A, E, R | People | WorkspaceAuth>,
  baseUrl: Option.Option<string> = Option.some(ORIGIN)
) =>
  Effect.gen(function* provisionTempVault() {
    const fileSystem = yield* FileSystem.FileSystem;
    const directory = yield* fileSystem.makeTempDirectoryScoped();

    return yield* use.pipe(
      Effect.provide(
        localVaultLayer({
          auth: {
            baseUrl,
            secret: Redacted.make(
              "test-secret-that-is-long-enough-for-better-auth"
            ),
          },
          directory,
        })
      )
    );
  });

const invite = Effect.fn("invite")(function* invite(
  role: Role,
  options: { readonly email?: string; readonly expiresAt?: number } = {}
) {
  const people = yield* People;
  const random = yield* SecureRandom.SecureRandom;

  const id = yield* random
    .uuidV7()
    .pipe(Effect.flatMap(Schema.decodeEffect(InvitationIdSchema)));

  const token = (yield* random.uuidV4()).replaceAll("-", "").repeat(2);
  const tokenSha256 = yield* sha256Hex(new TextEncoder().encode(token));

  yield* people.invite(workspace, {
    createdAt: NOW - 1000,
    email: options.email ?? null,
    expiresAt: options.expiresAt ?? NOW + 60_000,
    id,
    invitedBy: null,
    role,
    tokenSha256,
  });

  return tokenSha256;
});

const accept = (tokenSha256: string, email: string, at = NOW) =>
  People.use((people) =>
    people.accept(workspace, {
      at,
      email,
      name: "Ada",
      password: PASSWORD,
      tokenSha256,
    })
  );

const signIn = (email: string, password: string, client: string) =>
  WorkspaceAuth.use((auth) =>
    auth.handle(
      workspace,
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        body: JSON.stringify({ email, password }),
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          "x-forwarded-for": client,
        },
        method: "POST",
      })
    )
  );

const signInFrom = (host: string, origin: string) =>
  WorkspaceAuth.use((auth) =>
    auth.handle(
      workspace,
      new Request(`http://${host}/api/auth/sign-in/email`, {
        body: JSON.stringify({
          email: "nobody@example.com",
          password: PASSWORD,
        }),
        headers: {
          "content-type": "application/json",
          cookie: "fonoteka.stale=1",
          host,
          origin,
          "x-forwarded-proto": "https",
        },
        method: "POST",
      })
    )
  );

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

it.layer(
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layerDigest,
    NodeCrypto.layerSecureRandom
  )
)("workspace people", (test) => {
  describe("invitations", () => {
    test.effect("create one account and cannot be replayed", () =>
      inTempVault(
        Effect.gen(function* replay() {
          const people = yield* People;
          const token = yield* invite("admin");
          const person = yield* accept(token, "ada@example.com");
          const again = yield* Effect.flip(accept(token, "eve@example.com"));

          expect(person.role).toBe("admin");
          expect(again._tag).toBe("InvitationNotFound");
          expect(yield* people.count(workspace)).toBe(1);
          expect(
            Option.isNone(
              yield* people.pendingInvitation(workspace, token, NOW)
            )
          ).toBe(true);
        })
      )
    );

    test.effect("refuse an expired invitation", () =>
      inTempVault(
        Effect.gen(function* expired() {
          const token = yield* invite("member", { expiresAt: NOW - 1 });
          const refused = yield* Effect.flip(accept(token, "ada@example.com"));

          expect(refused._tag).toBe("InvitationNotFound");
          expect(yield* People.use((people) => people.count(workspace))).toBe(
            0
          );
        })
      )
    );

    test.effect("refuse a taken email and leave the invitation usable", () =>
      inTempVault(
        Effect.gen(function* taken() {
          const people = yield* People;
          yield* accept(yield* invite("admin"), "ada@example.com");

          const second = yield* invite("member");
          const refused = yield* Effect.flip(accept(second, "ada@example.com"));

          const usable = yield* people.pendingInvitation(
            workspace,
            second,
            NOW
          );

          const member = yield* accept(second, "grace@example.com", NOW + 1);

          expect(refused._tag).toBe("EmailTaken");
          expect(Option.isSome(usable)).toBe(true);
          expect(member.role).toBe("member");
          expect(
            (yield* people.list(workspace, 10)).map((person) => person.email)
          ).toEqual(["ada@example.com", "grace@example.com"]);
        })
      )
    );
  });

  describe("sessions", () => {
    test.effect("sign in with the accepted password and name the person", () =>
      inTempVault(
        Effect.gen(function* session() {
          const people = yield* People;

          const person = yield* accept(
            yield* invite("admin"),
            "ada@example.com"
          );

          const wrong = yield* signIn(
            "ada@example.com",
            "not the password",
            "10.0.0.1"
          );

          const right = yield* signIn("ada@example.com", PASSWORD, "10.0.0.1");

          const anonymous = yield* people.sessionOf(workspace, new Headers());

          const signedIn = yield* people.sessionOf(
            workspace,
            new Headers({ cookie: cookieOf(right) })
          );

          expect(wrong.status).toBe(401);
          expect(right.status).toBe(200);
          expect(Option.isNone(anonymous)).toBe(true);
          expect(Option.getOrUndefined(signedIn)).toEqual(person);
        })
      )
    );

    test.effect("refuse public sign-up", () =>
      inTempVault(
        Effect.gen(function* signUp() {
          const response = yield* WorkspaceAuth.use((auth) =>
            auth.handle(
              workspace,
              new Request(`${ORIGIN}/api/auth/sign-up/email`, {
                body: JSON.stringify({
                  email: "eve@example.com",
                  name: "Eve",
                  password: PASSWORD,
                }),
                headers: {
                  "content-type": "application/json",
                  origin: ORIGIN,
                },
                method: "POST",
              })
            )
          );

          expect(response.ok).toBe(false);
          expect(yield* People.use((people) => people.count(workspace))).toBe(
            0
          );
        })
      )
    );

    test.effect(
      "replace the password once with a reset link and end old sessions",
      () =>
        inTempVault(
          Effect.gen(function* reset() {
            const people = yield* People;
            const random = yield* SecureRandom.SecureRandom;

            const person = yield* accept(
              yield* invite("member"),
              "ada@example.com"
            );

            const cookie = cookieOf(
              yield* signIn("ada@example.com", PASSWORD, "10.0.0.3")
            );

            const tokenSha256 = yield* sha256Hex(
              new TextEncoder().encode("reset-secret")
            );

            yield* people.issueReset(workspace, {
              createdAt: NOW - 1000,
              expiresAt: NOW + 60_000,
              id: yield* random
                .uuidV7()
                .pipe(Effect.flatMap(Schema.decodeEffect(InvitationIdSchema))),
              personId: person.id,
              tokenSha256,
            });

            const change = {
              at: NOW,
              password: "a brand new passphrase",
              tokenSha256,
            };

            const changed = yield* people.resetPassword(workspace, change);

            const replay = yield* Effect.flip(
              people.resetPassword(workspace, change)
            );

            const old = yield* people.sessionOf(
              workspace,
              new Headers({ cookie })
            );

            expect(changed.id).toBe(person.id);
            expect(replay._tag).toBe("PasswordResetNotFound");
            expect(Option.isNone(old)).toBe(true);
            expect(
              (yield* signIn("ada@example.com", PASSWORD, "10.0.0.4")).status
            ).toBe(401);
            expect(
              (yield* signIn(
                "ada@example.com",
                "a brand new passphrase",
                "10.0.0.5"
              )).status
            ).toBe(200);
          })
        )
    );

    test.effect("end every session of a removed person", () =>
      inTempVault(
        Effect.gen(function* removal() {
          const people = yield* People;

          const person = yield* accept(
            yield* invite("member"),
            "ada@example.com"
          );

          const cookie = cookieOf(
            yield* signIn("ada@example.com", PASSWORD, "10.0.0.2")
          );

          const removed = yield* people.remove(workspace, person.id);
          const again = yield* people.remove(workspace, person.id);

          const session = yield* people.sessionOf(
            workspace,
            new Headers({ cookie })
          );

          expect(removed).toBe(true);
          expect(again).toBe(false);
          expect(Option.isNone(session)).toBe(true);
          expect(
            (yield* signIn("ada@example.com", PASSWORD, "10.0.0.2")).status
          ).toBe(401);
        })
      )
    );
  });

  describe("without a canonical address", () => {
    test.effect(
      "accept sign-ins from every address the server is reached on",
      () =>
        inTempVault(
          Effect.gen(function* everyAddress() {
            const first = yield* signInFrom("a.test", "https://a.test");
            const second = yield* signInFrom("b.test", "https://b.test");

            expect(first.status).toBe(401);
            expect(second.status).toBe(401);
          }),
          Option.none()
        )
    );

    test.effect("refuse a sign-in sent from another site", () =>
      inTempVault(
        Effect.gen(function* crossSite() {
          const refused = yield* signInFrom("a.test", "https://evil.test");

          expect(refused.status).toBe(403);
        }),
        Option.none()
      )
    );
  });
});
