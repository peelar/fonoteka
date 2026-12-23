import { NodeHttpServer } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { Approval } from "@fonoteka/capability";
import {
  captureNote,
  ensureSetupInvitation,
  IdempotencyKeySchema,
  invitePerson,
  issueDeviceToken,
  People,
  Vault,
} from "@fonoteka/core";
import type { Role } from "@fonoteka/core";
import {
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Option,
  Schema,
} from "effect";
import {
  HttpClient,
  HttpClientRequest,
  HttpRouter,
  HttpServer,
} from "effect/http";
import type { HttpClientResponse } from "effect/http";

import { nodePlatform } from "../src/node-platform.js";
import { DEFAULT_WORKSPACE, selfHostLayer } from "../src/self-host.js";
import { routes } from "../src/surfaces.js";
import { testAuth } from "./fixtures.js";

const PASSWORD = "correct horse battery";

const wav = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0]);

const app = Layer.unwrap(
  Effect.gen(function* foundations() {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* fs.makeTempDirectoryScoped();

    const selfHost = selfHostLayer({
      authSecret: testAuth.secret,
      directory,
      workspace: DEFAULT_WORKSPACE,
    });

    return HttpRouter.serve(routes, {
      disableListenLog: true,
      disableLogger: true,
    }).pipe(
      Layer.provideMerge(NodeHttpServer.layerTest),
      Layer.provideMerge(selfHost),
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({})))
    );
  })
).pipe(Layer.provideMerge(nodePlatform));

const originOf = Effect.gen(function* originOf() {
  const server = yield* HttpServer.HttpServer;
  const address = new URL(HttpServer.formatAddress(server.address));

  address.hostname = "127.0.0.1";

  return address.origin;
});

const Tagged = Schema.Struct({ _tag: Schema.String });

const tagOf = (response: HttpClientResponse.HttpClientResponse) =>
  response.json.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Tagged)),
    Effect.map(({ _tag }) => _tag)
  );

const guestReads = (token: string) =>
  HttpClient.execute(HttpClientRequest.get(`/browser/shared/notes/${token}`));

const Invitation = Schema.Struct({ path: Schema.String, token: Schema.String });

const Listing = Schema.Struct({
  notes: Schema.Array(
    Schema.Struct({ id: Schema.String, ownerId: Schema.NullOr(Schema.String) })
  ),
});

const Person = Schema.Struct({ id: Schema.String, role: Schema.String });

const send = (
  request: HttpClientRequest.HttpClientRequest,
  options: { readonly cookie?: string; readonly origin?: string } = {}
) => {
  const withCookie =
    options.cookie === undefined
      ? request
      : HttpClientRequest.setHeader(request, "cookie", options.cookie);

  return HttpClient.execute(
    options.origin === undefined
      ? withCookie
      : HttpClientRequest.setHeader(withCookie, "origin", options.origin)
  );
};

const acceptOverHttp = Effect.fn("acceptOverHttp")(function* acceptOverHttp(
  token: string,
  email: string
) {
  const origin = yield* originOf;

  return yield* send(
    HttpClientRequest.post("/browser/welcome/invitations/accept").pipe(
      HttpClientRequest.bodyJsonUnsafe({
        email,
        name: email.split("@")[0],
        password: PASSWORD,
        token,
      })
    ),
    { origin }
  );
});

const describeOverHttp = Effect.fn("describeOverHttp")(
  function* describeOverHttp(token: string) {
    const origin = yield* originOf;

    return yield* send(
      HttpClientRequest.post("/browser/welcome/invitations/describe").pipe(
        HttpClientRequest.bodyJsonUnsafe({ token })
      ),
      { origin }
    );
  }
);

const Described = Schema.Struct({
  email: Schema.NullOr(Schema.String),
  firstAccount: Schema.Boolean,
  inviterName: Schema.NullOr(Schema.String),
});

const clients = { issued: 0 };

const nextClient = () => {
  clients.issued += 1;

  return `10.0.${Math.floor(clients.issued / 256)}.${clients.issued % 256}`;
};

