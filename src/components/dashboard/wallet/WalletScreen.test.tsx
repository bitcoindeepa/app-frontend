// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { userMe, walletSummary } from "@/test/fixtures";
import { INIT_DATA, setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb, signOut } from "@/test/session";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { WALLET_SETUP_TEXT } from "@/components/dashboard/wallet/WalletSetup";
import type { DCSummary } from "@/lib/types";
import { WalletScreen } from "@/components/dashboard/wallet/WalletScreen";
import { getAppLockSnapshot, unlockApp } from "@/lib/app-lock";
import { OFFER_GONE_MESSAGE } from "@/hooks/query/useTelegramOffers";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const sheets = vi.hoisted(() => ({
  openTrade: vi.fn(),
  openSend: vi.fn(),
  openPayInvoice: vi.fn(),
  openAddBank: vi.fn(),
  openCalculator: vi.fn(),
  openSettings: vi.fn(),
}));
vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/dashboard/sheets", () => ({ useSheets: () => sheets }));
// Drawn on a canvas, which jsdom doesn't have
vi.mock("@/components/dashboard/wallet/PortfolioChart", () => ({ PortfolioChart: () => null }));
// The rolling digits, as plain text
vi.mock("@/components/motion/number-ticker", () => ({
  NumberTicker: ({
    value,
    prefix = "",
    suffix = "",
    format,
  }: {
    value: number;
    prefix?: string;
    suffix?: string;
    format?: (value: number) => string;
  }) => <span>{`${prefix}${format ? format(Math.round(value)) : value}${suffix}`}</span>,
}));

startBackend();

const VERIFIED_BANK = {
  id: "acc_1",
  bankCode: 7010,
  bankName: "Bank of Ceylon",
  accountNumber: "•••• 6789",
  accountName: "Nimal Silva",
  status: "VERIFIED",
  rejectionReason: null,
  createdAt: "2026-11-01T04:00:00Z",
  reviewedAt: null,
};

/** A plan charge in GET /transaction/list */
const charge = (id: string, created_at: string, status = "SUCCESS") => ({
  type: "BUY",
  payhere_pay_id: id,
  created_at,
  satoshis_purchased: "3200",
  btc_price_at_purchase: "30000000",
  gross_amount: "1000",
  net_amount: "960",
  package_name: "Shrimp",
  kind: "RECURRING",
  status,
  settled: true,
});

/**
 * What the backend says about the member. By default: fully set up, with
 * 50,000 sats worth 15,000.00, up 1.2% today, and no plan.
 */
function member({
  summary = {} as Partial<DCSummary> | (() => Response),
  kyc = "APPROVED",
  accounts = [VERIFIED_BANK] as unknown[],
  username = "nimal" as string | null,
  plan = false,
  charges = [] as unknown[],
  ceypassLinkId = null as string | null,
} = {}) {
  backend(
    "GET",
    "/transaction/dca-summary",
    (typeof summary === "function" ? summary : walletSummary(summary)) as never
  );
  backend("GET", "/transaction/list", { transactions: charges, has_more: false });
  backend("GET", "/user/kyc/status", { status: kyc });
  backend("GET", "/bank-accounts", accounts);
  backend("GET", "/user/me", userMe({ username, ceypass_link_id: ceypassLinkId }));
  backend("GET", "/user/username/availability", { available: true, reason: null });
  backend("GET", "/subscription/current", () =>
    plan
      ? Response.json({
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
        })
      : Response.json({ message: "No subscription" }, { status: 404 })
  );
}

/** Renders the wallet and waits for its numbers and the plan card */
async function open() {
  const view = renderScreen(<WalletScreen />);
  await screen.findByRole("button", { name: /^Balance/ });
  await screen.findByRole("button", { name: /No active DCA plan|Active/ });
  return view;
}

