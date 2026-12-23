import { SqliteClient, SqliteMigrator } from "@effect/sql-sqlite-node";
import {
  EmailTaken,
  InvitationNotFound,
  PasswordResetNotFound,
  People,
  recordedCapture,
  Vault,
  VaultUnavailable,
} from "@fonoteka/core";
import type { WorkspaceId } from "@fonoteka/core";
import {
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  RcMap,
  Schema,
} from "effect";
import { Reactivity } from "effect/reactivity";
import { SqlClient } from "effect/sql";

import { AuthFailed } from "./auth-failed.js";
import { migrations } from "./migrations.js";
import { PeopleStore } from "./people-store.js";
import { WorkspaceStore } from "./store.js";
import { WorkspaceAuthInstance } from "./workspace-auth.js";
import type { AuthOptions } from "./workspace-auth.js";

export interface LocalVaultOptions {
  readonly auth: AuthOptions;
  readonly directory: string;
  readonly idleTimeToLive?: `${number} minutes` | undefined;
}

interface WorkspaceDatabase {
  readonly auth: WorkspaceAuthInstance["Service"];
  readonly people: PeopleStore["Service"];
  readonly store: WorkspaceStore["Service"];
}

const isEmailTaken = Schema.is(EmailTaken);

const isInvitationNotFound = Schema.is(InvitationNotFound);

const isResetNotFound = Schema.is(PasswordResetNotFound);

const unavailable =
  (workspace: WorkspaceId, operation: string) =>
  (cause: { readonly message: string }) =>
    new VaultUnavailable({ operation, reason: cause.message, workspace });

export const workspaceDatabasePath = (
  path: Path.Path,
  directory: string,
  workspace: WorkspaceId
) => path.join(directory, "workspaces", workspace, "vault.sqlite");

export class WorkspaceAuth extends Context.Service<
  WorkspaceAuth,
  {
    readonly handle: (
      workspace: WorkspaceId,
      request: Request
    ) => Effect.Effect<Response, VaultUnavailable>;
  }
>()("@fonoteka/vault/WorkspaceAuth") {}

