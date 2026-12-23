import { toCommand } from "@fonoteka/capability";
import {
  CurrentWorkspace,
  ensureSetupInvitation,
  exportVault,
  NoteProcessor,
  runDueTagScans,
} from "@fonoteka/core";
import { Console, Effect, Layer, Option, Schedule } from "effect";
import { Command, Flag } from "effect/cli";

import { BrowserConfig } from "./browser-auth.js";
import { FORMER_NAMES_NOTICE, usesFormerNames } from "./environment.js";
import {
  commandCapabilities,
  http,
  LOOPBACK_HOST,
  mcpServer,
  webServer,
} from "./surfaces.js";
import { VERSION } from "./version.js";

export { VERSION } from "./version.js";

const notes = (count: number) => `${count} ${count === 1 ? "note" : "notes"}`;

const describeExport = (result: typeof exportVault.contract.output.Type) =>
  [
    `Exported ${notes(result.exported)} to ${result.directory}`,
    ...(result.privateLeftOut === 0
      ? []
      : [`Left out ${notes(result.privateLeftOut)} marked private, as asked`]),
    ...(result.skipped === 0
      ? []
      : [
          `Skipped ${notes(result.skipped)}:`,
          ...result.skippedNotes.map(
            (skipped) => `  ${skipped.noteId}: ${skipped.reason}`
          ),
          ...(result.skipped > result.skippedNotes.length
            ? [
                `  and ${result.skipped - result.skippedNotes.length} more, not listed`,
              ]
            : []),
        ]),
  ].join("\n");

const exportVaultCommand = toCommand(exportVault, {
  positional: ["directory"],
  promptForApproval: true,
  render: describeExport,
});

const capabilityCommands = [
  ...commandCapabilities
    .filter((capability) => capability !== exportVault)
    .map((capability) =>
      capability.contract.needsApproval
        ? toCommand(capability, { promptForApproval: true })
        : toCommand(capability)
    ),
  exportVaultCommand,
];

const openapiCommand = Command.make("openapi", {}, () =>
  Console.log(JSON.stringify(http.openApi(), null, 2))
).pipe(Command.withDescription("Print the OpenAPI document for the REST API"));

const serveCommand = Command.make(
  "serve",
  {
    host: Flag.String("host").pipe(
      Flag.withDefault(LOOPBACK_HOST),
      Flag.withDescription(
        "Interface to bind. Every request needs a device token or a signed-in session, so 0.0.0.0 is safe on a trusted network behind TLS"
      )
    ),
    port: Flag.Int("port").pipe(
      Flag.withDefault(3000),
      Flag.withDescription("TCP port to listen on")
    ),
  },
  ({ host, port }) =>
    Effect.gen(function* serve() {
      const { id: workspace } = yield* CurrentWorkspace;

      const resumed = yield* NoteProcessor.use((processor) =>
        processor.resume(workspace)
      ).pipe(Effect.orDie);

      yield* Console.error(
        `fonoteka: serving workspace ${workspace} on ${host}:${port}; resumed ${resumed} unfinished notes`
      );

      if (yield* usesFormerNames) {
        yield* Console.error(FORMER_NAMES_NOTICE);
      }

      const setup = yield* ensureSetupInvitation(workspace).pipe(Effect.orDie);

      if (Option.isSome(setup)) {
        const browser = yield* BrowserConfig;

        const base = Option.match(browser.publicUrl, {
          onNone: () =>
            `http://${host === "0.0.0.0" ? "localhost" : host}:${port}`,
          onSome: (url) => url.origin,
        });

        yield* Console.error(
          `fonoteka: no accounts yet. Open ${base}${setup.value.path} within 24 hours to create the admin account. Restarting the server replaces this link.`
        );
      }

      yield* runDueTagScans(workspace).pipe(
        Effect.repeat(Schedule.spaced("1 hour")),
        Effect.forkChild
      );

      return yield* Layer.launch(webServer(port, host));
    }).pipe(Effect.provide(BrowserConfig.layer))
).pipe(
  Command.withDescription(
    "Serve the REST API, /openapi.json, and /docs until interrupted"
  )
);

const mcpCommand = Command.make("mcp", {}, () =>
  Layer.launch(mcpServer).pipe(Effect.orDie)
).pipe(
  Command.withDescription("Serve the capabilities as an MCP server over stdio")
);

export const rootCommand = Command.make("fonoteka").pipe(
  Command.withDescription(
    "Headless voice-memo vault: CLI, REST, and MCP over one set of capabilities"
  ),
  Command.withSubcommands([
    ...capabilityCommands,
    openapiCommand,
    serveCommand,
    mcpCommand,
  ])
);

export const runCommand = Command.runWith(rootCommand, { version: VERSION });