const balance = () => screen.getByRole("button", { name: /^Balance/ });
const hero = () => balance().parentElement as HTMLElement;
let assign: ReturnType<typeof stubLocation>["assign"];
const step = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`) }) as HTMLButtonElement;

beforeEach(async () => {
  signOut();
  setPlatform(webPlatform());
  assign = stubLocation("/dashboard").assign;
  localStorage.clear();
  sessionStorage.clear();
  router.push.mockReset();
  Object.values(sheets).forEach((spy) => spy.mockReset());
  await signInWeb();
});

afterEach(() => {
  // these choices are shared by every screen: leave them at their defaults
  const show = screen.queryByRole("button", { name: "Show balances" });
  if (show) act(() => show.click());
  const rupees = screen.queryByRole("button", { name: "Show values in rupees" });
  if (rupees) act(() => rupees.click());
});

describe("the wallet", () => {
  describe("the total", () => {
    it("shows the balance in sats, BTC and rupees, and today's change", async () => {
      member();
      await open();
      expect(balance().getAttribute("aria-label")).toBe("Balance 50,000 sats. Tap to switch units");
      expect(hero().textContent).toContain("50,000 sats");
      expect(hero().textContent).toContain("₿ 0.000500 BTC");
      expect(hero().textContent).toContain("≈ රු. 15,000.00");
      // 1.2% of 15,000.00
      expect(hero().textContent).toContain("රු. 180.00  (+1.20%) Last 24h");
    });

    it("swaps the big number between sats and rupees on a tap", async () => {
      member();
      const { user } = await open();

      await user.click(balance());

      expect(balance().getAttribute("aria-label")).toBe(
        "Balance රු. 15,000.00. Tap to switch units"
      );
      expect(balance().textContent).toContain("15,000.00");
    });

    it("shows dollars on request, at the backend's rate", async () => {
      member();
      const { user } = await open();

      await user.click(screen.getByRole("button", { name: "Show values in US dollars" }));

      // 15,000 LKR at 30M LKR and 100K USD per BTC
      expect(balance().getAttribute("aria-label")).toBe("Balance $50. Tap to switch units");
      expect(localStorage.getItem("bitcoin-deepa-display-currency")).toBe("USD");
    });

    it("can't switch to dollars while the dollar price is unknown", async () => {
      member({ summary: { current_btc_price: { lkr: 30_000_000 } as never } });
      await open();
      expect(
        (screen.getByRole("button", { name: "Show values in US dollars" }) as HTMLButtonElement)
          .disabled
      ).toBe(true);
    });

    it("says how much is locked in savings pots", async () => {
      member({
        summary: { total_balance: 50_000, spendable_balance: 30_000, pot_balance: 20_000 },
      });
      await open();
      // 20,000 of 50,000 sats, at the same rate as the 15,000.00 total
      expect(hero().textContent).toContain("20,000 sats in savings pots");
      expect(hero().textContent).toContain("≈ රු. 6,000.00");
    });

    it("says the balance is unavailable instead of showing a zero", async () => {
      member({ summary: { balance_available: false, total_balance: 0, total_lkr: "0" } });
      renderScreen(<WalletScreen />);
      expect(await screen.findByText("Balance unavailable")).toBeTruthy();
      expect(
        screen.getByText("Couldn't reach your wallet. Try again in a few minutes.")
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Balance/ })).toBeNull();
    });

    it("encourages a member with no sats yet, without a change figure", async () => {
      member({
        summary: { total_balance: 0, total_lkr: "0", spendable_balance: 0, "24_hr_change": 0 },
      });
      await open();
      expect(screen.getByText("Your first sats are one tap away")).toBeTruthy();
      expect(hero().textContent).not.toContain("Last 24h");
    });

    it("hides every amount when balances are hidden, and remembers it", async () => {
      member({ summary: { pot_balance: 20_000, spendable_balance: 30_000 } });
      const { user } = await open();

      await user.click(screen.getAllByRole("button", { name: "Hide balances" })[0]);

      expect(balance().textContent).toBe("**** sats");
      expect(hero().textContent?.replace("Last 24h", "")).not.toMatch(/\d/);
      // the wording around the numbers stays
      expect(hero().textContent).toContain("in savings pots");
      expect(hero().textContent).toContain("Last 24h");
      expect(localStorage.getItem("bitcoin-deepa-balance-hidden")).toBe("true");
    });

    it("opens the calculator", async () => {
      member();
      const { user } = await open();
      await user.click(screen.getByRole("button", { name: "Open calculator" }));
      expect(sheets.openCalculator).toHaveBeenCalledTimes(1);
    });
  });

  describe("quick actions", () => {
    it("open the buy, sell, send and pay invoice sheets", async () => {
      member();
      const { user } = await open();
      const actions = within(screen.getByRole("group", { name: "Quick actions" }));

      await user.click(actions.getByRole("button", { name: "Buy" }));
      await user.click(actions.getByRole("button", { name: "Sell" }));
      await user.click(actions.getByRole("button", { name: "Send" }));
      await user.click(actions.getByRole("button", { name: "Pay a Lightning invoice" }));

      expect(sheets.openTrade.mock.calls).toEqual([["buy"], ["sell"]]);
      expect(sheets.openSend).toHaveBeenCalledTimes(1);
      expect(sheets.openPayInvoice).toHaveBeenCalledTimes(1);
    });

    it("show Request as coming soon", async () => {
      member();
      await open();
      expect(
        (screen.getByRole("button", { name: "Request, coming soon" }) as HTMLButtonElement).disabled
      ).toBe(true);
    });
  });

  describe("getting started", () => {
    it("isn't shown to a member who has done everything", async () => {
      member();
      await open();
      await waitFor(() => expect(screen.getByText("My plan")).toBeTruthy());
      expect(screen.queryByText("Get started")).toBeNull();
    });

    it("lists what a new member still has to do, and takes them there", async () => {
      member({
        kyc: "NOT_STARTED",
        accounts: [],
        username: null,
        summary: { total_balance: 0, total_lkr: "0", spendable_balance: 0 },
      });
      const { user } = await open();

      expect(await screen.findByText("Four steps to get set up")).toBeTruthy();
      expect(screen.getByText("0 of 4 done")).toBeTruthy();

      await user.click(step("Verify your identity"));
      expect(router.push).toHaveBeenLastCalledWith("/verification");

      await user.click(step("Get your first sats"));
      expect(sheets.openTrade).toHaveBeenCalledExactlyOnceWith("buy");

      // the bank form needs a verified identity: that comes first
      await user.click(step("Add a bank account"));
      expect(sheets.openAddBank).not.toHaveBeenCalled();
      expect(router.push).toHaveBeenCalledTimes(2);

      await user.click(step("Set up your username"));
      expect(await screen.findByRole("dialog", { name: "Your username" })).toBeTruthy();
    });

    it("ticks off what is done, and opens the bank form for a verified member", async () => {
      member({ accounts: [], username: null });
      const { user } = await open();

      expect(await screen.findByText("Halfway there, 2 to go")).toBeTruthy();
      expect(step("Verify your identity").disabled).toBe(true);
      expect(step("Get your first sats").disabled).toBe(true);

      await user.click(step("Add a bank account"));
      expect(sheets.openAddBank).toHaveBeenCalledTimes(1);
    });

    it("counts a bank account that is still in review as added", async () => {
      member({ accounts: [{ ...VERIFIED_BANK, status: "PENDING_REVIEW" }], username: null });
      await open();
      expect(await screen.findByText("Almost there, 1 to go")).toBeTruthy();
      expect(step("Add a bank account").disabled).toBe(true);
    });
  });

  describe("confirming the email (CeyPass)", () => {
    it("asks a member who isn't connected or verified, and goes to CeyPass", async () => {
      backend("GET", "/auth/ceypass", { enabled: true, kyc: true });
      member({ kyc: "NOT_STARTED" });
      const seen = backend("POST", "/auth/ceypass/connect", { url: "https://pass.test/go" });
      const { user } = await open();

      expect(await screen.findByText("3 of 5 done")).toBeTruthy();
      await user.click(step("Confirm your email"));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pass.test/go"));
      expect(seen[0].body).toEqual({ return_to: "/dashboard/profile" });
    });

    it("leaves it out for a member who is verified already", async () => {
      backend("GET", "/auth/ceypass", { enabled: true, kyc: true });
      member();
      await open();
      expect(await screen.findByText(/No active DCA plan/)).toBeTruthy();
      expect(screen.queryByText(/to go/)).toBeNull();
    });

    it("leaves it out while verification isn't on CeyPass (sign-in only)", async () => {
      backend("GET", "/auth/ceypass", { enabled: true, kyc: false });
      member({ kyc: "NOT_STARTED" });
      await open();
      expect(await screen.findByRole("button", { name: /^Verify your identity/ })).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Confirm your email/ })).toBeNull();
    });

    it("ticks it off once connected", async () => {
      backend("GET", "/auth/ceypass", { enabled: true, kyc: true });
      member({ username: null, ceypassLinkId: "lnk_1" });
      await open();
      expect(await screen.findByText("Almost there, 1 to go")).toBeTruthy();
      expect(step("Confirm your email").disabled).toBe(true);
    });

    it("sends this launch's initData from the Mini App, and says to reopen when it's too old", async () => {
      setPlatform(telegramPlatform());
      backend("GET", "/auth/ceypass", { enabled: true, kyc: true });
      member({ kyc: "NOT_STARTED" });
      const seen = backend("POST", "/auth/ceypass/connect", () =>
        Response.json({ code: "miniapp_reopen_required", message: "Reopen" }, { status: 403 })
      );
      const { user } = await open();
      await user.click(await screen.findByRole("button", { name: /^Confirm your email/ }));
      expect(await screen.findByText("Close and reopen the app, then try again.")).toBeTruthy();
      expect(seen[0].body).toEqual({
        return_to: "/dashboard/profile",
        init_data: INIT_DATA,
        in_browser: true,
      });
    });

    it("says why it couldn't connect", async () => {
      backend("GET", "/auth/ceypass", { enabled: true, kyc: true });
      member({ kyc: "NOT_STARTED" });
      backend("POST", "/auth/ceypass/connect", () =>
        Response.json({ code: "rate_limited", message: "Too many" }, { status: 429 })
      );
      const { user } = await open();
      await user.click(await screen.findByRole("button", { name: /^Confirm your email/ }));
      expect(await screen.findByText("Couldn't confirm your email")).toBeTruthy();
      expect(assign).not.toHaveBeenCalled();
    });
  });

  describe("the plan", () => {
    it("invites a member without one to start, and goes to Plans", async () => {
      member();
      const { user } = await open();
      const card = await screen.findByRole("button", { name: /No active DCA plan/ });

      await user.click(card);
      expect(router.push).toHaveBeenCalledExactlyOnceWith("/dashboard/plans");
    });

    it("shows the plan with its last and next reward", async () => {
      member({
        plan: true,
        charges: [
          charge("pay_1", "2026-11-12T04:30:00Z"),
          charge("pay_2", "2026-11-19T04:30:00Z"),
          // a failed charge isn't a reward
          charge("pay_3", "2026-11-25T04:30:00Z", "FAILED"),
        ],
      });
      await open();
      expect(await screen.findByRole("button", { name: /Shrimp/ })).toBeTruthy();
      expect(screen.getByText("Active")).toBeTruthy();
      expect(await screen.findByText("19 Nov 2026")).toBeTruthy();
      expect(screen.getByText("3 Dec 2026")).toBeTruthy();
    });
  });

  describe("performance", () => {
    it("compares what was paid, fees included, with what it is worth now", async () => {
      member();
      await open();
      const performance = screen.getByText("Performance").closest("section") as HTMLElement;
      // 12,000.00 bought 40,000 sats, plus 480.00 in fees
      expect(performance.textContent).toContain("රු. 12,000.00");
      expect(performance.textContent).toContain("+ රු. 480.00 fees");
      // What it bought, in sats (no stray currency sign)
      expect(performance.textContent).toContain("40K sats");
      expect(performance.textContent).not.toContain("丰");
      // 40,000 sats are worth 12,000.00 at 30M: down by the fees
      expect(performance.textContent).toContain("−රු. 480.00 (−4%)");
      expect(performance.textContent).toContain("රු. 29.0M per BTC");
      expect(performance.textContent).toContain("රු. 30.0M per BTC");
    });

    it("shows dashes, not zeros, before the first buy", async () => {
      member({ summary: { dca: { balance: 0, spent: 0, fees: 0, avg_btc_price: 0 } } });
      await open();
      const performance = screen.getByText("Performance").closest("section") as HTMLElement;
      expect(performance.textContent).toContain("No buys yet");
      expect(performance.textContent).not.toContain("රු. 0.00");
      expect(performance.textContent).not.toMatch(/0\s*sats/);
    });
  });

  it("says the balance is unavailable, not zero, when the wallet can't be loaded at all", async () => {
    member({ summary: failWith(502, "Wallet unreachable") });
    renderScreen(<WalletScreen />);
    expect(await screen.findByText("Balance unavailable")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Balance/ })).toBeNull();
    expect(screen.queryByText(/0\s*sats/)).toBeNull();
    expect(screen.queryByText("Your first sats are one tap away")).toBeNull();
  });
});

describe("several wallets (one CeyPass account)", () => {
  const TG = { id: "w_tg", kind: "telegram", label: "@main_account" };
  const WEB = { id: "w_web", kind: "web", label: "Web wallet" };
  const list = (selected: string, wallets = [TG, WEB]) => ({
    wallets: wallets.map((w) => ({ ...w, selected: w.id === selected })),
    selected_wallet_id: selected,
  });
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
    wallet_id: "w_tg",
  };

  it("web: switches this tab's wallet and reads everything again for it", async () => {
    member();
    backend("GET", "/wallets", (req) =>
      list(req.headers.get("X-Wallet-Id") === "w_web" ? "w_web" : "w_tg")
    );
    const { user } = await open();

    const chip = await screen.findByRole("button", { name: /^Wallet: @main_account/ });
    // On the balance card, in place of its "Total value" label
    expect(hero().contains(chip)).toBe(true);
    expect(hero().textContent).not.toContain("Total value");
    const summaries = backend("GET", "/transaction/dca-summary", (req) =>
      walletSummary({
        total_balance: req.headers.get("X-Wallet-Id") === "w_web" ? 7_000 : 1_000,
      })
    );
    expect(chip.getAttribute("aria-haspopup")).toBe("dialog");
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    await user.click(chip);
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    await user.click(await screen.findByRole("button", { name: /Web wallet/ }));

    // This tab only (and where a new tab starts)
    expect(sessionStorage.getItem("bd:wallet")).toBe("w_web");
    expect(localStorage.getItem("bd:last-wallet")).toBe("w_web");
    // Only the picked wallet's balance
    await waitFor(() => expect(summaries.length).toBeGreaterThan(0));
    expect(summaries.at(-1)?.headers.get("X-Wallet-Id")).toBe("w_web");
    await waitFor(() =>
      expect(balance().getAttribute("aria-label")).toBe("Balance 7,000 sats. Tap to switch units")
    );
    expect(screen.getByRole("button", { name: /^Wallet: Web wallet/ })).toBeTruthy();
  });

  it("web: no switcher with a single wallet", async () => {
    member();
    const lists = backend("GET", "/wallets", list("w_tg", [TG]));
    await open();
    await waitFor(() => expect(lists).toHaveLength(1));
    expect(screen.queryByRole("button", { name: /^Wallet:/ })).toBeNull();
    expect(hero().textContent).toContain("Total value");
  });

  it("Mini App: no switcher (it's always its own Telegram account)", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    member();
    const lists = backend("GET", "/wallets", list("w_tg"));
    await open();
    await waitFor(() => expect(lists).toHaveLength(1));
    expect(screen.queryByRole("button", { name: /^Wallet:/ })).toBeNull();
  });

  it("says which wallet the plan pays into", async () => {
    member();
    backend("GET", "/subscription/current", PLAN);
    backend("GET", "/wallets", list("w_web"));
    await open();
    expect(await screen.findByText("Pays into @main_account")).toBeTruthy();
  });

  it("dates the plan's last reward from the plan, not from this tab's wallet", async () => {
    member();
    backend("GET", "/subscription/current", {
      ...PLAN,
      last_reward_at: "2026-11-20T04:30:00Z",
    });
    backend("GET", "/wallets", list("w_web"));
    await open();
    const card = (await screen.findByText("Last reward")).parentElement!;
    await waitFor(() => expect(card.textContent).toContain("20 Nov"));
  });

  it("no wallet note with a single wallet", async () => {
    member();
    backend("GET", "/subscription/current", PLAN);
    const lists = backend("GET", "/wallets", list("w_tg", [TG]));
    await open();
    await waitFor(() => expect(lists).toHaveLength(1));
    expect(screen.queryByText(/Pays into/)).toBeNull();
  });

  describe("Set up your wallet", () => {
    it("web, no wallet yet: Use a web wallet makes it, and the card goes", async () => {
      member();
      let status: "none" | "ready" = "none";
      backend("GET", "/user/me", () => userMe({ wallet_status: status, wallet: null }));
      backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
      backend("POST", "/user/telegram-link-ticket", { start_param: "wl_abc" });
      const made = backend("POST", "/wallets/web", () => {
        status = "ready";
        return list("w_web", [WEB]);
      });
      const { user } = renderScreen(<WalletScreen />);

      expect(await screen.findByText("Set up your wallet")).toBeTruthy();
      expect(screen.getByText(WALLET_SETUP_TEXT)).toBeTruthy();
      // Nothing is down: there's no wallet to read yet
      expect(await screen.findByText("No wallet yet")).toBeTruthy();
      expect(screen.queryByText("Balance unavailable")).toBeNull();
      // Link Telegram opens the Mini App with the one-time ticket
      await waitFor(() =>
        expect(screen.getByRole("link", { name: /Link Telegram/ }).getAttribute("href")).toBe(
          `${TELEGRAM_MINI_APP_URL}?startapp=wl_abc`
        )
      );

      await user.click(screen.getByRole("button", { name: "Use a web wallet" }));
      await waitFor(() => expect(made).toHaveLength(1));
      await waitFor(() => expect(screen.queryByText("Set up your wallet")).toBeNull());
    });

    it("not shown once they have a wallet", async () => {
      member();
      const me = backend("GET", "/user/me", userMe({ wallet_status: "ready" }));
      await open();
      await waitFor(() => expect(me.length).toBeGreaterThan(0));
      expect(screen.queryByText("Set up your wallet")).toBeNull();
    });

    it("Mini App: never shown", async () => {
      signOut();
      setPlatform(telegramPlatform());
      await signInMiniApp();
      member();
      const me = backend("GET", "/user/me", userMe({ wallet_status: "none" }));
      await open();
      await waitFor(() => expect(me.length).toBeGreaterThan(0));
      expect(screen.queryByText("Set up your wallet")).toBeNull();
    });
  });
});

describe("Telegram accounts found in their CeyPass", () => {
  const OFFER = { telegram_id: "100000061", username: "other_account" };

  it("web: offers it, and adds it only when they tap Add", async () => {
    member();
    let offered = [OFFER];
    const reads = backend("GET", "/wallets/telegram-offers", () => ({ offers: offered }));
    const adds = backend("POST", "/wallets/telegram-offers/100000061/add", () => {
      offered = [];
      return { added: true };
    });
    const { user } = await open();

    const card = await screen.findByRole("region", { name: "Add @other_account" });
    expect(card.textContent).toContain("We found @other_account in your CeyPass");
    expect(adds).toHaveLength(0);

    await user.click(within(card).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(adds).toHaveLength(1));
    expect(await screen.findByText("@other_account added")).toBeTruthy();
    // Read again: theirs now, so no longer offered
    await waitFor(() => expect(reads.length).toBeGreaterThan(1));
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Add @other_account" })).toBeNull()
    );
  });

  it("says why when it can't be added", async () => {
    member();
    backend("GET", "/wallets/telegram-offers", { offers: [OFFER] });
    backend(
      "POST",
      "/wallets/telegram-offers/100000061/add",
      failWith(
        404,
        "This Telegram account can't be added. Refresh and try again.",
        "offer_not_found"
      )
    );
    const { user } = await open();
    const card = await screen.findByRole("region", { name: "Add @other_account" });
    await user.click(within(card).getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Couldn't add @other_account")).toBeTruthy();
    // Not the backend's "Refresh and try again": that wouldn't help
    expect(screen.getByText(OFFER_GONE_MESSAGE)).toBeTruthy();
  });

  it("says so even when the card is gone by then (no longer offered)", async () => {
    member();
    let offered = [{ telegram_id: "100000062", username: null }];
    backend("GET", "/wallets/telegram-offers", () => ({ offers: offered }));
    backend("POST", "/wallets/telegram-offers/100000062/add", () => {
      offered = [];
      return { added: true };
    });
    const { user } = await open();
    const card = await screen.findByRole("region", { name: "Add a Telegram account" });
    await user.click(within(card).getByRole("button", { name: "Add" }));
    // Capitalised when it has no username
    expect(await screen.findByText("A Telegram account added")).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Add a Telegram account" })).toBeNull()
    );
  });

  it("titles wrap instead of being cut off", async () => {
    member();
    backend("GET", "/wallets/telegram-offers", {
      offers: [{ telegram_id: "100000064", username: "a_rather_long_username_32_chars" }],
    });
    await open();
    const title = await screen.findByRole("heading", {
      name: "Add @a_rather_long_username_32_chars as a wallet?",
    });
    expect(title.className).not.toContain("truncate");
  });

  it("a locked session: the lock screen asks for the passkey, no error toast", async () => {
    member();
    backend("GET", "/wallets/telegram-offers", { offers: [OFFER] });
    const adds = backend(
      "POST",
      "/wallets/telegram-offers/100000061/add",
      failWith(403, "Unlock with your passkey", "passkey_required")
    );
    const { user } = await open();
    const card = await screen.findByRole("region", { name: "Add @other_account" });
    await user.click(within(card).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(adds).toHaveLength(1));
    await waitFor(() => expect(getAppLockSnapshot()).toBe(true));
    expect(screen.queryByText("Couldn't add @other_account")).toBeNull();
    unlockApp();
  });

  it("Not now hides it in this browser, without asking the backend", async () => {
    member();
    backend("GET", "/wallets/telegram-offers", {
      offers: [OFFER, { telegram_id: "100000062", username: null }],
    });
    const adds = backend("POST", "/wallets/telegram-offers/100000061/add", { added: true });
    const { user, unmount } = await open();
    const card = await screen.findByRole("region", { name: "Add @other_account" });
    expect(screen.getByRole("region", { name: "Add a Telegram account" })).toBeTruthy();

    await user.click(within(card).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("region", { name: "Add @other_account" })).toBeNull();
    expect(screen.getByRole("region", { name: "Add a Telegram account" })).toBeTruthy();
    expect(adds).toHaveLength(0);

    // Still hidden next time in this browser
    unmount();
    await open();
    expect(await screen.findByRole("region", { name: "Add a Telegram account" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Add @other_account" })).toBeNull();
  });

  it("one that can only be added in Telegram opens the Mini App, and goes once it's added there", async () => {
    member();
    let inTelegram = [OFFER];
    const reads = backend("GET", "/wallets/telegram-offers", () => ({
      offers: [],
      open_in_telegram: inTelegram,
    }));
    const wallets = backend("GET", "/wallets", { wallets: [], selected_wallet_id: null });
    await open();

    const card = await screen.findByRole("region", { name: "Add @other_account" });
    expect(card.textContent).toContain("Open Bitcoin Deepa there as @other_account");
    expect(within(card).queryByRole("button", { name: "Add" })).toBeNull();
    const link = within(card).getByRole("link", { name: "Open Telegram to add @other_account" });
    expect(link.getAttribute("href")).toBe(TELEGRAM_MINI_APP_URL);

    // Added by the Mini App meanwhile: back on this tab, read again
    inTelegram = [];
    const before = wallets.length;
    const readsBefore = reads.length;
    act(() => {
      // A browser fires both
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Add @other_account" })).toBeNull()
    );
    await waitFor(() => expect(wallets.length).toBeGreaterThan(before));
    expect(reads).toHaveLength(readsBefore + 1);
  });

  it("Mini App: never asked", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    member();
    const reads = backend("GET", "/wallets/telegram-offers", { offers: [OFFER] });
    await open();
    expect(reads).toHaveLength(0);
    expect(screen.queryByRole("region", { name: /^Add / })).toBeNull();
  });
});
