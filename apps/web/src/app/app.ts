import { Layer, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, UiSchema } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { Menu } from "effect/ui/kit";

import { SignOut } from "../client/auth/commands/sign-out.js";
import { GetSession } from "../client/auth/queries/get-session.js";
import { Auth } from "../client/auth/services/auth.js";
import type { Session } from "../client/domain/session.js";
import { locale } from "../client/i18n/locale.js";
import { t } from "../client/i18n/messages.js";
import { icon } from "./components/icon.js";
import { AccountPage } from "./pages/account-page.js";
import { ImportPage } from "./pages/import-page.js";
import { ResetPasswordPage } from "./pages/reset-password-page.js";
import { settingsPage } from "./pages/settings-page.js";
import { SharedNotePage } from "./pages/shared-note-page.js";
import { SignInPage } from "./pages/sign-in.js";
import { TimelinePage } from "./pages/timeline-page.js";
import { WelcomePage } from "./pages/welcome-page.js";
import { Recorder } from "./record/recorder.js";
import type { TimelineRoute } from "./routes.js";
import { AppRoute } from "./routes.js";

export const AppMessage = UiSchema.TaggedEnum({
  ChangedRoute: { route: AppRoute },
  ChangedSearch: { text: Schema.String },
  ClosedMenu: {},
  FailedSignOut: {},
  OpenedMenu: {},
  PickedMenuItem: { value: Schema.String },
  ToggledSearch: {},
});

const menuItems = (viewer: Session) => [
  {
    href: AppRoute.Account.href(),
    label: t.app.accountSettings,
    value: "account",
  },
  {
    href: AppRoute.Import.href(),
    label: t.app.importRecordings,
    value: "import",
  },
  ...(viewer.role === "admin"
    ? [
        {
          href: AppRoute.Settings.href(),
          label: t.app.settings,
          value: "settings",
        },
      ]
    : []),
  { href: null, label: t.app.signOut, value: "sign-out" },
];

const isTimeline = (
  route: typeof AppRoute.Type
): route is typeof TimelineRoute.Type =>
  Predicate.isTagged(route, "Home") || Predicate.isTagged(route, "Note");

const topBar = <M>(
  h: Html.H<M | typeof AppMessage.Type>,
  query: string | null,
  viewer: Session,
  model: { readonly menuOpen: boolean; readonly searchOpen: boolean }
) => {
  const items = menuItems(viewer);
  const searchActive = model.searchOpen || (query !== null && query !== "");

  return h.div.class("app-bar").children(
    h.header
      .class("topbar")
      .attr("data-search-open", model.searchOpen ? "" : undefined)
      .children(
        h.a
          .class("wordmark")
          .attr("href", AppRoute.Home.href())
          .children("Fonoteka"),
        query === null
          ? h.span.class("spacer")
          : h.search.class("search").children(
              icon(h, "search", 20),
              h.input
                .class("search-input")
                .attrs({
                  "aria-label": t.app.searchNotes,
                  autocomplete: "off",
                  enterkeyhint: "search",
                  placeholder: t.app.searchNotes,
                  type: "search",
                })
                .value(query)
                .on("input", ({ value }) =>
                  AppMessage.ChangedSearch({ text: value })
                )
            )
      ),
    h.nav
      .class("nav-actions")
      .attr("aria-label", "Fonoteka")
      .children(
        query === null
          ? h.a
              .class("nav-action nav-home")
              .attr("href", AppRoute.Home.href())
              .children(
                icon(h, "back", 22),
                h.span.class("nav-action-label").children(t.timeline.notes)
              )
          : h.button
              .class("nav-action search-toggle")
              .attrs({
                "aria-expanded": model.searchOpen ? "true" : "false",
                "aria-label": t.app.search,
                type: "button",
              })
              .attr("data-active", searchActive ? "" : undefined)
              .on("click", AppMessage.ToggledSearch())
              .children(
                icon(h, "search", 22),
                h.span.class("nav-action-label").children(t.app.search)
              ),
        h.a
          .class("record")
          .attrs({
            "aria-label": t.app.recordNote,
            href: AppRoute.Record.href(),
          })
          .children(
            h.i.class("record-dot"),
            h.span.class("record-label").children(t.app.record)
          ),
        Menu(h, {
          key: "account",
          onEmit: (event) => {
            if (Predicate.isTagged(event, "Picked")) {
              return AppMessage.PickedMenuItem({ value: event.value });
            }

            if (Predicate.isTagged(event, "RequestedOpen")) {
              return AppMessage.OpenedMenu();
            }

            return Predicate.isTagged(event, "RequestedClose")
              ? AppMessage.ClosedMenu()
              : undefined;
          },
          props: { align: "end", items, open: model.menuOpen, sideOffset: 6 },
          view: (menu) =>
            h.div.class("account").children(
              menu
                .trigger({
                  element: h.button.class("avatar-trigger").attrs({
                    "aria-label": t.app.account(viewer.name),
                    type: "button",
                  }),
                })
                .children(
                  h.span
                    .class("avatar")
                    .children(viewer.name.slice(0, 1).toUpperCase()),
                  h.span
                    .class("nav-action-label")
                    .children(t.app.accountSettings)
                ),
              menu.positioner(h.div.class("menu-positioner")).children(
                menu.popup(h.div.class("menu")).children(
                  items.map((item) =>
                    item.href === null
                      ? menu
                          .item({
                            element: h.div.class("menu-item"),
                            value: item.value,
                          })
                          .children(item.label)
                      : menu
                          .linkItem({
                            element: h.a
                              .class("menu-item")
                              .attr("href", item.href),
                            value: item.value,
                          })
                          .children(item.label)
                  )
                )
              )
            ),
        })
      )
  );
};