const signIn = Effect.fn("signIn")(function* signIn(email: string) {
  const origin = yield* originOf;
  const client = nextClient();

  const response = yield* send(
    HttpClientRequest.post("/api/auth/sign-in/email").pipe(
      HttpClientRequest.setHeader("x-forwarded-for", client),
      HttpClientRequest.bodyJsonUnsafe({ email, password: PASSWORD })
    ),
    { origin }
  );

  expect(response.status).toBe(200);

  return (response.headers["set-cookie"] ?? "")
    .split(/,(?=\s*[^\s;=]+=)/u)
    .map((cookie) => cookie.split(";")[0]?.trim() ?? "")
    .join("; ");
});

const join = Effect.fn("join")(function* join(role: Role, email: string) {
  const { token } = yield* invitePerson
    .handler({ email, role })
    .pipe(Effect.provide(Approval.allowAll));

  const accepted = yield* acceptOverHttp(token, email);

  const person = yield* Schema.decodeUnknownEffect(Person)(
    yield* accepted.json
  );

  return { cookie: yield* signIn(email), id: person.id };
});

const browserUpload = (key: string, visibility?: string) =>
  HttpClientRequest.post(
    `/browser/notes?idempotencyKey=${key}&contentType=audio%2Fwav&recordedAt=1760000000000${
      visibility === undefined ? "" : `&visibility=${visibility}`
    }`
  ).pipe(HttpClientRequest.bodyUint8Array(wav, "audio/wav"));

const listOver = (cookie: string) =>
  originOf.pipe(
    Effect.flatMap((origin) =>
      send(
        HttpClientRequest.post("/browser/listNotes").pipe(
          HttpClientRequest.bodyJsonUnsafe({ limit: 10 })
        ),
        { cookie, origin }
      )
    ),
    Effect.flatMap((response) => response.json),
    Effect.flatMap(Schema.decodeUnknownEffect(Listing)),
    Effect.map(({ notes }) => notes.map((note) => note.id))
  );

const KEYS = [
  "6f1e7c3d-8a4b-4c2d-9e4f-5a6b0199a3b2",
  "0b8f0f5e-3d1e-4f6a-9c2b-7a1d2e3f4a5b",
];

const capturedId = (response: HttpClientResponse.HttpClientResponse) =>
  response.json.pipe(
    Effect.flatMap(
      Schema.decodeUnknownEffect(
        Schema.Struct({ note: Schema.Struct({ id: Schema.String }) })
      )
    ),
    Effect.map(({ note }) => note.id)
  );

