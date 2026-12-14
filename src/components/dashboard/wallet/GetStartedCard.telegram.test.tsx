// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { userMe } from "@/test/fixtures";
import { setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb, signOut } from "@/test/session";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { telegramStep } from "@/lib/telegram-step";
import { GetStartedCard } from "@/components/dashboard/wallet/GetStartedCard";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/components/dashboard/sheets", () => ({
  useSheets: () => ({ openTrade: vi.fn(), openAddBank: vi.fn() }),
}));

startBackend();

const STEP = "Link your Telegram wallet";
const NO = "I don't use Telegram";

/** A new web member: nothing done yet; `me` overrides GET /user/me */
function member(me: Parameters<typeof userMe>[0]) {
  backend("GET", "/user/kyc/status", { status: "NOT_STARTED" });
  backend("GET", "/bank-accounts", []);
  backend("GET", "/auth/ceypass", { enabled: false });
  backend("POST", "/user/telegram-link-ticket", { start_param: null });
  return backend("GET", "/user/me", userMe({ username: null, ...me }));
}

const stepLink = () => screen.findByRole("link", { name: new RegExp(STEP) });

beforeEach(async () => {
  window.localStorage.clear();
  signOut();
  setPlatform(webPlatform());
  await signInWeb();
});

describe("GetStartedCard: Link your Telegram wallet (web)", () => {
  it("comes first for a member the backend asks, and opens the Mini App without answering", async () => {
    member({ telegram_id: null, telegram_question: "pending" });
    const answers = backend("POST", "/user/telegram-question", {});
    const { user } = renderScreen(<GetStartedCard hasSats={false} />);

    const link = await stepLink();
    expect(link.getAttribute("href")).toBe(TELEGRAM_MINI_APP_URL);
    expect(screen.getByText("0 of 5 done")).toBeTruthy();
    const labels = screen.getAllByText(/^(Link your|Verify your|Get your|Add a|Set up)/);
    expect(labels[0].textContent).toBe(STEP);

    await user.click(link);
    await new Promise((r) => setTimeout(r, 50));
    expect(answers).toHaveLength(0);
    expect(screen.getByRole("link", { name: new RegExp(STEP) })).toBeTruthy();
  });

  it("stays after the question closes elsewhere (the popup's Yes), until they link", async () => {
    telegramStep.markAsked("user_1");
    member({ telegram_id: null, telegram_question: null });
    renderScreen(<GetStartedCard hasSats={false} />);
    expect(await stepLink()).toBeTruthy();
  });

  it("I don't use Telegram answers no and hides it for good", async () => {
    member({ telegram_id: null, telegram_question: "pending" });
    const answers = backend("POST", "/user/telegram-question", {});
    const { user } = renderScreen(<GetStartedCard hasSats={false} />);
    await stepLink();

    await user.click(screen.getByRole("button", { name: NO }));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0].body).toEqual({ answer: "no" });
    await waitFor(() => expect(screen.queryByText(STEP)).toBeNull());
    expect(screen.getByText("0 of 4 done")).toBeTruthy();
    expect(telegramStep.saidNo("user_1")).toBe(true);
  });

  it("is ticked once they link, after coming back to the tab", async () => {
    member({ telegram_id: null, telegram_question: "pending" });
    renderScreen(<GetStartedCard hasSats={false} />);
    await stepLink();

    // Linked in Telegram: the backend now has their Telegram id and stops asking
    const me = member({ telegram_id: 777, telegram_question: null });
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(me.length).toBeGreaterThan(0));
    const done = await screen.findByRole("button", { name: new RegExp(STEP) });
    expect((done as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("1 of 5 done")).toBeTruthy();
    expect(screen.queryByRole("button", { name: NO })).toBeNull();
  });

  it("opens the Mini App with a one-time ticket, and fetches the next after a tap", async () => {
    member({ telegram_id: null, telegram_question: "pending" });
    let n = 0;
    const tickets = backend("POST", "/user/telegram-link-ticket", () => ({
      start_param: `wl_t${++n}`,
    }));
    const { user } = renderScreen(<GetStartedCard hasSats={false} />);
    const link = await stepLink();
    await waitFor(() =>
      expect(link.getAttribute("href")).toBe(`${TELEGRAM_MINI_APP_URL}?startapp=wl_t1`)
    );

    await user.click(link);
    await waitFor(() => expect(tickets).toHaveLength(2));
    await waitFor(() =>
      expect(link.getAttribute("href")).toBe(`${TELEGRAM_MINI_APP_URL}?startapp=wl_t2`)
    );
  });

  describe("when that Telegram wallet uses another CeyPass account", () => {
    const HINT = /Your Telegram wallet uses a different CeyPass account \(r•••@gmail\.com\)/;
    const otherCeyPass = (email_hint: string | null = "r•••@gmail.com") =>
      member({
        telegram_id: null,
        telegram_question: "pending",
        telegram_link: { status: "other_ceypass", email_hint },
      });

    it("says which account, and Sign out signs out", async () => {
      otherCeyPass();
      const logouts = backend("POST", "/auth/logout", {});
      const { user } = renderScreen(<GetStartedCard hasSats={false} />);
      expect(await screen.findByText(HINT)).toBeTruthy();

      await user.click(screen.getByRole("button", { name: "Sign out" }));
      await waitFor(() => expect(logouts).toHaveLength(1));
    });

    it("leaves the email out when the backend has none", async () => {
      otherCeyPass(null);
      renderScreen(<GetStartedCard hasSats={false} />);
      expect(
        await screen.findByText(
          "Your Telegram wallet uses a different CeyPass account. Sign out and sign in with that one to see your wallet."
        )
      ).toBeTruthy();
    });

    it("Dismiss hides it for this member on this device", async () => {
      otherCeyPass();
      const { user, unmount } = renderScreen(<GetStartedCard hasSats={false} />);
      await screen.findByText(HINT);
      await user.click(screen.getByRole("button", { name: "Dismiss" }));
      expect(screen.queryByText(HINT)).toBeNull();
      expect(telegramStep.hintDismissed("user_1")).toBe(true);
      // The step itself stays
      expect(await stepLink()).toBeTruthy();

      unmount();
      renderScreen(<GetStartedCard hasSats={false} />);
      await stepLink();
      expect(screen.queryByText(HINT)).toBeNull();
    });

    it("isn't shown once they're linked", async () => {
      member({
        telegram_id: 777,
        telegram_question: null,
        telegram_link: { status: "other_ceypass", email_hint: "r•••@gmail.com" },
      });
      telegramStep.markAsked("user_1");
      renderScreen(<GetStartedCard hasSats={false} />);
      await screen.findByRole("button", { name: new RegExp(STEP) });
      expect(screen.queryByText(HINT)).toBeNull();
    });
  });

  it("isn't shown to a member who already had Telegram and was never asked", async () => {
    const me = member({ telegram_id: 777, telegram_question: null });
    renderScreen(<GetStartedCard hasSats={false} />);
    await waitFor(() => expect(me).toHaveLength(1));
    expect(await screen.findByText("0 of 4 done")).toBeTruthy();
    expect(screen.queryByText(STEP)).toBeNull();
  });

  it("isn't shown inside Telegram", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    member({ telegram_id: null, telegram_question: "pending" });
    renderScreen(<GetStartedCard hasSats={false} />);
    expect(await screen.findByText("0 of 4 done")).toBeTruthy();
    expect(screen.queryByText(STEP)).toBeNull();
  });
});
