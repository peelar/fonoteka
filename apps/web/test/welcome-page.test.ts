import { describe, expect, it } from "@effect/vitest";
import {
  InvitationNotFound,
  PersonSchema,
  WorkspaceIdSchema,
} from "@fonoteka/core";
import { Effect, Schema } from "effect";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator, Scene } from "effect/ui/testing";

import { AppNoDeps } from "../src/app/app.js";
import {
  WelcomePage,
  WelcomePageNoDeps,
} from "../src/app/pages/welcome-page.js";
import { AppRoute } from "../src/app/routes.js";
import { SignIn } from "../src/client/auth/commands/sign-in.js";
import { SignInRefused } from "../src/client/domain/sign-in-refused.js";
import { AcceptInvitation } from "../src/client/fonoteka-invitations/commands/accept-invitation.js";
import { t } from "../src/client/i18n/messages.js";

const token = "a".repeat(64);

const name = HtmlLocator.role("textbox", { name: t.auth.name });

const email = HtmlLocator.role("textbox", { name: t.auth.email });

const password = HtmlLocator.label(t.auth.password);

const create = HtmlLocator.role("button", { name: t.auth.createAccount });

const creating = HtmlLocator.role("button", { name: t.auth.creatingAccount });

const alert = HtmlLocator.role("alert");

const person = Schema.decodeSync(PersonSchema)({
  createdAt: 0,
  email: "ada@example.com",
  id: "019b0000-0000-7000-8000-000000000000",
  name: "Ada",
  role: "member",
});

const notFound = new InvitationNotFound({
  workspace: Schema.decodeSync(WorkspaceIdSchema)("home"),
});

const plainInvitation = { email: null, firstAccount: false, inviterName: null };

const opened = (invitation: {
  readonly email: string | null;
  readonly firstAccount: boolean;
  readonly inviterName: string | null;
}) =>
  Effect.gen(function* open() {
    const s = yield* HtmlScene.make(WelcomePageNoDeps, { token });

    return s.loaded("invitation", invitation);
  });

const filled = Effect.gen(function* fill() {
  const s = yield* opened(plainInvitation);

  return s
    .type(name, "  Ada  ")
    .type(email, " ada@example.com ")
    .type(password, "correct horse battery");
});

describe("the invitation page", () => {
  it.effect("says the person was invited and asks for a new password", () =>
    Effect.gen(function* shows() {
      const s = yield* opened(plainInvitation);

      s.expect(Locator.text(t.auth.invited))
        .toExist()
        .expect(name)
        .toHaveAttributes({ autocomplete: "name", maxlength: "80" })
        .expect(email)
        .toHaveAttributes({ autocomplete: "email", type: "email" })
        .expect(password)
        .toHaveAttributes({
          autocomplete: "new-password",
          maxlength: "128",
          minlength: "12",
        })
        .expect(Locator.text(t.auth.passwordHint(12)))
        .toExist();
    })
  );

  it.effect(
    "accepts the link's token with the trimmed fields, signs in, and replaces the page with the notes",
    () =>
      Effect.gen(function* accepts() {
        const s = yield* filled;

        s.click(create).expectExact(AcceptInvitation);

        expect(s.pending[0]?.command.args).toEqual({
          payload: {
            email: "ada@example.com",
            name: "Ada",
            password: "correct horse battery",
            token,
          },
        });

        s.expect(creating)
          .toBeDisabled()
          .resolve(AcceptInvitation, person)
          .expectExact(SignIn);

        expect(s.pending[0]?.command.args).toEqual({
          email: "ada@example.com",
          password: "correct horse battery",
        });
        expect(s.pending[0]?.command.afterRefetch).toBeDefined();

        // oxlint-disable-next-line unicorn/no-useless-undefined -- SignIn succeeds with no value, and resolve needs one.
        s.expect(creating).toBeDisabled().resolve(SignIn, undefined);
        s.expectExact(Router.Replace);

        expect(s.pending[0]?.command.args).toEqual({
          route: AppRoute.Home({ search: { show: "all", tag: [] } }),
        });

        s.resolve(Router.Replace, "navigated");
      })
  );

  it.effect(
    "shows why the invitation was refused and lets the person retry",
    () =>
      Effect.gen(function* refused() {
        const s = yield* filled;

        s.click(create)
          .fail(AcceptInvitation, notFound)
          .expect(alert)
          .toHaveText(t.errors.invitationNotFound)
          .expect(create)
          .toBeDisabled(false)
          .expect(email)
          .toHaveValue(" ada@example.com ")
          .click(create)
          .expectExact(AcceptInvitation)
          .expect(alert)
          .toHaveText("");

        s.fail(AcceptInvitation, notFound);
      })
  );

  it.effect("shows why signing in after accepting failed", () =>
    Effect.gen(function* signInFailed() {
      const s = yield* filled;

      s.click(create)
        .resolve(AcceptInvitation, person)
        .fail(SignIn, new SignInRefused({ reason: t.errors.signInRefused }))
        .expect(alert)
        .toHaveText(t.errors.signInRefused)
        .expect(create)
        .toBeDisabled(false)
        .expectNone();
    })
  );
});

describe("what the invitation says about itself", () => {
  it.effect("greets the first admin instead of saying they were invited", () =>
    Effect.gen(function* firstAdmin() {
      const s = yield* opened({
        email: null,
        firstAccount: true,
        inviterName: null,
      });

      s.expect(Locator.text(t.auth.firstAccount))
        .toExist()
        .expect(Locator.text(t.auth.invited))
        .toBeAbsent();
    })
  );

  it.effect("fills in and locks the address the invitation is for", () =>
    Effect.gen(function* invitedAddress() {
      const s = yield* opened({
        email: "ada@example.com",
        firstAccount: false,
        inviterName: "Ada",
      });

      s.expect(Locator.text(t.auth.invitedBy("Ada")))
        .toExist()
        .expect(email)
        .toHaveValue("ada@example.com")
        .expect(email)
        .toHaveAttribute("readonly", "")
        .type(name, "Ada")
        .type(password, "correct horse battery")
        .click(create)
        .expectExact(AcceptInvitation);

      expect(s.pending[0]?.command.args).toMatchObject({
        payload: { email: "ada@example.com", name: "Ada" },
      });

      s.fail(AcceptInvitation, notFound);
    })
  );

  it.effect("says a used or expired link is dead before anyone types", () =>
    Effect.gen(function* deadLink() {
      const s = yield* HtmlScene.make(WelcomePageNoDeps, { token });

      s.loadFailed("invitation", notFound)
        .expect(alert)
        .toHaveText(t.errors.invitationNotFound)
        .expect(create)
        .toBeAbsent();
    })
  );
});

const welcome = (view: Parameters<typeof Scene.children>[0]) =>
  Scene.children(view, WelcomePage);

describe("the app at an invitation link", () => {
  const route = AppRoute.Invite({ params: { token } });

  it.effect(
    "shows the invitation form whether or not someone is signed in",
    () =>
      Effect.gen(function* regardless() {
        const s = yield* HtmlScene.make(AppNoDeps, { route });

        s.expectNone();

        expect(welcome(s.view)).toHaveLength(1);
        expect(welcome(s.view)[0]?.props).toEqual({ token });

        const signedIn = s.loaded("session", {
          email: "grace@example.com",
          id: "019b0000-0000-7000-8000-000000000001",
          name: "Grace",
          role: "admin",
        });

        expect(welcome(signedIn.view)).toHaveLength(1);
        expect(welcome(s.loaded("session", null).view)).toHaveLength(1);
      })
  );
});