describe("browser sessions", () => {
  it.effect(
    "keep person captures private by default and share them on choice",
    () =>
      Effect.gen(function* sharing() {
        const origin = yield* originOf;
        const admin = yield* join("admin", "ada@example.com");
        const member = yield* join("member", "grace@example.com");

        const shared = yield* capturedId(
          yield* send(browserUpload(KEYS[0] ?? "", "workspace"), {
            cookie: member.cookie,
            origin,
          })
        );

        const secret = yield* capturedId(
          yield* send(browserUpload(KEYS[1] ?? ""), {
            cookie: member.cookie,
            origin,
          })
        );

        expect((yield* listOver(member.cookie)).toSorted()).toEqual(
          [shared, secret].toSorted()
        );
        expect(yield* listOver(admin.cookie)).toEqual([shared]);

        const peek = yield* send(
          HttpClientRequest.get(`/browser/notes/${secret}`),
          { cookie: admin.cookie }
        );

        expect(
          (yield* Schema.decodeUnknownEffect(Tagged)(yield* peek.json))._tag
        ).toBe("NoteNotFound");

        const setVisibility = (
          cookie: string,
          noteId: string,
          visibility: string
        ) =>
          send(
            HttpClientRequest.put(`/browser/notes/${noteId}/visibility`).pipe(
              HttpClientRequest.bodyJsonUnsafe({ visibility })
            ),
            { cookie, origin }
          );

        expect(
          (yield* setVisibility(admin.cookie, shared, "private")).status
        ).toBe(422);

        const removal = yield* send(
          HttpClientRequest.make("DELETE")(`/browser/notes/${secret}`),
          { cookie: admin.cookie, origin }
        );

        expect(yield* removal.json).toEqual({ deleted: false });
        expect(yield* listOver(member.cookie)).toContain(secret);

        const editTranscript = (cookie: string, noteId: string) =>
          send(
            HttpClientRequest.put(`/browser/notes/${noteId}/transcript`).pipe(
              HttpClientRequest.bodyJsonUnsafe({ text: " Nie pamiętał Ezry. " })
            ),
            { cookie, origin }
          );

        expect((yield* editTranscript(admin.cookie, shared)).status).toBe(422);
        expect(
          (yield* send(
            HttpClientRequest.post(`/browser/notes/${shared}/reprocess`).pipe(
              HttpClientRequest.bodyJsonUnsafe({})
            ),
            { cookie: admin.cookie, origin }
          )).status
        ).toBe(422);

        const corrected = yield* editTranscript(member.cookie, shared);

        expect(corrected.status).toBe(200);
        expect(
          (yield* Schema.decodeUnknownEffect(
            Schema.Struct({ transcript: Schema.NullOr(Schema.String) })
          )(yield* corrected.json)).transcript
        ).toBe("Nie pamiętał Ezry.");

        const published = yield* setVisibility(
          member.cookie,
          secret,
          "workspace"
        );

        expect(published.status).toBe(200);
        expect((yield* listOver(admin.cookie)).toSorted()).toEqual(
          [shared, secret].toSorted()
        );
        expect(
          (yield* send(HttpClientRequest.get(`/browser/notes/${shared}`)))
            .status
        ).toBe(401);
      }).pipe(Effect.provide(app))
  );

  it.effect(
    "keep an ownerless device note visible to the admin who makes it private",
    () =>
      Effect.gen(function* claimUnownedNote() {
        const origin = yield* originOf;
        const admin = yield* join("admin", "ada@example.com");
        const member = yield* join("member", "grace@example.com");

        const { token } = yield* issueDeviceToken
          .handler({ name: "esp32" })
          .pipe(Effect.provide(Approval.allowAll));

        const captured = yield* HttpClient.execute(
          HttpClientRequest.post(
            `/notes?idempotencyKey=${KEYS[0] ?? ""}&contentType=audio%2Fwav&recordedAt=1760000000000`
          ).pipe(
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.bodyUint8Array(wav, "audio/wav")
          )
        );

        const { note } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            note: Schema.Struct({
              id: Schema.String,
              ownerId: Schema.NullOr(Schema.String),
              visibility: Schema.String,
            }),
          })
        )(yield* captured.json);

        expect(note.ownerId).toBeNull();
        expect(note.visibility).toBe("workspace");

        const privatized = yield* send(
          HttpClientRequest.put(`/browser/notes/${note.id}/visibility`).pipe(
            HttpClientRequest.bodyJsonUnsafe({ visibility: "private" })
          ),
          { cookie: admin.cookie, origin }
        );

        expect(privatized.status).toBe(200);

        const updated = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            id: Schema.String,
            ownerId: Schema.NullOr(Schema.String),
            visibility: Schema.String,
          })
        )(yield* privatized.json);

        expect(updated.ownerId).toBe(admin.id);
        expect(updated.visibility).toBe("private");

        expect(
          (yield* send(HttpClientRequest.get(`/browser/notes/${note.id}`), {
            cookie: admin.cookie,
          })).status
        ).toBe(200);
        expect(yield* listOver(admin.cookie)).toEqual([note.id]);

        expect(
          (yield* send(HttpClientRequest.get(`/browser/notes/${note.id}`), {
            cookie: member.cookie,
          })).status
        ).toBe(422);
        expect(yield* listOver(member.cookie)).toEqual([]);

        const reshared = yield* send(
          HttpClientRequest.put(`/browser/notes/${note.id}/visibility`).pipe(
            HttpClientRequest.bodyJsonUnsafe({ visibility: "workspace" })
          ),
          { cookie: admin.cookie, origin }
        );

        expect(reshared.status).toBe(200);
        expect(yield* listOver(member.cookie)).toEqual([note.id]);
      }).pipe(Effect.provide(app))
  );

  it.effect("reset a forgotten password with an admin's one-time link", () =>
    Effect.gen(function* passwordReset() {
      const origin = yield* originOf;
      const admin = yield* join("admin", "ada@example.com");
      const member = yield* join("member", "grace@example.com");

      const issued = yield* send(
        HttpClientRequest.post(
          `/browser/admin/people/${member.id}/password-reset`
        ).pipe(HttpClientRequest.bodyJsonUnsafe({})),
        { cookie: admin.cookie, origin }
      );

      const link = yield* Schema.decodeUnknownEffect(Invitation)(
        yield* issued.json
      );

      expect(link.path).toBe(`/#/reset/${link.token}`);

      const reset = yield* send(
        HttpClientRequest.post("/browser/welcome/password-resets/accept").pipe(
          HttpClientRequest.bodyJsonUnsafe({
            password: "a brand new passphrase",
            token: link.token,
          })
        ),
        { origin }
      );

      expect(reset.status).toBe(200);
      expect(
        (yield* send(HttpClientRequest.get("/browser/devices"), {
          cookie: member.cookie,
        })).status
      ).toBe(401);
      expect(
        (yield* send(
          HttpClientRequest.post(
            `/browser/admin/people/${admin.id}/password-reset`
          ).pipe(HttpClientRequest.bodyJsonUnsafe({})),
          { cookie: member.cookie, origin }
        )).status
      ).toBe(403);
    }).pipe(Effect.provide(app))
  );

  it.effect("accept browser writes only from the app's origin", () =>
    Effect.gen(function* origins() {
      const origin = yield* originOf;
      const admin = yield* join("admin", "ada@example.com");
      const upload = browserUpload(KEYS[0] ?? "");

      expect((yield* send(upload, { cookie: admin.cookie })).status).toBe(401);
      expect(
        (yield* send(upload, {
          cookie: admin.cookie,
          origin: "https://untrusted.example",
        })).status
      ).toBe(401);
      expect((yield* send(upload, { origin })).status).toBe(401);

      const first = yield* send(upload, { cookie: admin.cookie, origin });
      const replay = yield* send(upload, { cookie: admin.cookie, origin });

      expect(first.status).toBe(200);
      expect(
        (yield* Schema.decodeUnknownEffect(
          Schema.Struct({ duplicate: Schema.Boolean })
        )(yield* replay.json)).duplicate
      ).toBe(true);
    }).pipe(Effect.provide(app))
  );

  it.effect(
    "let a member register a device whose captures they own, and stop it when they are removed",
    () =>
      Effect.gen(function* devices() {
        const origin = yield* originOf;
        const admin = yield* join("admin", "ada@example.com");
        const member = yield* join("member", "grace@example.com");

        const issued = yield* send(
          HttpClientRequest.post("/browser/devices").pipe(
            HttpClientRequest.bodyJsonUnsafe({ name: "Grace's phone" })
          ),
          { cookie: member.cookie, origin }
        );

        const { token } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({ token: Schema.String })
        )(yield* issued.json);

        const captured = yield* HttpClient.execute(
          HttpClientRequest.post(
            `/notes?idempotencyKey=${KEYS[0] ?? ""}&contentType=audio%2Fwav&recordedAt=1760000000000&visibility=workspace`
          ).pipe(
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.bodyUint8Array(wav, "audio/wav")
          )
        );

        const { note } = yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            note: Schema.Struct({
              id: Schema.String,
              ownerId: Schema.NullOr(Schema.String),
            }),
          })
        )(yield* captured.json);

        expect(note.ownerId).toBe(member.id);
        expect(yield* listOver(member.cookie)).toEqual([note.id]);

        const adminDevices = yield* send(
          HttpClientRequest.get("/browser/devices"),
          {
            cookie: admin.cookie,
          }
        );

        expect(JSON.stringify(yield* adminDevices.json)).toContain(
          "Grace's phone"
        );

        const removed = yield* send(
          HttpClientRequest.make("DELETE")(
            `/browser/admin/people/${member.id}`
          ),
          { cookie: admin.cookie, origin }
        );

        expect(yield* removed.json).toEqual({ removed: true });
        expect(
          (yield* send(HttpClientRequest.get("/browser/devices"), {
            cookie: member.cookie,
          })).status
        ).toBe(401);
        expect(
          (yield* HttpClient.execute(
            HttpClientRequest.get(`/notes/${note.id}`).pipe(
              HttpClientRequest.bearerToken(token)
            )
          )).status
        ).toBe(401);
        expect(yield* listOver(admin.cookie)).toEqual([note.id]);
      }).pipe(Effect.provide(app))
  );

  it.effect("let only admins manage people", () =>
    Effect.gen(function* people() {
      const origin = yield* originOf;
      const admin = yield* join("admin", "ada@example.com");
      const member = yield* join("member", "grace@example.com");

      const forbidden = yield* send(
        HttpClientRequest.get("/browser/admin/people"),
        { cookie: member.cookie }
      );

      expect(forbidden.status).toBe(403);
      expect(
        (yield* send(
          HttpClientRequest.post("/browser/admin/invitations").pipe(
            HttpClientRequest.bodyJsonUnsafe({ role: "admin" })
          ),
          { cookie: member.cookie, origin }
        )).status
      ).toBe(403);

      const listing = yield* send(
        HttpClientRequest.get("/browser/admin/people"),
        { cookie: admin.cookie }
      );

      expect(JSON.stringify(yield* listing.json)).toContain(
        "grace@example.com"
      );

      const invited = yield* send(
        HttpClientRequest.post("/browser/admin/invitations").pipe(
          HttpClientRequest.bodyJsonUnsafe({ role: "member" })
        ),
        { cookie: admin.cookie, origin }
      );

      const invitation = yield* Schema.decodeUnknownEffect(Invitation)(
        yield* invited.json
      );

      expect(invitation.path).toBe(`/#/invite/${invitation.token}`);

      const description = yield* describeOverHttp(invitation.token);
      expect(yield* description.json).toEqual({
        email: null,
        firstAccount: false,
        inviterName: "ada",
      });

      const self = yield* send(
        HttpClientRequest.make("DELETE")(`/browser/admin/people/${admin.id}`),
        { cookie: admin.cookie, origin }
      );

      expect(
        (yield* Schema.decodeUnknownEffect(Tagged)(yield* self.json))._tag
      ).toBe("CannotRemoveYourself");
    }).pipe(Effect.provide(app))
  );

  it.effect("names the sole admin on an operator invitation", () =>
    Effect.gen(function* operatorInvitation() {
      yield* join("admin", "ada@example.com");

      const { token } = yield* invitePerson
        .handler({ role: "member" })
        .pipe(Effect.provide(Approval.allowAll));

      const described = yield* describeOverHttp(token);
      expect(yield* described.json).toEqual({
        email: null,
        firstAccount: false,
        inviterName: "ada",
      });
    }).pipe(Effect.provide(app))
  );

  it.effect("use an invitation link once, for its invited address", () =>
    Effect.gen(function* invitations() {
      const { token } = yield* invitePerson
        .handler({ email: "ada@example.com", role: "member" })
        .pipe(Effect.provide(Approval.allowAll));

      const described = yield* describeOverHttp(token);
      const wrong = yield* acceptOverHttp(token, "eve@example.com");
      const first = yield* acceptOverHttp(token, "ada@example.com");
      const again = yield* acceptOverHttp(token, "ada@example.com");
      const used = yield* describeOverHttp(token);

      const next = yield* invitePerson
        .handler({ role: "member" })
        .pipe(Effect.provide(Approval.allowAll));

      const nextDescribed = yield* describeOverHttp(next.token);

      expect(
        yield* Schema.decodeUnknownEffect(Described)(yield* described.json)
      ).toEqual({
        email: "ada@example.com",
        firstAccount: true,
        inviterName: null,
      });
      expect(
        yield* Schema.decodeUnknownEffect(Described)(yield* nextDescribed.json)
      ).toEqual({ email: null, firstAccount: false, inviterName: null });
      expect(
        (yield* Schema.decodeUnknownEffect(Tagged)(yield* used.json))._tag
      ).toBe("InvitationNotFound");

      expect(
        (yield* Schema.decodeUnknownEffect(Tagged)(yield* wrong.json))._tag
      ).toBe("InvitationEmailMismatch");
      expect(first.status).toBe(200);
      expect(
        (yield* Schema.decodeUnknownEffect(Tagged)(yield* again.json))._tag
      ).toBe("InvitationNotFound");
    }).pipe(Effect.provide(app))
  );

  it.effect(
    "offer a setup invitation for the first admin until someone accepts it",
    () =>
      Effect.gen(function* setup() {
        const first = yield* ensureSetupInvitation(DEFAULT_WORKSPACE);
        const replaced = yield* ensureSetupInvitation(DEFAULT_WORKSPACE);

        expect(Option.isSome(first)).toBe(true);

        const described = yield* describeOverHttp(
          Option.getOrThrow(replaced).token
        );

        expect(
          yield* Schema.decodeUnknownEffect(Described)(yield* described.json)
        ).toEqual({ email: null, firstAccount: true, inviterName: null });

        const stale = yield* acceptOverHttp(
          Option.getOrThrow(first).token,
          "ada@example.com"
        );

        expect(stale.status).toBe(422);

        const accepted = yield* acceptOverHttp(
          Option.getOrThrow(replaced).token,
          "ada@example.com"
        );

        expect(
          (yield* Schema.decodeUnknownEffect(Person)(yield* accepted.json)).role
        ).toBe("admin");
        expect(
          Option.isNone(yield* ensureSetupInvitation(DEFAULT_WORKSPACE))
        ).toBe(true);
      }).pipe(Effect.provide(app))
  );

  it.effect(
    "let a note's author share it by link with someone who has no account, until they change who can hear it",
    () =>
      Effect.gen(function* shareLinks() {
        const origin = yield* originOf;
        const admin = yield* join("admin", "ada@example.com");
        const member = yield* join("member", "grace@example.com");

        const secret = yield* capturedId(
          yield* send(browserUpload(KEYS[0] ?? ""), {
            cookie: member.cookie,
            origin,
          })
        );

        const shareOver = (cookie: string) =>
          send(
            HttpClientRequest.post(`/browser/notes/${secret}/share-link`).pipe(
              HttpClientRequest.bodyJsonUnsafe({})
            ),
            { cookie, origin }
          );

        expect((yield* shareOver(admin.cookie)).status).toBe(422);

        const Link = Schema.Struct({
          note: Schema.Struct({
            sharedByLink: Schema.Boolean,
            visibility: Schema.String,
          }),
          path: Schema.String,
          token: Schema.String,
        });

        const first = yield* Schema.decodeUnknownEffect(Link)(
          yield* (yield* shareOver(member.cookie)).json
        );

        expect(first.note).toEqual({
          sharedByLink: true,
          visibility: "workspace",
        });
        expect(first.path).toBe(`/#/s/${first.token}`);
        expect(yield* listOver(admin.cookie)).toEqual([secret]);

        const opened = yield* guestReads(first.token);

        expect(opened.status).toBe(200);
        expect(
          Object.keys(
            yield* Schema.decodeUnknownEffect(
              Schema.Record(Schema.String, Schema.Unknown)
            )(yield* opened.json)
          ).toSorted()
        ).toEqual([
          "durationMs",
          "recordedAt",
          "recordedBy",
          "state",
          "summary",
          "title",
          "transcript",
        ]);

        const audio = yield* HttpClient.execute(
          HttpClientRequest.get(`/browser/shared/notes/${first.token}/audio`)
        );

        expect(new Uint8Array(yield* audio.arrayBuffer)).toEqual(wav);

        expect(yield* tagOf(yield* guestReads("0".repeat(64)))).toBe(
          "ShareLinkNotFound"
        );

        const second = yield* Schema.decodeUnknownEffect(Link)(
          yield* (yield* shareOver(member.cookie)).json
        );

        expect(yield* tagOf(yield* guestReads(first.token))).toBe(
          "ShareLinkNotFound"
        );
        expect((yield* guestReads(second.token)).status).toBe(200);

        yield* send(
          HttpClientRequest.put(`/browser/notes/${secret}/visibility`).pipe(
            HttpClientRequest.bodyJsonUnsafe({ visibility: "workspace" })
          ),
          { cookie: member.cookie, origin }
        );

        expect(yield* tagOf(yield* guestReads(second.token))).toBe(
          "ShareLinkNotFound"
        );
        expect(
          (yield* HttpClient.execute(
            HttpClientRequest.get(`/browser/shared/notes/${second.token}/audio`)
          )).status
        ).not.toBe(200);
        expect(yield* listOver(admin.cookie)).toEqual([secret]);
      }).pipe(Effect.provide(app))
  );

  it.effect("never let a device share a note by link", () =>
    Effect.gen(function* devicesCannotShare() {
      const { token } = yield* issueDeviceToken
        .handler({ name: "dictaphone" })
        .pipe(Effect.provide(Approval.allowAll));

      const { note } = yield* captureNote.handler({
        audio: wav,
        contentType: "audio/wav",
        idempotencyKey: yield* Schema.decodeEffect(IdempotencyKeySchema)(
          KEYS[0] ?? ""
        ),
        recordedAt: 1_760_000_000_000,
      });

      const attempt = yield* HttpClient.execute(
        HttpClientRequest.post(`/notes/${note.id}/share-link`).pipe(
          HttpClientRequest.bearerToken(token)
        )
      );

      const still = yield* HttpClient.execute(
        HttpClientRequest.get(`/notes/${note.id}`).pipe(
          HttpClientRequest.bearerToken(token)
        )
      );

      expect(attempt.status).toBe(404);
      expect(
        (yield* Schema.decodeUnknownEffect(
          Schema.Struct({ sharedByLink: Schema.Boolean })
        )(yield* still.json)).sharedByLink
      ).toBe(false);
    }).pipe(Effect.provide(app))
  );

  it.effect("never offer deletion to devices", () =>
    Effect.gen(function* devicesCannotDelete() {
      const { token } = yield* issueDeviceToken
        .handler({ name: "dictaphone" })
        .pipe(Effect.provide(Approval.allowAll));

      const { note } = yield* captureNote.handler({
        audio: wav,
        contentType: "audio/wav",
        idempotencyKey: yield* Schema.decodeEffect(IdempotencyKeySchema)(
          KEYS[0] ?? ""
        ),
        recordedAt: 1_760_000_000_000,
      });

      const attempt = yield* HttpClient.execute(
        HttpClientRequest.make("DELETE")(`/notes/${note.id}`).pipe(
          HttpClientRequest.bearerToken(token)
        )
      );

      const still = yield* HttpClient.execute(
        HttpClientRequest.get(`/notes/${note.id}`).pipe(
          HttpClientRequest.bearerToken(token)
        )
      );

      expect(attempt.status).toBe(404);
      expect(still.status).toBe(200);
    }).pipe(Effect.provide(app))
  );

  it.effect("let only admins save the workspace tags, and never devices", () =>
    Effect.gen(function* tags() {
      const origin = yield* originOf;
      const admin = yield* join("admin", "ada@example.com");
      const member = yield* join("member", "grace@example.com");

      const save = (cookie: string, names: readonly string[]) =>
        send(
          HttpClientRequest.put("/browser/admin/taxonomy").pipe(
            HttpClientRequest.bodyJsonUnsafe({
              tags: names.map((name) => ({ description: name, name })),
            })
          ),
          { cookie, origin }
        );

      expect((yield* save(member.cookie, ["Family"])).status).toBe(403);

      const saved = yield* save(admin.cookie, ["Family", "Walks"]);

      expect(saved.status).toBe(200);

      const listed = yield* send(HttpClientRequest.get("/browser/taxonomy"), {
        cookie: member.cookie,
      });

      expect(
        (yield* Schema.decodeUnknownEffect(
          Schema.Struct({
            tags: Schema.Array(Schema.Struct({ tag: Schema.String })),
          })
        )(yield* listed.json)).tags.map((entry) => entry.tag)
      ).toEqual(["family", "walks"]);

      const { token } = yield* issueDeviceToken
        .handler({ name: "dictaphone" })
        .pipe(Effect.provide(Approval.allowAll));

      const device = yield* HttpClient.execute(
        HttpClientRequest.put("/taxonomy").pipe(
          HttpClientRequest.bearerToken(token),
          HttpClientRequest.bodyJsonUnsafe({ tags: [] })
        )
      );

      expect(device.status).toBe(404);
    }).pipe(Effect.provide(app))
  );

  it.effect(
    "let only admins act on suggested tags, by names with accents",
    () =>
      Effect.gen(function* suggestedTags() {
        const origin = yield* originOf;
        const admin = yield* join("admin", "ada@example.com");
        const member = yield* join("member", "grace@example.com");
        const vault = yield* Vault;

        const { note } = yield* captureNote.handler({
          audio: wav,
          contentType: "audio/wav",
          idempotencyKey: IdempotencyKeySchema.make(
            "6f1e7c3d-8a4b-4c2d-9e4f-5a6b0199a3b2"
          ),
          recordedAt: 1_760_000_000_000,
        });

        const people = yield* People.use((store) =>
          store.list(DEFAULT_WORKSPACE, 10)
        );

        const ada = Option.fromUndefinedOr(
          people.find(({ role }) => role === "admin")?.id
        );

        yield* vault.finishTagScan(DEFAULT_WORKSPACE, ada, {
          at: 1000,
          model: "fake-suggester",
          noteCount: 9,
          suggestions: ["Podróże", "Zakupy"].map((name) => ({
            description: name,
            name,
            noteIds: [note.id],
            tag: name.toLowerCase(),
          })),
        });

        const path = "/browser/admin/tag-suggestions";

        const accept = (cookie: string) =>
          send(
            HttpClientRequest.post(
              `${path}/${encodeURIComponent("podróże")}/accept`
            ).pipe(HttpClientRequest.bodyJsonUnsafe({})),
            { cookie, origin }
          );

        const suggestedTo = (cookie: string) =>
          send(HttpClientRequest.get(path), { cookie, origin });

        expect((yield* suggestedTo(member.cookie)).status).toBe(403);
        expect((yield* accept(member.cookie)).status).toBe(403);

        const accepted = yield* accept(admin.cookie);

        expect(accepted.status).toBe(200);
        expect(yield* accepted.json).toMatchObject({
          filed: 1,
          tag: { name: "Podróże", tag: "podróże" },
        });
        expect(yield* tagOf(yield* accept(admin.cookie))).toBe(
          "TagSuggestionNotFound"
        );

        const dismissed = yield* send(
          HttpClientRequest.delete(`${path}/zakupy`),
          { cookie: admin.cookie, origin }
        );

        expect(yield* dismissed.json).toEqual({ dismissed: true });
        expect(yield* (yield* suggestedTo(admin.cookie)).json).toMatchObject({
          model: null,
          suggestions: [],
        });
      }).pipe(Effect.provide(app))
  );

  it.effect(
    "let only admins read and save the dictionary, and never devices",
    () =>
      Effect.gen(function* dictionary() {
        const origin = yield* originOf;
        const admin = yield* join("admin", "ada@example.com");
        const member = yield* join("member", "grace@example.com");

        const save = (cookie: string, terms: readonly string[]) =>
          send(
            HttpClientRequest.put("/browser/admin/dictionary").pipe(
              HttpClientRequest.bodyJsonUnsafe({ terms })
            ),
            { cookie, origin }
          );

        const read = (cookie: string) =>
          send(HttpClientRequest.get("/browser/admin/dictionary"), {
            cookie,
            origin,
          });

        expect((yield* save(member.cookie, ["Ignaś"])).status).toBe(403);
        expect((yield* read(member.cookie)).status).toBe(403);
        expect((yield* save(admin.cookie, ["Ignaś", "Ignaś"])).status).toBe(
          400
        );

        const saved = yield* save(admin.cookie, [" Ignaś ", "Pilarczyk"]);

        expect(saved.status).toBe(200);

        const listed = yield* read(admin.cookie);

        expect(
          yield* Schema.decodeUnknownEffect(
            Schema.Struct({ terms: Schema.Array(Schema.String) })
          )(yield* listed.json)
        ).toEqual({ terms: ["Ignaś", "Pilarczyk"] });

        const { token } = yield* issueDeviceToken
          .handler({ name: "dictaphone" })
          .pipe(Effect.provide(Approval.allowAll));

        const device = yield* HttpClient.execute(
          HttpClientRequest.put("/dictionary").pipe(
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.bodyJsonUnsafe({ terms: [] })
          )
        );

        expect(device.status).toBe(404);
      }).pipe(Effect.provide(app))
  );

  it.effect("let only admins read and change workspace settings", () =>
    Effect.gen(function* settings() {
      const origin = yield* originOf;
      const admin = yield* join("admin", "ada@example.com");
      const member = yield* join("member", "grace@example.com");

      const read = (cookie: string) =>
        send(HttpClientRequest.get("/browser/admin/settings"), {
          cookie,
          origin,
        });

      const save = (cookie: string, correctTranscripts: boolean) =>
        send(
          HttpClientRequest.put("/browser/admin/settings").pipe(
            HttpClientRequest.bodyJsonUnsafe({ correctTranscripts })
          ),
          { cookie, origin }
        );

      expect((yield* read(member.cookie)).status).toBe(403);
      expect((yield* save(member.cookie, false)).status).toBe(403);
      expect(yield* (yield* read(admin.cookie)).json).toEqual({
        correctTranscripts: true,
        correctorModel: null,
      });
      expect(yield* (yield* save(admin.cookie, false)).json).toEqual({
        correctTranscripts: false,
        correctorModel: null,
      });
    }).pipe(Effect.provide(app))
  );
});