export const AppNoDeps = Html.component({
  message: AppMessage,
  model: Schema.Struct({
    menuOpen: Schema.Boolean,
    navigated: Schema.Boolean,
    route: AppRoute,
    searchOpen: Schema.Boolean,
  }),
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  queries: {
    session: {
      args: () => ({}),
      query: GetSession,
    },
  },
}).make({
  head: () => [
    Head.titleTemplate((title) => `${title} · Fonoteka`),
    HtmlHead.lang(locale),
  ],
  init: ($) => ({
    menuOpen: false,
    navigated: false,
    route: $.props.route,
    searchOpen: false,
  }),
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) =>
      AppMessage.ChangedRoute({ route })
    ),
  ],
  update: {
    ChangedRoute: ($, { route }) =>
      $.evolve({ navigated: true, route: () => route }),
    ChangedSearch: ($, { text }) =>
      isTimeline($.model.route)
        ? $.run(
            Router.patchSearch(AppRoute, $.model.route, {
              q: text === "" ? undefined : text,
            }).pipe(Command.asNoop)
          )
        : $.model,
    ClosedMenu: ($) => $.evolve({ menuOpen: false }),
    FailedSignOut: ($) => $.model,
    OpenedMenu: ($) => $.evolve({ menuOpen: true }),
    PickedMenuItem: ($, { value }) =>
      value === "sign-out"
        ? $.evolve({ menuOpen: false }).run(
            SignOut.make().pipe(
              Command.match({
                onFailure: () => AppMessage.FailedSignOut(),
                onSuccess: () => AppMessage.FailedSignOut(),
              })
            )
          )
        : $.evolve({ menuOpen: false }),
    ToggledSearch: ($) => $.evolve({ searchOpen: (open) => !open }),
  },
  view: (h, model) => {
    if (Predicate.isTagged(model.route, "NotFound")) {
      return h.main
        .class("auth")
        .children(
          h.div
            .class("auth-card")
            .children(
              h.h1.class("wordmark").children("Fonoteka"),
              h.p(t.app.notFound),
              h.a.attr("href", AppRoute.Home.href()).children(t.app.goToNotes)
            )
        );
    }

    if (Predicate.isTagged(model.route, "Invite")) {
      return WelcomePage(h, {
        key: "welcome",
        props: { token: model.route.params.token },
      });
    }

    if (Predicate.isTagged(model.route, "Reset")) {
      return ResetPasswordPage(h, {
        key: "reset-password",
        props: { token: model.route.params.token },
      });
    }

    if (Predicate.isTagged(model.route, "Shared")) {
      return SharedNotePage(h, {
        key: "shared-note",
        props: { token: model.route.params.token },
      });
    }

    return AsyncResult.match(h.queries.session, {
      onFailure: () =>
        h.main
          .class("auth")
          .children(
            h.div
              .class("auth-card")
              .children(
                h.h1.class("wordmark").children("Fonoteka"),
                h.p.attr("role", "alert").children(t.app.serverDown)
              )
          ),
      onInitial: () => h.div.class("app"),
      onSuccess: ({ value }) => {
        if (value === null) {
          return SignInPage(h, {});
        }

        const { route } = model;

        if (Predicate.isTagged(route, "Record")) {
          return h.div.class("app").children(
            topBar(h, "", value, model),
            TimelinePage(h, {
              key: "timeline",
              props: {
                quiet: true,
                route: AppRoute.Home({ search: { show: "all", tag: [] } }),
                viewer: value,
              },
            }),
            Recorder(h, {
              key: "recorder",
              props: { startsAtOnce: model.navigated },
            })
          );
        }

        if (Predicate.isTagged(route, "Account")) {
          return h.div
            .class("app")
            .children(
              topBar(h, null, value, model),
              AccountPage(h, { key: "account", props: { viewer: value } })
            );
        }

        if (Predicate.isTagged(route, "Import")) {
          return h.div
            .class("app")
            .children(
              topBar(h, null, value, model),
              ImportPage(h, { key: "import", props: { viewer: value } })
            );
        }

        if (
          Predicate.isTagged(route, "Settings") ||
          Predicate.isTagged(route, "SettingsTab")
        ) {
          return h.div
            .class("app")
            .children(
              topBar(h, null, value, model),
              settingsPage(
                h,
                Predicate.isTagged(route, "SettingsTab")
                  ? route.params.tab
                  : "people",
                value
              )
            );
        }

        return isTimeline(route)
          ? h.div.class("app").children(
              topBar(h, route.search.q ?? "", value, model),
              TimelinePage(h, {
                key: "timeline",
                props: { route, viewer: value },
              })
            )
          : SignInPage(h, {});
      },
    });
  },
});

export const App = AppNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetSession.layer, SignOut.layer).pipe(
      Layer.provide(Auth.layer)
    )
  )
);
