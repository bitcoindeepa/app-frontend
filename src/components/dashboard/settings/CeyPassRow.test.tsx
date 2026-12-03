// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { userMe } from "@/test/fixtures";
import { setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import { CeyPassRow } from "@/components/dashboard/settings/CeyPassRow";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

startBackend();

const replaceState = vi.fn();
let assign: ReturnType<typeof vi.fn>;

function open(url: string, profile = userMe()) {
  assign = stubLocation(url).assign;
  vi.spyOn(window.history, "replaceState").mockImplementation(replaceState);
  backend("GET", "/user/me", profile);
  return renderScreen(<CeyPassRow />);
}

beforeEach(async () => {
  signOut();
  setPlatform(webPlatform());
  replaceState.mockReset();
  sessionStorage.clear();
  await signInWeb();
});

describe("CeyPassRow", () => {
  it("connects through CeyPass and comes back to settings, without starting a login", async () => {
    const { user } = open("/dashboard/profile");
    await user.click(await screen.findByRole("button", { name: "Connect" }));
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      "https://api.test/auth/ceypass/start?return_to=%2Fdashboard%2Fprofile&connect=1"
    );
    expect(sessionStorage.getItem("bitcoin-deepa-login-started")).toBeNull();
  });

  it("shows a connected account, with nothing to press", async () => {
    open("/dashboard/profile", userMe({ ceypass_link_id: "lnk_abcdefgh12" }));
    expect(await screen.findByText("Connected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  });

  it("says it worked when CeyPass sends them back, then drops that from the address", async () => {
    open("/dashboard/profile?ceypass=connected");
    expect(await screen.findByText("CeyPass connected")).toBeTruthy();
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/dashboard/profile");
  });

  it("explains why it couldn't connect", async () => {
    open("/dashboard/profile?ceypass_error=ceypass_in_use");
    expect(
      await screen.findByText(
        "That CeyPass account is already used by another Bitcoin Deepa account."
      )
    ).toBeTruthy();
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, "", "/dashboard/profile");
  });

  it("says nothing when they went back from CeyPass", async () => {
    open("/dashboard/profile?ceypass_error=cancelled");
    await screen.findByRole("button", { name: "Connect" });
    expect(screen.queryByText("Couldn't connect CeyPass")).toBeNull();
    expect(replaceState).toHaveBeenCalledOnce();
  });
});
