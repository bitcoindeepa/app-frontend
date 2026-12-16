// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { INIT_DATA, setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { delay, http, HttpResponse } from "msw";
import { API, backend, failWith, server, startBackend } from "@/test/server";
import { sellOrder, walletSummary } from "@/test/fixtures";
import { miniAppLogin, signInMiniApp, signInWeb, signOut } from "@/test/session";
import { userMe } from "@/test/fixtures";
import fetchy from "@/lib/fetchy";
import { ceyPassRequired, clearCeyPassGate, setCeyPassLogin } from "@/lib/ceypass-gate";
import { TELEGRAM_BOT_URL } from "@/lib/constants";
import { CeyPassGate, ON_HOLD_RECHECK_MS } from "@/components/auth/CeyPassGate";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

startBackend();

const replaceState = vi.fn();
let platform: ReturnType<typeof telegramPlatform>;

function open(url = "/dashboard?tab=wallet") {
  stubLocation(url);
  vi.spyOn(window.history, "replaceState").mockImplementation(replaceState);
  return renderScreen(
    <CeyPassGate>
      <p>The wallet</p>
    </CeyPassGate>
  );
}

/** GET /subscription/current: an active weekly plan */
const PLAN = {
  payhere_sub_id: "sub_1",
  package_id: "pkg_w1",
  package_name: "Shrimp Weekly",
  frequency: "weekly",
  dca_price: 1000,
  subscription_start_date: "2026-10-01T04:30:00Z",
  next_billing_date: "2026-12-03T04:30:00Z",
  created_at: "2026-10-01T04:30:00Z",
  updated_at: "2026-11-19T04:30:00Z",
  is_active: true,
};

/** What a signed-in gated member's open routes answer (no plan, no sale, by default) */
function account({
  plan = null as typeof PLAN | null,
  orders = [] as ReturnType<typeof sellOrder>[],
} = {}) {
  backend("GET", "/subscription/current", () =>
    plan ? Response.json(plan) : Response.json({ message: "No subscription" }, { status: 404 })
  );
  backend("GET", "/transaction/dca-summary", walletSummary());
  backend("GET", "/sell/orders", orders);
  backend("GET", "/user/me", userMe({ ceypass_link_id: "lnk_abcdefgh12" }));
}

beforeEach(() => {
  signOut();
  account();
  backend("GET", "/auth/ceypass", { enabled: true, required: true });
  platform = setPlatform(telegramPlatform());
  act(() => clearCeyPassGate());
  replaceState.mockReset();
});

