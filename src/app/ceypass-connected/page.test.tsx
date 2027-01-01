// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TELEGRAM_MINI_APP_URL } from "@/lib/constants";
import CeyPassConnectedPage from "@/app/ceypass-connected/page";

const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => nav.params }));

afterEach(cleanup);

function open(query: string) {
  nav.params = new URLSearchParams(query);
  render(<CeyPassConnectedPage />);
}

describe("/ceypass-connected (a Mini App connect, finished in the phone's browser)", () => {
  it("says it's connected and sends them back to Telegram", async () => {
    open("ceypass=connected");
    expect(await screen.findByRole("heading", { name: "CeyPass connected" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Telegram" }).getAttribute("href")).toBe(
      TELEGRAM_MINI_APP_URL
    );
  });

  it("sends a member who began on the web back to the web app", async () => {
    open("from=web&ceypass=connected");
    expect(await screen.findByRole("heading", { name: "CeyPass connected" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Bitcoin Deepa" }).getAttribute("href")).toBe(
      "/dashboard?tab=wallet"
    );
    expect(screen.queryByText(/Telegram/)).toBeNull();
  });

  it.each(["cancelled", "telegram_not_linked", "signed_out"])(
    "began on the web, %s: back to the web app to link again",
    async (code) => {
      open(`from=web&ceypass_error=${code}`);
      expect(await screen.findByText(/link Telegram again/)).toBeTruthy();
      expect(screen.getByRole("link", { name: "Back to Bitcoin Deepa" })).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Back to Telegram" })).toBeNull();
    }
  );

  it("says why it wasn't connected", async () => {
    open("ceypass_error=ceypass_in_use");
    expect(await screen.findByRole("heading", { name: "CeyPass wasn't connected" })).toBeTruthy();
    expect(
      screen.getByText("That CeyPass account is already used by another Bitcoin Deepa account.")
    ).toBeTruthy();
  });

  it("connected, but their Telegram account wasn't added (Link Telegram unticked)", async () => {
    open("ceypass_error=telegram_not_linked");
    expect(await screen.findByRole("heading", { name: "Telegram wasn't added" })).toBeTruthy();
    expect(screen.getByText(/keep “Link Telegram” ticked/)).toBeTruthy();
  });

  it("cancelled, or the Telegram session ended meanwhile", async () => {
    open("ceypass_error=cancelled");
    expect(
      await screen.findByText("Connecting was cancelled. Go back to Telegram to try again.")
    ).toBeTruthy();
    open("ceypass_error=signed_out");
    expect(
      await screen.findByText(
        "Your Bitcoin Deepa session in Telegram ended. Open Bitcoin Deepa in Telegram again and try again."
      )
    ).toBeTruthy();
  });
});