export const localVaultLayer = (options: LocalVaultOptions) =>
  Layer.effectContext(
    Effect.gen(function* makeLocalVault() {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      const open = (workspace: WorkspaceId) =>
        Effect.gen(function* openWorkspace() {
          const filename = workspaceDatabasePath(
            path,
            options.directory,
            workspace
          );

          yield* fileSystem.makeDirectory(path.dirname(filename), {
            recursive: true,
          });
          const client = yield* SqliteClient.make({ filename });

          return yield* Effect.gen(function* prepareWorkspace() {
            yield* SqliteMigrator.run({ loader: migrations });

            const store = yield* WorkspaceStore.make;
            const auth = yield* WorkspaceAuthInstance.build(options.auth);

            const people = yield* PeopleStore.build(workspace).pipe(
              Effect.provideService(WorkspaceAuthInstance, auth)
            );

            return { auth, people, store } satisfies WorkspaceDatabase;
          }).pipe(
            Effect.provideService(SqlClient.SqlClient, client),
            Effect.provideService(SqliteClient.SqliteClient, client)
          );
        }).pipe(
          Effect.provide(Reactivity.layer),
          Effect.mapError(unavailable(workspace, "open"))
        );

      const databases = yield* RcMap.make({
        idleTimeToLive: options.idleTimeToLive ?? "5 minutes",
        lookup: open,
      });

      const withDatabase = <A, E extends { readonly message: string }>(
        workspace: WorkspaceId,
        operation: string,
        use: (database: WorkspaceDatabase) => Effect.Effect<A, E>
      ) =>
        RcMap.get(databases, workspace).pipe(
          Effect.flatMap((database) =>
            use(database).pipe(
              Effect.mapError(unavailable(workspace, operation))
            )
          ),
          Effect.scoped
        );

      const withStore = <A, E extends { readonly message: string }>(
        workspace: WorkspaceId,
        operation: string,
        use: (store: WorkspaceStore["Service"]) => Effect.Effect<A, E>
      ) => withDatabase(workspace, operation, ({ store }) => use(store));

      const vault = Vault.of({
        acceptTagSuggestion: (workspace, reader, tag) =>
          withStore(workspace, "accept a suggested tag", (store) =>
            store.acceptTagSuggestion(reader, tag)
          ),
        deleteNote: (workspace, id) =>
          withStore(workspace, "delete a note", (store) =>
            store.deleteNote(id)
          ),
        discardTranscriptEdit: (workspace, id) =>
          withStore(workspace, "discard a transcript edit", (store) =>
            store.discardTranscriptEdit(id)
          ),
        dismissTagSuggestion: (workspace, reader, tag) =>
          withStore(workspace, "dismiss a suggested tag", (store) =>
            store.dismissTagSuggestion(reader, tag)
          ),
        editTranscript: (workspace, id, edit) =>
          withStore(workspace, "save a transcript edit", (store) =>
            store.editTranscript(id, edit)
          ),
        failTagScan: (workspace, reader, scan) =>
          withStore(workspace, "record a failed tag scan", (store) =>
            store.failTagScan(reader, scan)
          ),
        findAudioKey: (workspace, id) =>
          withStore(workspace, "read an audio key", (store) =>
            store.findAudioKey(id)
          ),
        findByIdempotencyKey: (workspace, key) =>
          withStore(workspace, "find a capture", (store) =>
            store.findByKey(key)
          ),
        findDevice: (workspace, id) =>
          withStore(workspace, "read a device", (store) =>
            store.findDevice(id)
          ),
        findProvenance: (workspace, id) =>
          withStore(workspace, "read a note's provenance", (store) =>
            store.findProvenance(id)
          ),
        findSharedNote: (workspace, tokenSha256) =>
          withStore(workspace, "find a shared note", (store) =>
            store.findByShareToken(tokenSha256)
          ),
        findUnfinished: (workspace, limit) =>
          withStore(workspace, "list unfinished notes", (store) =>
            store.findUnfinished(limit)
          ),
        finishTagScan: (workspace, reader, scan) =>
          withStore(workspace, "save suggested tags", (store) =>
            store.finishTagScan(reader, scan)
          ),
        getDictionary: (workspace) =>
          withStore(workspace, "read the dictionary", (store) =>
            store.getDictionary()
          ),
        getNote: (workspace, id) =>
          withStore(workspace, "read a note", (store) => store.findById(id)),
        getSettings: (workspace) =>
          withStore(workspace, "read the settings", (store) =>
            store.getSettings()
          ),
        getTagSuggestions: (workspace, reader) =>
          withStore(workspace, "read suggested tags", (store) =>
            store.getTagSuggestions(reader)
          ),
        getTaxonomy: (workspace) =>
          withStore(workspace, "read the tags", (store) => store.getTaxonomy()),
        listDevices: (workspace, owner) =>
          withStore(workspace, "list devices", (store) =>
            store.listDevices(owner)
          ),
        listNotes: (workspace, limit, after, owner) =>
          withStore(workspace, "list notes", (store) =>
            store.listNotes(limit, after, owner)
          ),
        recordCapture: (workspace, capture) =>
          withStore(workspace, "record a capture", (store) =>
            store
              .recordCapture(capture)
              .pipe(
                Effect.map(({ inserted, note }) =>
                  inserted
                    ? recordedCapture.Recorded({ note })
                    : recordedCapture.Duplicate({ note })
                )
              )
          ),
        recordState: (workspace, id, change) =>
          withStore(workspace, "record a state", (store) =>
            store.recordState(id, change).pipe(Effect.asVoid)
          ),
        registerDevice: (workspace, device) =>
          withStore(workspace, "register a device", (store) =>
            store.registerDevice(device).pipe(Effect.asVoid)
          ),
        revokeDevice: (workspace, id, at) =>
          withStore(workspace, "revoke a device", (store) =>
            store.revokeDevice(id, at)
          ),
        saveClassification: (workspace, id, classification, at) =>
          withStore(workspace, "save a classification", (store) =>
            store.saveClassification(id, classification, at)
          ),
        saveCorrection: (workspace, id, correction, at) =>
          withStore(workspace, "save a transcript correction", (store) =>
            store.saveCorrection(id, correction, at)
          ),
        saveTranscript: (workspace, id, transcription, at) =>
          withStore(workspace, "save a transcript", (store) =>
            store.saveTranscript(id, transcription, at)
          ),
        search: (workspace, query, limit, owner) =>
          withStore(workspace, "search", (store) =>
            store.search(query, limit, owner)
          ),
        setDictionary: (workspace, terms) =>
          withStore(workspace, "save the dictionary", (store) =>
            store.setDictionary(terms)
          ),
        setSettings: (workspace, settings) =>
          withStore(workspace, "save the settings", (store) =>
            store.setSettings(settings)
          ),
        setTaxonomy: (workspace, tags) =>
          withStore(workspace, "save the tags", (store) =>
            store.setTaxonomy(tags)
          ),
        setVisibility: (workspace, id, visibility, owner) =>
          withStore(workspace, "change a note's visibility", (store) =>
            store.setVisibility(id, visibility, owner)
          ),
        shareByLink: (workspace, id, link) =>
          withStore(workspace, "share a note by link", (store) =>
            store.shareByLink(id, link)
          ),
      });

      const people = People.of({
        accept: (workspace, acceptance) =>
          RcMap.get(databases, workspace).pipe(
            Effect.mapError(unavailable(workspace, "open")),
            Effect.flatMap(({ people: store }) =>
              store
                .accept(acceptance)
                .pipe(
                  Effect.mapError((failure) =>
                    isEmailTaken(failure) || isInvitationNotFound(failure)
                      ? failure
                      : unavailable(workspace, "accept an invitation")(failure)
                  )
                )
            ),
            Effect.scoped
          ),
        count: (workspace) =>
          withDatabase(
            workspace,
            "count people",
            ({ people: store }) => store.count
          ),
        invite: (workspace, invitation) =>
          withDatabase(workspace, "save an invitation", ({ people: store }) =>
            store.invite(invitation)
          ),
        issueReset: (workspace, reset) =>
          withDatabase(
            workspace,
            "save a password reset",
            ({ people: store }) => store.issueReset(reset)
          ),
        list: (workspace, limit) =>
          withDatabase(workspace, "list people", ({ people: store }) =>
            store.list(limit)
          ),
        lookup: (workspace, id) =>
          withDatabase(workspace, "read a person", ({ people: store }) =>
            store.lookup(id)
          ),
        pendingInvitation: (workspace, tokenSha256, at) =>
          withDatabase(workspace, "read an invitation", ({ people: store }) =>
            store.pendingInvitation(tokenSha256, at)
          ),
        remove: (workspace, id) =>
          withDatabase(workspace, "remove a person", ({ people: store }) =>
            store.remove(id)
          ),
        resetPassword: (workspace, change) =>
          RcMap.get(databases, workspace).pipe(
            Effect.mapError(unavailable(workspace, "open")),
            Effect.flatMap(({ people: store }) =>
              store
                .resetPassword(change)
                .pipe(
                  Effect.mapError((failure) =>
                    isResetNotFound(failure)
                      ? failure
                      : unavailable(workspace, "reset a password")(failure)
                  )
                )
            ),
            Effect.scoped
          ),
        sessionOf: (workspace, headers) =>
          withDatabase(workspace, "read a session", ({ people: store }) =>
            store.sessionOf(headers)
          ),
        withdrawSetupInvitations: (workspace) =>
          withDatabase(
            workspace,
            "withdraw setup invitations",
            ({ people: store }) => store.withdrawSetupInvitations
          ),
      });

      const auth = WorkspaceAuth.of({
        handle: (workspace, request) =>
          withDatabase(
            workspace,
            "answer an auth request",
            ({ auth: instance }) =>
              Effect.tryPromise({
                catch: (cause) =>
                  new AuthFailed({ cause, operation: "answer a request" }),
                // oxlint-disable-next-line typescript/promise-function-async -- Better Auth's fetch handler returns a Promise at this protocol boundary.
                try: () => instance.handler(request),
              })
          ),
      });

      return Context.make(Vault, vault)
        .pipe(Context.add(People, people))
        .pipe(Context.add(WorkspaceAuth, auth));
    })
  );
