// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { userMe } from "@/test/fixtures";
import { setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb, signOut } from "@/test/session";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { TelegramQuestionSheet } from "@/components/dashboard/TelegramQuestionSheet";
import { telegramStep } from "@/lib/telegram-step";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

startBackend();

const QUESTION = "Already use Bitcoin Deepa in Telegram?";

beforeEach(async () => {
  window.localStorage.clear();
  signOut();
  setPlatform(webPlatform());
  await signInWeb();
  backend("POST", "/user/telegram-link-ticket", { start_param: null });
});

describe("TelegramQuestionSheet", () => {
  it("marks the member as asked on this device as soon as it shows", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: null, telegram_question: "pending" }));
    renderScreen(<TelegramQuestionSheet />);
    expect(await screen.findByRole("heading", { name: QUESTION })).toBeTruthy();
    // So the wallet's step appears even if the card never rendered while it was open
    expect(telegramStep.wasAsked("user_1")).toBe(true);
  });

  it("asks a member the backend wants to ask; No answers once and closes it", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: null, telegram_question: "pending" }));
    const answers = backend("POST", "/user/telegram-question", {});
    const { user } = renderScreen(<TelegramQuestionSheet />);
    expect(await screen.findByRole("heading", { name: QUESTION })).toBeTruthy();
    // Links the two; promises no merge (that only happens when one side holds nothing)
    expect(screen.getByText("Open Bitcoin Deepa in Telegram once to link the two.")).toBeTruthy();
    expect(screen.queryByText(/wallet and plans/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "No" }));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0].body).toEqual({ answer: "no" });
    await waitFor(() => expect(screen.queryByRole("heading", { name: QUESTION })).toBeNull());
    // and the wallet's Telegram step goes too
    expect(telegramStep.saidNo("user_1")).toBe(true);
  });

  it("No makes a web wallet for a member without one (their choice)", async () => {
    backend(
      "GET",
      "/user/me",
      userMe({ telegram_id: null, telegram_question: "pending", wallet_status: "none" })
    );
    backend("POST", "/user/telegram-question", {});
    const made = backend("POST", "/wallets/web", {
      wallets: [{ id: "w_web", kind: "web", label: "Web wallet", selected: true }],
      selected_wallet_id: "w_web",
    });
    const { user } = renderScreen(<TelegramQuestionSheet />);
    await user.click(await screen.findByRole("button", { name: "No" }));
    await waitFor(() => expect(made).toHaveLength(1));
  });

  it("No doesn't make another wallet for a member who has one", async () => {
    backend(
      "GET",
      "/user/me",
      userMe({ telegram_id: null, telegram_question: "pending", wallet_status: "ready" })
    );
    const answers = backend("POST", "/user/telegram-question", {});
    const made = backend("POST", "/wallets/web", {});
    const { user } = renderScreen(<TelegramQuestionSheet />);
    await user.click(await screen.findByRole("button", { name: "No" }));
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(made).toHaveLength(0);
  });

  it("Yes answers and opens the Mini App", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: null, telegram_question: "pending" }));
    const answers = backend("POST", "/user/telegram-question", {});
    const { user } = renderScreen(<TelegramQuestionSheet />);
    const yes = await screen.findByRole("link", { name: "Yes, open Telegram" });
    expect(yes.getAttribute("href")).toBe(TELEGRAM_MINI_APP_URL);

    await user.click(yes);
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(answers[0].body).toEqual({ answer: "yes" });
    // Yes keeps the wallet's Telegram step until they link
    expect(telegramStep.saidNo("user_1")).toBe(false);
    expect(telegramStep.wasAsked("user_1")).toBe(true);
    await waitFor(() => expect(screen.queryByRole("heading", { name: QUESTION })).toBeNull());
  });

  it("Yes opens the Mini App with the step's one-time ticket", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: null, telegram_question: "pending" }));
    backend("POST", "/user/telegram-question", {});
    const tickets = backend("POST", "/user/telegram-link-ticket", { start_param: "wl_abc" });
    renderScreen(<TelegramQuestionSheet />);
    const yes = await screen.findByRole("link", { name: "Yes, open Telegram" });
    await waitFor(() =>
      expect(yes.getAttribute("href")).toBe(`${TELEGRAM_MINI_APP_URL}?startapp=wl_abc`)
    );
    expect(tickets.length).toBeGreaterThan(0);
  });

  it("stays open on a click outside it, without answering", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: null, telegram_question: "pending" }));
    const answers = backend("POST", "/user/telegram-question", {});
    const { user } = renderScreen(
      <>
        <button type="button">behind</button>
        <TelegramQuestionSheet />
      </>
    );
    expect(await screen.findByRole("heading", { name: QUESTION })).toBeTruthy();
    await user.click(document.body);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByRole("heading", { name: QUESTION })).toBeTruthy();
    expect(answers).toHaveLength(0);
  });

  it("doesn't ask once it's answered", async () => {
    const me = backend("GET", "/user/me", userMe({ telegram_question: null }));
    renderScreen(<TelegramQuestionSheet />);
    await waitFor(() => expect(me).toHaveLength(1));
    expect(screen.queryByRole("heading", { name: QUESTION })).toBeNull();
  });

  it("never asks inside Telegram", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    const me = backend("GET", "/user/me", userMe({ telegram_question: "pending" }));
    renderScreen(<TelegramQuestionSheet />);
    await waitFor(() => expect(me).toHaveLength(1));
    expect(screen.queryByRole("heading", { name: QUESTION })).toBeNull();
  });
});
