// @effect-diagnostics-next-line nodeBuiltinImport:off -- The Node HTTP server is the one place where nothing in Effect wraps the built-in: `NodeHttpServer.layer` takes a `node:http` server factory.
import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import {
  Approval,
  implementHttpApi,
  toHttpApi,
  toToolkit,
} from "@fonoteka/capability";
import {
  adminApi,
  authenticateBearer,
  browserApi,
  browserCapabilities,
  CurrentWorkspace,
  invitationApi,
  invitationCapabilities,
  noteCapabilities,
  sharedNoteApi,
  sharedNoteCapabilities,
  workspaceAdminCapabilities,
  UnauthenticatedResponse,
} from "@fonoteka/core";
import { AUTH_BASE_PATH, WorkspaceAuth } from "@fonoteka/vault";
import { Effect, Layer, Logger, Option } from "effect";
import { McpServer } from "effect/ai";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder, HttpApiScalar } from "effect/http-api";

import {
  authenticateAdmin,
  authenticateBrowser,
  BrowserConfig,
  invitationGuest,
} from "./browser-auth.js";
import { mcpProtocols } from "./mcp-protocols.js";
import { ServedWorkspace } from "./served-workspace.js";
import { VERSION } from "./version.js";
import { loadWebAssets } from "./web-assets.js";

export { capabilities as commandCapabilities } from "@fonoteka/core";

export const deviceAuth = {
  failure: UnauthenticatedResponse,
  from: (request: HttpServerRequest.HttpServerRequest) =>
    authenticateBearer(request.headers.authorization),
  tag: CurrentWorkspace,
};

export const http = toHttpApi("Fonoteka", noteCapabilities, {
  provide: [deviceAuth],
});

export const browserHttp = implementHttpApi(browserApi, browserCapabilities, {
  provide: [authenticateBrowser],
});

export const adminHttp = implementHttpApi(
  adminApi,
  workspaceAdminCapabilities,
  { provide: [authenticateAdmin] }
);

export const invitationHttp = implementHttpApi(
  invitationApi,
  invitationCapabilities,
  { provide: [invitationGuest] }
);

export const sharedHttp = implementHttpApi(
  sharedNoteApi,
  sharedNoteCapabilities,
  { provide: [invitationGuest] }
);

export const tools = toToolkit(noteCapabilities);

const authRoutes = HttpRouter.add(
  "*",
  `${AUTH_BASE_PATH}/*`,
  Effect.gen(function* answerAuth() {
    const workspace = yield* ServedWorkspace;
    const auth = yield* WorkspaceAuth;
    const request = yield* HttpServerRequest.HttpServerRequest;
    const web = yield* HttpServerRequest.toWeb(request);

    return HttpServerResponse.fromWeb(yield* auth.handle(workspace, web));
  })
);

const browserRoutes = Layer.unwrap(
  Effect.gen(function* browserRoutes() {
    const assets = yield* loadWebAssets;
    const config = yield* BrowserConfig;

    return HttpRouter.addAll(
      assets.map((asset) =>
        HttpRouter.route(
          "GET",
          asset.route,
          Effect.gen(function* serveBrowserAsset() {
            const request = yield* HttpServerRequest.HttpServerRequest;

            if (
              asset.route === "/" &&
              Option.isSome(config.publicUrl) &&
              request.headers["x-forwarded-proto"] !== "https"
            ) {
              return HttpServerResponse.redirect(config.publicUrl.value, {
                headers: { "cache-control": "no-store" },
              });
            }

            return HttpServerResponse.uint8Array(asset.body, {
              contentType: asset.contentType,
              headers: {
                "cache-control": asset.cacheControl,
                "content-security-policy":
                  "default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; media-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
                "permissions-policy": "microphone=(self), camera=()",
                "referrer-policy": "no-referrer",
                "x-content-type-options": "nosniff",
              },
            });
          })
        )
      )
    );
  })
).pipe(Layer.provide(BrowserConfig.layer));

export const routes = Layer.mergeAll(
  HttpApiBuilder.layer(http.api, { openapiPath: "/openapi.json" }).pipe(
    Layer.provide(http.layer)
  ),
  HttpApiScalar.layer(http.api, { path: "/docs" }),
  browserRoutes,
  HttpApiBuilder.layer(browserHttp.api).pipe(
    Layer.provide(browserHttp.layer),
    Layer.provide(Approval.allowAll),
    Layer.provide(BrowserConfig.layer)
  ),
  HttpApiBuilder.layer(adminHttp.api).pipe(
    Layer.provide(adminHttp.layer),
    Layer.provide(Approval.allowAll),
    Layer.provide(BrowserConfig.layer)
  ),
  HttpApiBuilder.layer(invitationHttp.api).pipe(
    Layer.provide(invitationHttp.layer),
    Layer.provide(BrowserConfig.layer)
  ),
  HttpApiBuilder.layer(sharedHttp.api).pipe(
    Layer.provide(sharedHttp.layer),
    Layer.provide(BrowserConfig.layer)
  ),
  authRoutes
);

export const LOOPBACK_HOST = "127.0.0.1";

export const serverLayer = (port: number, host: string = LOOPBACK_HOST) =>
  NodeHttpServer.layer(() => createServer(), { host, port });

export const webServer = (port: number, host: string = LOOPBACK_HOST) =>
  HttpRouter.serve(routes).pipe(Layer.provide(serverLayer(port, host)));

const stdio = McpServer.layerStdio({
  name: "fonoteka",
  protocols: mcpProtocols,
  version: VERSION,
});

export const mcpServer = McpServer.toolkit(tools.toolkit).pipe(
  Layer.provideMerge(tools.layer),
  Layer.provide(stdio),
  Layer.provide(Layer.succeed(Logger.LogToStderr, true))
);
