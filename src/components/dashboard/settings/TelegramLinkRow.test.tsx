// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { userMe } from "@/test/fixtures";
import { setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInMiniApp, signInWeb, signOut } from "@/test/session";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import { telegramStep } from "@/lib/telegram-step";
import { TelegramLinkRow } from "@/components/dashboard/settings/TelegramLinkRow";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

startBackend();

beforeEach(async () => {
  signOut();
  localStorage.clear();
  setPlatform(webPlatform());
  await signInWeb();
});

describe("TelegramLinkRow", () => {
  it("web, no Telegram: links with the one-time ticket, even after they said No", async () => {
    telegramStep.markNo("user_1");
    backend(
      "GET",
      "/user/me",
      userMe({ id: "user_1", telegram_id: null, telegram_question: null })
    );
    const tickets = backend("POST", "/user/telegram-link-ticket", { start_param: "wl_abc" });
    renderScreen(<TelegramLinkRow />);

    const link = await screen.findByRole("link", { name: "Link Telegram" });
    await waitFor(() =>
      expect(link.getAttribute("href")).toBe(`${TELEGRAM_MINI_APP_URL}?startapp=wl_abc`)
    );
    expect(tickets.length).toBeGreaterThan(0);
    expect(screen.getByText("Telegram")).toBeTruthy();
  });

  it("opens the Mini App plainly when there's no ticket", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: null }));
    backend("POST", "/user/telegram-link-ticket", { start_param: null });
    renderScreen(<TelegramLinkRow />);
    const link = await screen.findByRole("link", { name: "Link Telegram" });
    expect(link.getAttribute("href")).toBe(TELEGRAM_MINI_APP_URL);
  });

  it("not shown once they have Telegram", async () => {
    backend("GET", "/user/me", userMe({ telegram_id: 777 }));
    const tickets = backend("POST", "/user/telegram-link-ticket", { start_param: "wl_abc" });
    renderScreen(<TelegramLinkRow />);
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByRole("link", { name: "Link Telegram" })).toBeNull();
    expect(tickets).toHaveLength(0);
  });

  it("not shown in the Mini App", async () => {
    signOut();
    setPlatform(telegramPlatform());
    await signInMiniApp();
    backend("GET", "/user/me", userMe({ telegram_id: null }));
    renderScreen(<TelegramLinkRow />);
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByRole("link", { name: "Link Telegram" })).toBeNull();
  });
});