describe("CeyPassGate", () => {
  it("lets a connected member in", async () => {
    act(() => setCeyPassLogin({ status: "connected" }));
    open();
    expect(await screen.findByText("The wallet")).toBeTruthy();
  });

  it("asks a member who must connect CeyPass to connect it, then goes to CeyPass", async () => {
    const connects = backend("POST", "/auth/ceypass/connect", {
      url: "https://api.test/auth/ceypass/miniapp-start?t=one-time",
    });
    act(() => setCeyPassLogin({ status: "connect_required" }));
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Connect CeyPass" }));
    await waitFor(() =>
      expect(platform.openLink).toHaveBeenCalledWith(
        "https://api.test/auth/ceypass/miniapp-start?t=one-time"
      )
    );
    expect(connects[0].body).toEqual({
      return_to: "/dashboard?tab=wallet",
      init_data: INIT_DATA,
      in_browser: true,
    });
    expect(screen.queryByText("The wallet")).toBeNull();
  });

  it("shows Bitcoin Deepa and CeyPass side by side on the connect screen", async () => {
    act(() => setCeyPassLogin({ status: "connect_required" }));
    open();
    const art = await screen.findByTestId("ceypass-link-art");
    const sources = [...art.querySelectorAll("img")].map((img) => img.getAttribute("src") ?? "");
    expect(sources).toHaveLength(2);
    expect(decodeURIComponent(sources[1])).toContain("/ceypass/");
    expect(decodeURIComponent(sources[0])).not.toContain("/ceypass/");
  });

  it("always offers the bot chat", async () => {
    const platform = setPlatform(telegramPlatform());
    act(() => setCeyPassLogin({ status: "connect_required" }));
    const { user } = open();
    expect(await screen.findByText("You can still use Bitcoin Deepa in the bot chat")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Open the bot chat" }));
    expect(platform.openTelegramLink).toHaveBeenCalledWith(TELEGRAM_BOT_URL);
  });

  it("shows why connecting failed", async () => {
    backend("POST", "/auth/ceypass/connect", failWith(403, "Too old", "miniapp_reopen_required"));
    act(() => setCeyPassLogin({ status: "connect_required" }));
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Connect CeyPass" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Close and reopen the app, then try again."
    );
  });

  it("changes nothing while the backend doesn't require CeyPass", async () => {
    backend("GET", "/auth/ceypass", { enabled: true, required: false });
    act(() => setCeyPassLogin({ status: "connect_required" }));
    open();
    expect(await screen.findByText("The wallet")).toBeTruthy();
    // Still nothing once the backend answered
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText("The wallet")).toBeTruthy();
  });

  it("shows when any call answers 403 ceypass_required (a reload reuses the session)", async () => {
    backend("GET", "/user/me", failWith(403, "Connect CeyPass", "ceypass_required"));
    open();
    expect(screen.getByText("The wallet")).toBeTruthy();
    await act(async () => {
      await fetchy.get("/user/me").catch(() => {});
    });
    expect(
      await screen.findByRole("heading", { name: "Connect CeyPass to continue" })
    ).toBeTruthy();
  });

  it("CeyPass unavailable: tries the launch check again and lets them in once it's back", async () => {
    const logins = backend("POST", "/auth/telegram/miniapp", () =>
      miniAppLogin({ ceypass: { status: "connected" } })
    );
    act(() => setCeyPassLogin({ status: "unavailable" }));
    const { user } = open();
    expect(
      await screen.findByText("CeyPass is unavailable right now. Try again shortly.")
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The wallet")).toBeTruthy();
    expect(logins).toHaveLength(1);
  });

  it("a CeyPass used by another account: contact support", async () => {
    act(() => setCeyPassLogin({ status: "conflict", code: "ceypass_in_use" }));
    open();
    expect(
      await screen.findByRole("heading", { name: "This CeyPass is already in use" })
    ).toBeTruthy();
    expect(screen.getByText(/Contact support/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect CeyPass" })).toBeNull();
  });

  it("CeyPass used with another Telegram account: names it, and offers a switch", async () => {
    const connects = backend("POST", "/auth/ceypass/connect", {
      url: "https://api.test/auth/ceypass/miniapp-start?t=switch",
    });
    act(() =>
      setCeyPassLogin({
        status: "conflict",
        code: "ceypass_in_use",
        reason: "other_telegram",
        telegram_username: "kasun",
        can_switch: true,
      })
    );
    const { user } = open();
    expect(
      await screen.findByRole("heading", { name: "You use Bitcoin Deepa with @kasun" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Your CeyPass is connected to Bitcoin Deepa through @kasun. Open Bitcoin Deepa from that Telegram account to see your wallet."
      )
    ).toBeTruthy();
    expect(screen.getByText("Still stuck? Contact support in the bot chat.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect CeyPass" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Use a different CeyPass account" }));
    await waitFor(() =>
      expect(platform.openLink).toHaveBeenCalledWith(
        "https://api.test/auth/ceypass/miniapp-start?t=switch"
      )
    );
    expect(connects[0].body).toEqual({
      return_to: "/dashboard?tab=wallet",
      init_data: INIT_DATA,
      switch_account: true,
      in_browser: true,
    });
  });

  it("another Telegram account, but this one holds something: no switch, and no name when it has none", async () => {
    act(() =>
      setCeyPassLogin({
        status: "conflict",
        code: "ceypass_in_use",
        reason: "other_telegram",
        telegram_username: null,
        can_switch: false,
      })
    );
    open();
    expect(
      await screen.findByRole("heading", {
        name: "You use Bitcoin Deepa with another Telegram account",
      })
    ).toBeTruthy();
    expect(
      screen.getByText(/connected to Bitcoin Deepa through another Telegram account/)
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use a different CeyPass account" })).toBeNull();
  });

  it("a Bitcoin Deepa account made on the web: contact support to join them", async () => {
    act(() =>
      setCeyPassLogin({ status: "conflict", code: "ceypass_in_use", reason: "web_account" })
    );
    open();
    expect(
      await screen.findByRole("heading", { name: "You already have a Bitcoin Deepa account" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Your CeyPass already has a Bitcoin Deepa account you made on the web. Contact support in the bot chat and we'll join them."
      )
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use a different CeyPass account" })).toBeNull();
  });

  it("linked to a different CeyPass account: the same words as before", async () => {
    act(() => setCeyPassLogin({ status: "conflict", code: "ceypass_other_account" }));
    open();
    expect(
      await screen.findByRole("heading", { name: "This CeyPass is already in use" })
    ).toBeTruthy();
    expect(screen.getByText(/connected to a different CeyPass account/)).toBeTruthy();
  });

  it("another CeyPass account after they stopped sharing: asks for the same one, Connect asks who signs in", async () => {
    const connects = backend("POST", "/auth/ceypass/connect", {
      url: "https://api.test/auth/ceypass/miniapp-start?t=one-time",
    });
    act(() => setCeyPassLogin({ status: "conflict", code: "ceypass_reconnect_same_account" }));
    const { user } = open();
    expect(
      await screen.findByRole("heading", { name: "Connect the same CeyPass account" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Connect the CeyPass account you used before. If you no longer have it, contact support."
      )
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Connect CeyPass" }));
    await waitFor(() =>
      expect(platform.openLink).toHaveBeenCalledWith(
        "https://api.test/auth/ceypass/miniapp-start?t=one-time"
      )
    );
    expect(connects).toHaveLength(1);
    expect(connects[0].body).toEqual({
      return_to: "/dashboard?tab=wallet",
      init_data: INIT_DATA,
      switch_account: true,
      in_browser: true,
    });
    expect(screen.queryByText("The wallet")).toBeNull();
  });

  it("back from CeyPass connected: signs in again, lets them in and drops the parameter", async () => {
    const logins = backend("POST", "/auth/telegram/miniapp", () =>
      miniAppLogin({ ceypass: { status: "connected" } })
    );
    act(() => ceyPassRequired());
    open("/dashboard?tab=wallet&ceypass=connected");
    expect(await screen.findByText("The wallet")).toBeTruthy();
    expect(await screen.findByText("CeyPass connected")).toBeTruthy();
    expect(logins).toHaveLength(1);
    expect(logins[0].body).toMatchObject({ initData: INIT_DATA });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/dashboard?tab=wallet");
  });

  it("connects in the phone's browser (passkeys), and lets them in once they're back", async () => {
    backend("POST", "/auth/ceypass/connect", {
      url: "https://api.test/auth/ceypass/miniapp-start?t=one-time&browser=1",
    });
    const logins = backend("POST", "/auth/telegram/miniapp", () =>
      miniAppLogin({ ceypass: { status: "connect_required" } })
    );
    act(() => setCeyPassLogin({ status: "connect_required" }));
    const { user } = open();
    await user.click(await screen.findByRole("button", { name: "Connect CeyPass" }));
    expect(
      await screen.findByText("Finish connecting in your browser, then come back here.")
    ).toBeTruthy();
    // The button is ready again: the Mini App stayed open
    expect(
      (screen.getByRole("button", { name: "Connect CeyPass" }) as HTMLButtonElement).disabled
    ).toBe(false);

    // "I've finished" before CeyPass is done: the gate stays
    await user.click(screen.getByRole("button", { name: "I've finished" }));
    await waitFor(() => expect(logins).toHaveLength(1));
    expect(logins[0].body).toMatchObject({ initData: INIT_DATA });
    expect(screen.getByRole("heading", { name: "Connect CeyPass to continue" })).toBeTruthy();
    // ...and says so, instead of nothing happening
    expect((await screen.findByRole("status")).textContent).toContain("Not connected yet");

    // Back in Telegram once it's connected: signed in again, and let in
    backend("POST", "/auth/telegram/miniapp", () =>
      miniAppLogin({ ceypass: { status: "connected" } })
    );
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(await screen.findByText("The wallet")).toBeTruthy();
    expect(await screen.findByText("CeyPass connected")).toBeTruthy();
  });

  it("back from CeyPass, but this Telegram account still isn't linked: the gate stays", async () => {
    backend("POST", "/auth/telegram/miniapp", () =>
      miniAppLogin({ ceypass: { status: "connect_required", reconnect: true } })
    );
    act(() => ceyPassRequired());
    open("/dashboard?tab=wallet&ceypass=connected");
    expect(await screen.findByRole("heading", { name: "Connect CeyPass again" })).toBeTruthy();
    expect(screen.queryByText("CeyPass connected")).toBeNull();
    expect(screen.queryByText("The wallet")).toBeNull();
  });

  it("back from CeyPass, the login refused (too old): lets them in as before", async () => {
    backend(
      "POST",
      "/auth/telegram/miniapp",
      failWith(401, "Please reopen the app", "init_data_expired")
    );
    act(() => ceyPassRequired());
    open("/dashboard?tab=wallet&ceypass=connected");
    expect(await screen.findByText("The wallet")).toBeTruthy();
    expect(await screen.findByText("CeyPass connected")).toBeTruthy();
  });

  it("back from CeyPass with an error: shows it on the gate", async () => {
    act(() => ceyPassRequired());
    open("/dashboard?tab=wallet&ceypass_error=ceypass_in_use");
    expect((await screen.findByRole("alert")).textContent).toBe(
      "That CeyPass account is already used by another Bitcoin Deepa account."
    );
  });

  it("never shows on the web", async () => {
    setPlatform(webPlatform());
    act(() => ceyPassRequired());
    open();
    expect(await screen.findByText("The wallet")).toBeTruthy();
  });

  describe("on the web, once Bitcoin Deepa lost access (revoked on CeyPass)", () => {
    beforeEach(async () => {
      setPlatform(webPlatform());
      await signInWeb();
      backend(
        "GET",
        "/user/me",
        userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "needs_reconnect" })
      );
    });

    it("asks them to connect again instead of showing the app, then goes to CeyPass", async () => {
      const connects = backend("POST", "/auth/ceypass/connect", {
        url: "https://api.test/auth/ceypass/web-start?t=one-time",
      });
      const { user } = open();
      expect(await screen.findByRole("heading", { name: "Connect CeyPass again" })).toBeTruthy();
      expect(
        screen.getByText(
          "Bitcoin Deepa lost access to your CeyPass account. Connect it again to keep going."
        )
      ).toBeTruthy();
      expect(screen.queryByText("The wallet")).toBeNull();
      // No bot chat on the web: they may not use Telegram
      expect(screen.queryByRole("button", { name: "Open the bot chat" })).toBeNull();
      await user.click(screen.getByRole("button", { name: "Connect CeyPass" }));
      await waitFor(() =>
        expect(window.location.assign).toHaveBeenCalledWith(
          "https://api.test/auth/ceypass/web-start?t=one-time"
        )
      );
      expect(connects[0].body).toEqual({ return_to: "/dashboard?tab=wallet" });
    });

    it("can log out from there", async () => {
      const logouts = backend("POST", "/auth/logout", () => new Response(null, { status: 204 }));
      const { user } = open();
      await user.click(await screen.findByRole("button", { name: "Log out" }));
      await waitFor(() => expect(logouts).toHaveLength(1));
    });

    it("back from CeyPass connected: lets them in and drops the parameter", async () => {
      backend("GET", "/user/me", userMe({ ceypass_link_id: "lnk_abcdefgh12" }));
      open("/dashboard?tab=wallet&ceypass=connected");
      expect(await screen.findByText("The wallet")).toBeTruthy();
      expect(await screen.findByText("CeyPass connected")).toBeTruthy();
      expect(replaceState).toHaveBeenCalledWith(null, "", "/dashboard?tab=wallet");
    });

    it("lets a connected web member in", async () => {
      backend("GET", "/user/me", userMe({ ceypass_link_id: "lnk_abcdefgh12" }));
      open();
      expect(await screen.findByText("The wallet")).toBeTruthy();
    });
  });

  describe("connect again (Bitcoin Deepa lost access to their CeyPass)", () => {
    it("says so when the login says reconnect", async () => {
      act(() => setCeyPassLogin({ status: "connect_required", reconnect: true }));
      open();
      expect(await screen.findByRole("heading", { name: "Connect CeyPass again" })).toBeTruthy();
      expect(
        screen.getByText(
          "Bitcoin Deepa lost access to your CeyPass account. Connect it again to keep going."
        )
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "Connect CeyPass" })).toBeTruthy();
    });

    it("says the Telegram account was removed from their CeyPass", async () => {
      act(() =>
        setCeyPassLogin({ status: "connect_required", reconnect: true, reason: "telegram_removed" })
      );
      open();
      expect(await screen.findByRole("heading", { name: "Connect CeyPass again" })).toBeTruthy();
      expect(
        screen.getByText(
          "This Telegram account is no longer on your CeyPass. Connect CeyPass again to add it back and keep going."
        )
      ).toBeTruthy();
      expect(screen.queryByText(/lost access/)).toBeNull();
    });

    it("says so after a reload, from the profile", async () => {
      await signInMiniApp();
      backend(
        "GET",
        "/user/me",
        userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "needs_reconnect" })
      );
      act(() => ceyPassRequired());
      open();
      expect(await screen.findByRole("heading", { name: "Connect CeyPass again" })).toBeTruthy();
    });
  });

  describe("an account on hold", () => {
    const expectOnHold = async () => {
      expect(await screen.findByRole("heading", { name: "Your account is on hold" })).toBeTruthy();
      expect(
        screen.getByText("Your CeyPass account is on hold. Contact support in the bot chat.")
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Connect CeyPass" })).toBeNull();
      // Support is in the bot chat, but it doesn't promise they can keep using it there
      expect(screen.getByRole("button", { name: "Contact support" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Open the bot chat" })).toBeNull();
      expect(screen.queryByText("You can still use Bitcoin Deepa in the bot chat")).toBeNull();
      expect(screen.queryByText("The wallet")).toBeNull();
    };

    /** The web: they may not use Telegram, so support is by email, and they can log out */
    const expectOnHoldOnWeb = async () => {
      expect(await screen.findByRole("heading", { name: "Your account is on hold" })).toBeTruthy();
      expect(
        screen.getByText(
          "Your CeyPass account is on hold. Email us at support@bitcoindeepa.com and we'll help."
        )
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Connect CeyPass" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Contact support" })).toBeNull();
      expect(screen.getByRole("button", { name: "Email support" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
      expect(screen.queryByText("The wallet")).toBeNull();
    };

    it("on the web, Email support opens their mail app", async () => {
      setPlatform(webPlatform());
      await signInWeb();
      backend(
        "GET",
        "/user/me",
        userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "on_hold" })
      );
      const { user } = open();
      await user.click(await screen.findByRole("button", { name: "Email support" }));
      expect(window.location.assign).toHaveBeenCalledWith("mailto:support@bitcoindeepa.com");
    });

    it("from the login: no Connect, their account and support still there", async () => {
      await signInMiniApp();
      act(() => setCeyPassLogin({ status: "on_hold" }));
      open();
      await expectOnHold();
      const panel = await screen.findByRole("region", { name: "Your account" });
      expect(panel.textContent).toContain("50,000 sats");
    });

    it("shows even while the backend doesn't require CeyPass", async () => {
      backend("GET", "/auth/ceypass", { enabled: true, required: false });
      act(() => setCeyPassLogin({ status: "on_hold" }));
      open();
      await expectOnHold();
    });

    it("when any call answers 403 account_on_hold", async () => {
      backend("POST", "/sell/quote", failWith(403, "On hold", "account_on_hold"));
      act(() => setCeyPassLogin({ status: "connected" }));
      open();
      expect(await screen.findByText("The wallet")).toBeTruthy();
      await act(async () => {
        await fetchy.post("/sell/quote", { sats: 1 }).catch(() => {});
      });
      await expectOnHold();
    });

    it("on the web too: a 403 account_on_hold", async () => {
      setPlatform(webPlatform());
      backend("POST", "/sell/quote", failWith(403, "On hold", "account_on_hold"));
      open();
      expect(await screen.findByText("The wallet")).toBeTruthy();
      await act(async () => {
        await fetchy.post("/sell/quote", { sats: 1 }).catch(() => {});
      });
      await expectOnHoldOnWeb();
    });

    it("Contact support opens the bot chat", async () => {
      const platform = setPlatform(telegramPlatform());
      act(() => setCeyPassLogin({ status: "on_hold" }));
      const { user } = open();
      await user.click(await screen.findByRole("button", { name: "Contact support" }));
      expect(platform.openTelegramLink).toHaveBeenCalledWith(TELEGRAM_BOT_URL);
    });

    it("on the web: lets them back in once the profile says it's over, without a reload", async () => {
      setPlatform(webPlatform());
      await signInWeb();
      const held = userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "on_hold" });
      const profile = backend("GET", "/user/me", held);
      backend("POST", "/sell/quote", failWith(403, "On hold", "account_on_hold"));
      open();
      expect(await screen.findByRole("heading", { name: "Your account is on hold" })).toBeTruthy();
      await act(async () => {
        await fetchy.post("/sell/quote", { sats: 1 }).catch(() => {});
      });
      // Still held when asked again
      const asked = profile.length;
      act(() => window.dispatchEvent(new Event("focus")));
      await waitFor(() => expect(profile.length).toBeGreaterThan(asked));
      expect(screen.getByRole("heading", { name: "Your account is on hold" })).toBeTruthy();
      // CeyPass restored it: the next ask lets them in
      backend(
        "GET",
        "/user/me",
        userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: null })
      );
      act(() => window.dispatchEvent(new Event("focus")));
      expect(await screen.findByText("The wallet")).toBeTruthy();
    });

    it("in the Mini App: a held login lifts once the profile says it's over", async () => {
      await signInMiniApp();
      backend(
        "GET",
        "/user/me",
        userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: null })
      );
      act(() => setCeyPassLogin({ status: "on_hold" }));
      open();
      expect(await screen.findByText("The wallet")).toBeTruthy();
    });

    it("a profile from before the 403 doesn't lift it", async () => {
      setPlatform(webPlatform());
      await signInWeb();
      backend("POST", "/sell/quote", failWith(403, "On hold", "account_on_hold"));
      // The profile is loaded and fine...
      open();
      expect(await screen.findByText("The wallet")).toBeTruthy();
      // ...then a call answers 403, and the fresh profile doesn't answer yet
      let asked = 0;
      server.use(
        http.get(`${API}/user/me`, async () => {
          asked += 1;
          await delay("infinite");
          return HttpResponse.json({});
        })
      );
      await act(async () => {
        await fetchy.post("/sell/quote", { sats: 1 }).catch(() => {});
      });
      await waitFor(() => expect(asked).toBeGreaterThan(0));
      // The cached fine profile (from before the 403) doesn't let them in
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.getByRole("heading", { name: "Your account is on hold" })).toBeTruthy();
      expect(screen.queryByText("The wallet")).toBeNull();
    });

    it("asks again every 30 seconds while on hold", async () => {
      const every = vi.spyOn(window, "setInterval");
      act(() => setCeyPassLogin({ status: "on_hold" }));
      open();
      expect(await screen.findByRole("heading", { name: "Your account is on hold" })).toBeTruthy();
      expect(every).toHaveBeenCalledWith(expect.any(Function), ON_HOLD_RECHECK_MS);
      every.mockRestore();
    });

    it("on the web too: from the profile", async () => {
      setPlatform(webPlatform());
      await signInWeb();
      backend(
        "GET",
        "/user/me",
        userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "on_hold" })
      );
      open();
      await expectOnHoldOnWeb();
    });
  });

  describe("what a gated member can still do", () => {
    beforeEach(async () => {
      await signInMiniApp();
      act(() => setCeyPassLogin({ status: "connect_required" }));
    });

    it("shows their balance, read-only", async () => {
      open();
      const panel = await screen.findByRole("region", { name: "Your account" });
      expect(panel.textContent).toContain("50,000 sats");
      expect(panel.textContent).toContain("රු. 15,000.00");
      expect(screen.queryByRole("button", { name: "Cancel my plan" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Cancel my sale/ })).toBeNull();
    });

    it("cancels their plan after a confirm, so PayHere stops charging", async () => {
      const platform = setPlatform(telegramPlatform());
      account({ plan: PLAN });
      const cancels = backend("POST", "/subscription/cancel", {});
      const { user } = open();
      await user.click(await screen.findByRole("button", { name: "Cancel my plan" }));
      expect(platform.confirm).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Cancel plan?" })
      );
      await waitFor(() => expect(cancels).toHaveLength(1));
      expect(await screen.findByText("Plan cancelled")).toBeTruthy();
    });

    it("keeps the plan when they don't confirm", async () => {
      setPlatform(telegramPlatform({ confirm: vi.fn(async () => false) }));
      account({ plan: PLAN });
      const cancels = backend("POST", "/subscription/cancel", {});
      const { user } = open();
      await user.click(await screen.findByRole("button", { name: "Cancel my plan" }));
      expect(cancels).toHaveLength(0);
    });

    it("offers no cancel for a plan that isn't active", async () => {
      account({ plan: { ...PLAN, is_active: false } });
      open();
      await screen.findByRole("region", { name: "Your account" });
      expect(screen.queryByRole("button", { name: "Cancel my plan" })).toBeNull();
    });

    it.each(["COLLECTING", "QUOTED"] as const)(
      "cancels an unpaid sale (%s) after a confirm",
      async (status) => {
        account({ orders: [sellOrder({ status })] });
        const cancels = backend("POST", "/sell/orders/ord_1/cancel", () =>
          sellOrder({ status: "EXPIRED" })
        );
        const { user } = open();
        await user.click(
          await screen.findByRole("button", { name: "Cancel my sale of 100,000 sats" })
        );
        await waitFor(() => expect(cancels).toHaveLength(1));
      }
    );

    it("offers nothing for a sale that's already done", async () => {
      account({ orders: [sellOrder({ status: "COMPLETED" })] });
      open();
      await screen.findByRole("region", { name: "Your account" });
      expect(screen.queryByRole("button", { name: /Cancel my sale/ })).toBeNull();
    });
  });
});
