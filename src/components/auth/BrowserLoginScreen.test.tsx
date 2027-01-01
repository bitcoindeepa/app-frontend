// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { browserSupportsWebAuthn, startAuthentication } from "@simplewebauthn/browser";
import { stubLocation } from "@/test/dom";
import { setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signOut } from "@/test/session";
import { getSessionSnapshot } from "@/lib/auth";
import {
  getAppLockSnapshot,
  getJustLoggedInSnapshot,
  lockApp,
  readPasskeyHint,
} from "@/lib/app-lock";
import { track } from "@/lib/analytics";
import { openCeyPassDialog } from "@/test/ceypass";
import BrowserLoginScreen from "@/components/auth/BrowserLoginScreen";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("@ceypass/sdk/browser", async () => (await import("@/test/ceypass")).ceypassModule());
vi.mock("@/app/context/theme", () => ({ useTheme: () => ({ theme: "light" }) }));
vi.mock("@/lib/analytics", async (original) => ({
  ...(await original<typeof import("@/lib/analytics")>()),
  track: vi.fn(),
}));
vi.mock("@simplewebauthn/browser", async (original) => ({
  ...(await original<typeof import("@simplewebauthn/browser")>()),
  browserSupportsWebAuthn: vi.fn(),
  startAuthentication: vi.fn(),
}));
// The parts of the landing page that aren't about signing in
vi.mock("@/components/auth/UserProgress", () => ({ UserProgress: () => null }));
vi.mock("@/pwa", () => ({ InstallButton: () => null }));
vi.mock("@/components/auth/LandingShell", () => ({
  LandingShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  LogoStage: () => null,
}));

startBackend();

const supportsPasskeys = vi.mocked(browserSupportsWebAuthn);
const authenticate = vi.mocked(startAuthentication);
let assign: ReturnType<typeof vi.fn>;
const replaceState = vi.fn();

const ASSERTION = { id: "cred-1", type: "public-key" };

/** Opens the login page at `url` (path and query) */
function open(url = "/") {
  assign = stubLocation(url).assign;
  vi.spyOn(window.history, "replaceState").mockImplementation(replaceState);
  return renderScreen(<BrowserLoginScreen />);
}

function notAllowed() {
  const error = new Error("The operation either timed out or was not allowed.");
  error.name = "NotAllowedError";
  return error;
}

beforeEach(() => {
  // Whether the backend has Sign in with CeyPass on
  backend("GET", "/auth/ceypass", { enabled: true, kyc: true });
  setPlatform(webPlatform());
  signOut();
  sessionStorage.clear();
  localStorage.clear();
  replaceState.mockReset();
  openCeyPassDialog.mockReset();
  vi.mocked(track).mockReset();
  supportsPasskeys.mockReset().mockReturnValue(true);
  authenticate.mockReset().mockResolvedValue(ASSERTION as never);
});

