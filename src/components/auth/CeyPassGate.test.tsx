// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { INIT_DATA, setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { miniAppLogin } from "@/test/session";
import fetchy from "@/lib/fetchy";
import { ceyPassRequired, clearCeyPassGate, setCeyPassLogin } from "@/lib/ceypass-gate";
import { TELEGRAM_BOT_URL } from "@/lib/constants";
import { CeyPassGate } from "@/components/auth/CeyPassGate";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());

startBackend();

const replaceState = vi.fn();
let assign: ReturnType<typeof vi.fn>;

function open(url = "/dashboard?tab=wallet") {
  assign = stubLocation(url).assign;
  vi.spyOn(window.history, "replaceState").mockImplementation(replaceState);
  return renderScreen(
    <CeyPassGate>
      <p>The wallet</p>
    </CeyPassGate>
  );
}

beforeEach(() => {
  backend("GET", "/auth/ceypass", { enabled: true, required: true });
  setPlatform(telegramPlatform());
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
      expect(assign).toHaveBeenCalledWith("https://api.test/auth/ceypass/miniapp-start?t=one-time")
    );
    expect(connects[0].body).toEqual({ return_to: "/dashboard?tab=wallet", init_data: INIT_DATA });
    expect(screen.queryByText("The wallet")).toBeNull();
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

  it("back from CeyPass connected: lets them in and drops the parameter", async () => {
    act(() => ceyPassRequired());
    open("/dashboard?tab=wallet&ceypass=connected");
    expect(await screen.findByText("The wallet")).toBeTruthy();
    expect(await screen.findByText("CeyPass connected")).toBeTruthy();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/dashboard?tab=wallet");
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
});
