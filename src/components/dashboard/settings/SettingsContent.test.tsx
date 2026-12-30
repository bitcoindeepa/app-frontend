// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { userMe } from "@/test/fixtures";
import { INIT_DATA, setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { miniAppLogin, signInMiniApp, signInWeb, signOut } from "@/test/session";
import { getSessionSnapshot } from "@/lib/auth";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { SettingsContent } from "@/components/dashboard/settings/SettingsContent";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const theme = vi.hoisted(() => ({ preference: "auto", setPreference: vi.fn() }));
const install = vi.hoisted(() => ({ kind: null as "prompt" | "ios" | null }));
vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/context/theme", () => ({ useTheme: () => theme }));
vi.mock("@/pwa", () => ({
  useInstallKind: () => install.kind,
  InstallButton: () => <button type="button">Install the app</button>,
}));
// Sections with tests of their own
vi.mock("@/components/dashboard/settings/PasskeySection", () => ({ PasskeySection: () => null }));
vi.mock("@/components/dashboard/settings/PayoutAccountSection", () => ({
  PayoutAccountSection: () => null,
}));
vi.mock("@/components/dashboard/settings/CeyPassRow", () => ({
  CeyPassRow: () => <p>CeyPass row</p>,
}));

startBackend();

/** Renders settings for a member with this profile and KYC status */
async function open({ profile = userMe(), kyc = "APPROVED", onNavigate = vi.fn() } = {}) {
  const me = backend("GET", "/user/me", profile);
  backend("GET", "/user/kyc/status", { status: kyc });
  backend("GET", "/auth/ceypass", { enabled: true });
  backend("GET", "/subscription/current", failWith(404, "No subscription"));
  const view = renderScreen(<SettingsContent onNavigate={onNavigate} />);
  await waitFor(() => expect(me.length).toBeGreaterThan(0));
  await screen.findByText("Nimal Silva");
  return { ...view, onNavigate };
}

beforeEach(async () => {
  signOut();
  setPlatform(webPlatform());
  stubLocation("/dashboard/profile");
  localStorage.clear();
  router.push.mockReset();
  router.replace.mockReset();
  theme.setPreference.mockReset();
  install.kind = null;
  await signInWeb();
});

afterEach(() => {
  // the balance-hidden choice is shared by every screen: leave it showing
  const hide = screen.queryByRole("switch", { name: "Hide balances" });
  if (hide?.getAttribute("aria-checked") === "true") act(() => hide.click());
});

describe("SettingsContent", () => {
  it("web: one Telegram row, with what's to add counted and listed inside", async () => {
    let offered = [
      { telegram_id: "100000061", username: "kamal_tg" },
      { telegram_id: "100000062", username: null },
    ];
    let wallets = [{ id: "w1", kind: "telegram", label: "@nimal_tg", selected: true }];
    backend("GET", "/wallets", () => ({ wallets, selected_wallet_id: "w1" }));
    backend("GET", "/wallets/telegram-offers", () => ({
      offers: offered,
      open_in_telegram: [{ telegram_id: "100000063", username: "savings_tg" }],
    }));
    const adds = backend("POST", "/wallets/telegram-offers/100000061/add", () => {
      offered = offered.slice(1);
      wallets = [...wallets, { id: "w2", kind: "telegram", label: "@kamal_tg", selected: false }];
      return { added: true };
    });
    // Said Not now to on the wallet: still here
    localStorage.setItem("bd:telegram-offers-dismissed", JSON.stringify(["100000061"]));
    const { user } = await open({ profile: userMe({ telegram_id: "777" }) });

    const row = await screen.findByRole("button", { name: /^Telegram.*3 to add/ });
    expect(row.textContent).toContain("@nimal_tg");
    expect(screen.queryByText("@kamal_tg")).toBeNull();

    await user.click(row);
    const sheet = within(await screen.findByRole("dialog", { name: "Telegram" }));
    expect(sheet.getByText("@nimal_tg")).toBeTruthy();
    expect(sheet.getByRole("button", { name: "Add a Telegram account as a wallet" })).toBeTruthy();
    // Holds sats: only the Mini App can add it
    const link = sheet.getByRole("link", { name: "Open Telegram to add @savings_tg" });
    expect(link.getAttribute("href")).toBe(TELEGRAM_MINI_APP_URL);

    await user.click(sheet.getByRole("button", { name: "Add @kamal_tg as a wallet" }));
    await waitFor(() => expect(adds).toHaveLength(1));
    // Still listed, as added
    await waitFor(() =>
      expect(sheet.queryByRole("button", { name: "Add @kamal_tg as a wallet" })).toBeNull()
    );
    await waitFor(() => expect(sheet.getAllByText("Added")).toHaveLength(2));
  });

  it("web: only one, shown as it is with nothing to open", async () => {
    backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
    backend("GET", "/wallets/telegram-offers", {
      offers: [{ telegram_id: "100000061", username: "kamal_tg" }],
      open_in_telegram: [],
    });
    await open();
    expect(await screen.findByRole("button", { name: "Add @kamal_tg as a wallet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Telegram/ })).toBeNull();
    // Adding it links Telegram too
    expect(screen.queryByRole("link", { name: "Link Telegram" })).toBeNull();
  });

  it("web: no Link while the accounts to add are still loading", async () => {
    let answer!: () => void;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    const wallets = backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
    const reads = backend("GET", "/wallets/telegram-offers", async () => {
      await gate;
      return { offers: [{ telegram_id: "100000061", username: "kamal_tg" }] };
    });
    await open();
    await waitFor(() => expect(wallets.length * reads.length).toBeGreaterThan(0));
    // Time for the wallets and the profile to show
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(screen.queryByRole("link", { name: "Link Telegram" })).toBeNull();
    answer();
    expect(await screen.findByRole("button", { name: "Add @kamal_tg as a wallet" })).toBeTruthy();
  });

  it("web: nothing to list yet, the row links Telegram directly", async () => {
    backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
    backend("GET", "/wallets/telegram-offers", { offers: [], open_in_telegram: [] });
    await open();
    expect(await screen.findByRole("link", { name: "Link Telegram" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Telegram/ })).toBeNull();
  });

  it("Mini App: no Telegram offers here (web only)", async () => {
    const reads = backend("GET", "/wallets/telegram-offers", { offers: [] });
    await signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    await open();
    await screen.findByText("Hide balances");
    expect(reads).toHaveLength(0);
  });

  it("offers to connect CeyPass", async () => {
    await open();
    expect(await screen.findByText("CeyPass row")).toBeTruthy();
  });

  describe("the profile", () => {
    it("shows the member's name, our @username and that they are verified", async () => {
      await open();
      expect(screen.getByText("Nimal Silva")).toBeTruthy();
      expect(screen.getAllByText("@nimal").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Verified").length).toBeGreaterThan(0);
      expect(screen.getByText("Your identity is verified")).toBeTruthy();
    });

    it("offers an unverified member to verify, closing the sheet on the way", async () => {
      const { user, onNavigate } = await open({ kyc: "NOT_STARTED" });
      expect(await screen.findByText("Not verified")).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "Verify" }));

      expect(onNavigate).toHaveBeenCalledTimes(1);
      expect(router.push).toHaveBeenCalledExactlyOnceWith("/verification");
    });

    it.each([
      ["IN_PROGRESS", "Started. Finish it to buy and sell", "Continue"],
      ["DECLINED", "Declined. You can try again", "Verify"],
    ])("says where a %s verification stands", async (kyc, text, cta) => {
      await open({ kyc });
      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.getByRole("button", { name: cta })).toBeTruthy();
    });

    it("has nothing to press while the verification is in review", async () => {
      await open({ kyc: "IN_REVIEW" });
      expect(await screen.findByText("In review")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^(Verify|Continue)$/ })).toBeNull();
    });

    it("offers to set up a username to a member without one", async () => {
      backend("GET", "/user/username/availability", { available: true, reason: null });
      const { user } = await open({ profile: userMe({ username: null }) });
      expect(screen.getByText("So others can send you sats")).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "Set up" }));
      expect(await screen.findByRole("dialog", { name: "Your username" })).toBeTruthy();
    });

    it("lets a member with a username copy it, not change it", async () => {
      await open();
      expect(screen.getByRole("button", { name: "Copy username" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Set up" })).toBeNull();
    });

    it.each([
      ["web", webPlatform, signInWeb],
      ["Telegram", telegramPlatform, signInMiniApp],
    ] as const)("shows their email (%s)", async (_, platform, signIn) => {
      signOut();
      setPlatform(platform());
      await signIn();
      await open();
      expect(screen.getByText("Email")).toBeTruthy();
      expect(screen.getByText("nimal@example.com")).toBeTruthy();
    });

    it("has no email row when there's no email to show", async () => {
      await open({ profile: userMe({ email: null }) });
      expect(screen.queryByText("Email")).toBeNull();
    });

    it("opens the picture picker", async () => {
      const { user } = await open();
      await user.click(screen.getByRole("button", { name: "Change profile picture" }));
      expect(await screen.findByRole("dialog", { name: "Profile picture" })).toBeTruthy();
    });
  });

  describe("preferences", () => {
    it("changes the appearance", async () => {
      const { user } = await open();
      await user.click(screen.getByRole("button", { name: "Dark" }));
      expect(theme.setPreference).toHaveBeenCalledExactlyOnceWith("dark");
    });

    it("hides balances everywhere, and remembers it", async () => {
      const { user } = await open();
      const hide = screen.getByRole("switch", { name: "Hide balances" });
      expect(hide.getAttribute("aria-checked")).toBe("false");

      await user.click(hide);

      expect(hide.getAttribute("aria-checked")).toBe("true");
      expect(localStorage.getItem("bitcoin-deepa-balance-hidden")).toBe("true");
    });

    it("offers to install the app only in a browser that can", async () => {
      await open();
      expect(screen.queryByRole("button", { name: "Install the app" })).toBeNull();
    });

    it("shows the install button where the browser supports it", async () => {
      install.kind = "prompt";
      await open();
      expect(screen.getByRole("button", { name: "Install the app" })).toBeTruthy();
    });
  });

  describe("logging out", () => {
    it("ends this session and goes to the sign-in page", async () => {
      const logouts = backend("POST", "/auth/logout");
      const { user, onNavigate } = await open();

      await user.click(screen.getByRole("button", { name: "Log out" }));

      await waitFor(() => expect(getSessionSnapshot().status).toBe("unauthenticated"));
      expect(logouts).toHaveLength(1);
      expect(onNavigate).toHaveBeenCalledTimes(1);
      expect(router.replace).toHaveBeenCalledExactlyOnceWith("/");
    });

    it("ends every session with “Log out of all devices”", async () => {
      const everywhere = backend("POST", "/auth/logout-all");
      const here = backend("POST", "/auth/logout");
      const { user } = await open();

      await user.click(screen.getByRole("button", { name: /Log out of all devices/ }));

      await waitFor(() => expect(getSessionSnapshot().status).toBe("unauthenticated"));
      expect(everywhere).toHaveLength(1);
      expect(here).toHaveLength(0);
    });

    it("asks before “Log out of all devices”, and Cancel keeps every session", async () => {
      const platform = setPlatform(webPlatform());
      vi.mocked(platform.confirm).mockResolvedValueOnce(false);
      const everywhere = backend("POST", "/auth/logout-all");
      const { user } = await open();

      await user.click(screen.getByRole("button", { name: /Log out of all devices/ }));

      await waitFor(() =>
        expect(platform.confirm).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Log out of all devices?",
            message:
              "This logs you out on every phone and browser, this one too. You'll need to log in again.",
            confirmText: "Log out everywhere",
            destructive: true,
          })
        )
      );
      expect(everywhere).toHaveLength(0);
      expect(getSessionSnapshot().status).toBe("authenticated");
    });

    it("says the member is still logged in when the backend doesn't confirm", async () => {
      backend("POST", "/auth/logout-all", failWith(500, "Something went wrong"));
      const { user } = await open();

      await user.click(screen.getByRole("button", { name: /Log out of all devices/ }));

      expect(await screen.findByText("Couldn't log out")).toBeTruthy();
      expect(
        screen.getByText("Check your connection and try again. You're still logged in.")
      ).toBeTruthy();
      expect(getSessionSnapshot().status).toBe("authenticated");
      expect(router.replace).not.toHaveBeenCalled();
    });

    it("in the Mini App, offers only “Log out of all devices”, and no install", async () => {
      signOut();
      const platform = setPlatform(telegramPlatform());
      await signInMiniApp();
      install.kind = "prompt";
      const everywhere = backend("POST", "/auth/logout-all");
      const { user } = await open();

      expect(screen.queryByRole("button", { name: "Log out" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Install the app" })).toBeNull();
      // CeyPass connects from the Mini App too (in its webview)
      expect(await screen.findByText("CeyPass row")).toBeTruthy();

      expect(screen.getByText("Ends every session on other phones and browsers")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: /Log out of all devices/ }));
      expect(platform.confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "This logs you out on every other phone and browser. You stay logged in here.",
        })
      );
      await waitFor(() => expect(everywhere).toHaveLength(1));
      expect(everywhere[0].headers.get("Authorization")).toBe("Bearer session-token");
    });

    it("in the Mini App, signs in again right after logging out of all devices, and stays", async () => {
      signOut();
      setPlatform(telegramPlatform());
      await signInMiniApp();
      backend("POST", "/auth/logout-all");
      const logins = backend("POST", "/auth/telegram/miniapp", () => miniAppLogin());
      const { user } = await open();

      await user.click(screen.getByRole("button", { name: /Log out of all devices/ }));

      expect(await screen.findByText("Logged out of all other devices")).toBeTruthy();
      expect(logins).toHaveLength(1);
      expect(logins[0].body).toMatchObject({ initData: INIT_DATA });
      expect(getSessionSnapshot().status).toBe("authenticated");
      expect(router.replace).not.toHaveBeenCalled();
    });

    it("in the Mini App, a sign-in refused (too old) leaves it to the reopen screen", async () => {
      signOut();
      setPlatform(telegramPlatform());
      await signInMiniApp();
      backend("POST", "/auth/logout-all");
      const logins = backend(
        "POST",
        "/auth/telegram/miniapp",
        failWith(401, "Please reopen the app", "init_data_expired")
      );
      const { user } = await open();

      await user.click(screen.getByRole("button", { name: /Log out of all devices/ }));

      await waitFor(() => expect(logins).toHaveLength(1));
      expect(getSessionSnapshot().status).toBe("unauthenticated");
      expect(screen.queryByText("Logged out of all other devices")).toBeNull();
    });
  });
});