describe("BrowserLoginScreen", () => {
  describe("no Telegram sign-in on the web", () => {
    it("offers email and passkey only", async () => {
      open();
      expect(await screen.findByRole("button", { name: "Continue with email" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Sign in with passkey" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Telegram/ })).toBeNull();
    });

    it("loads no Telegram script on the page", () => {
      open();
      expect(document.querySelector("script")).toBeNull();
      expect(document.querySelector("iframe")).toBeNull();
    });

    it("sends an old Telegram sign-in link to the email login", () => {
      open("/?login_error=telegram_web_login_removed");
      expect(screen.getByRole("alert").textContent).toBe(
        "Sign in with Telegram has moved. Continue with email instead."
      );
    });
  });

  describe("Continue with email", () => {
    const login = () => document.querySelector("ceypass-sign-in")!;
    /** CeyPass's dialog says the backend handled the login */
    const signedIn = (detail = {}) =>
      act(() => void login().dispatchEvent(new CustomEvent("ceypass-signed-in", { detail })));

    it("opens CeyPass's dialog for the backend's login, with email only", async () => {
      const { user } = open();
      await user.click(await screen.findByRole("button", { name: "Continue with email" }));
      expect(openCeyPassDialog).toHaveBeenCalledOnce();
      expect(login().getAttribute("path")).toBe("https://api.test/auth/ceypass");
      expect(login().getAttribute("methods")).toBe("email");
      // for a login that finishes on CeyPass and comes back in this tab
      expect(sessionStorage.getItem("bitcoin-deepa-login-started")).not.toBeNull();
      expect(assign).not.toHaveBeenCalled();
    });

    // From CeyPass's small window it is the address's text
    it.each([true, "1"])(
      "signs in without the lock asking for the passkey, and counts a new member once (%j)",
      async (newMember) => {
        backend("GET", "/auth/me", { user: { telegram_id: "777", username: null } });
        act(() => lockApp());
        open();
        await screen.findByRole("button", { name: "Continue with email" });
        signedIn({ new_member: newMember });
        await waitFor(() => expect(getSessionSnapshot().status).toBe("authenticated"));
        expect(getAppLockSnapshot()).toBe(false);
        expect(getJustLoggedInSnapshot()).toBe(true);
        expect(track).toHaveBeenCalledExactlyOnceWith("sign_up", { method: "ceypass" });
      }
    );

    it("doesn't count a member who was here before, and says when the cookie was blocked", async () => {
      backend("GET", "/auth/me", failWith(401, "Unauthorized"));
      open();
      await screen.findByRole("button", { name: "Continue with email" });
      signedIn({ new_member: false });
      expect((await screen.findByRole("alert")).textContent).toBe(
        "You're signed in, but your account couldn't be loaded. Reload the page to continue."
      );
      expect(track).not.toHaveBeenCalled();
    });

    it.each([
      ["while the backend has it off", { enabled: false }],
      ["without the backend's CeyPass API key", { enabled: true, kyc: false }],
      ["when the backend can't say", failWith(404, "Not Found")],
    ])("is hidden %s", async (_, answer) => {
      const status = backend("GET", "/auth/ceypass", answer);
      open();
      await waitFor(() => expect(status).toHaveLength(1));
      expect(screen.queryByRole("button", { name: "Continue with email" })).toBeNull();
    });

    it("explains a CeyPass error the backend sent back", () => {
      open("/?login_error=missing_link_id");
      expect(screen.getByRole("alert").textContent).toBe(
        "CeyPass didn't share your account. Please try again."
      );
    });
  });

  describe("a login that failed", () => {
    it("explains the error the backend sent back, then drops it from the address", () => {
      open("/?login_error=cancelled&ref=FRIEND7");
      expect(screen.getByRole("alert").textContent).toBe(
        "Login was cancelled. Try again when you're ready."
      );
      // a reload doesn't show it again, and the rest of the address stays
      expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/?ref=FRIEND7");
    });

    it("never shows the code itself, whatever it says", () => {
      open("/?login_error=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E");
      expect(screen.getByRole("alert").textContent).toBe("Couldn't sign you in. Please try again.");
      expect(document.querySelector("img[src='x']")).toBeNull();
    });

    it("shows no error on a normal visit", () => {
      open();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(replaceState).not.toHaveBeenCalled();
    });
  });

  describe("Sign in with passkey", () => {
    it("is hidden where the browser can't do passkeys", async () => {
      supportsPasskeys.mockReturnValue(false);
      open();
      expect(screen.queryByRole("button", { name: "Sign in with passkey" })).toBeNull();
      expect(await screen.findByRole("button", { name: "Continue with email" })).toBeTruthy();
    });

    it("signs in, already unlocked, so the lock doesn't ask a second time", async () => {
      const options = backend("POST", "/auth/passkey/options", {
        attempt_id: "att_1",
        options: { challenge: "abc" },
      });
      const logins = backend("POST", "/auth/passkey/login");
      backend("GET", "/auth/me", { user: { telegram_id: "777", username: "nimal" } });
      act(() => lockApp());
      const { user } = open();

      await user.click(screen.getByRole("button", { name: "Sign in with passkey" }));

      await waitFor(() => expect(getSessionSnapshot().status).toBe("authenticated"));
      expect(options).toHaveLength(1);
      expect(authenticate).toHaveBeenCalledExactlyOnceWith({ optionsJSON: { challenge: "abc" } });
      expect(logins[0].body).toEqual({ attempt_id: "att_1", response: ASSERTION });
      expect(getAppLockSnapshot()).toBe(false);
      expect(readPasskeyHint()).toBe(true);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("says nothing when the member closes the passkey prompt", async () => {
      backend("POST", "/auth/passkey/options", { attempt_id: "att_1", options: {} });
      const logins = backend("POST", "/auth/passkey/login");
      authenticate.mockRejectedValue(notAllowed());
      const { user } = open();

      await user.click(screen.getByRole("button", { name: "Sign in with passkey" }));

      await waitFor(() => expect(authenticate).toHaveBeenCalled());
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Sign in with passkey" }).ariaBusy).toBeNull()
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(logins).toHaveLength(0);
      expect(getSessionSnapshot().status).toBe("unauthenticated");
    });

    it("shows why when the backend doesn't accept the passkey", async () => {
      backend("POST", "/auth/passkey/options", { attempt_id: "att_1", options: {} });
      backend("POST", "/auth/passkey/login", failWith(403, "This passkey isn't registered"));
      const { user } = open();

      await user.click(screen.getByRole("button", { name: "Sign in with passkey" }));

      expect((await screen.findByRole("alert")).textContent).toBe("This passkey isn't registered");
      expect(getSessionSnapshot().status).toBe("unauthenticated");
    });

    it("asks for a reload when the login worked but the account can't be loaded", async () => {
      backend("POST", "/auth/passkey/options", { attempt_id: "att_1", options: {} });
      backend("POST", "/auth/passkey/login");
      // e.g. the browser blocked the cookie
      backend("GET", "/auth/me", failWith(401, "Unauthorized"));
      const { user } = open();

      await user.click(screen.getByRole("button", { name: "Sign in with passkey" }));

      expect((await screen.findByRole("alert")).textContent).toBe(
        "You're signed in, but your account couldn't be loaded. Reload the page to continue."
      );
    });

    it("clears an earlier passkey error when trying again", async () => {
      backend("POST", "/auth/passkey/options", failWith(429, "Too many attempts"));
      const { user } = open();
      await user.click(screen.getByRole("button", { name: "Sign in with passkey" }));
      expect((await screen.findByRole("alert")).textContent).toBe("Too many attempts");

      backend("POST", "/auth/passkey/options", { attempt_id: "att_1", options: {} });
      authenticate.mockRejectedValue(notAllowed());
      await user.click(screen.getByRole("button", { name: "Sign in with passkey" }));
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    });
  });

  describe("Prefer Telegram?", () => {
    it("links to the Mini App itself, in a tab that can't reach back into this page", () => {
      open();
      const link = screen.getByRole("link", { name: /Prefer Telegram/ }) as HTMLAnchorElement;
      expect(link.href).toBe("https://t.me/BitcoinDeepaBot/private_invite");
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
    });
  });
});
