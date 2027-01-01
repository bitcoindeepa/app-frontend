// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { noPasskey, passkeyStatus, userMe } from "@/test/fixtures";
import { setPlatform, telegramPlatform, webPlatform } from "@/test/platform";
import { usePlatform } from "@/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import { lockApp, unlockApp } from "@/lib/app-lock";
import { getSessionSnapshot } from "@/lib/auth";
import { CeyPassRow } from "@/components/dashboard/settings/CeyPassRow";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("@ceypass/sdk/browser", async () => (await import("@/test/ceypass")).ceypassModule());
vi.mock("@/app/context/theme", () => ({ useTheme: () => ({ theme: "light" }) }));
const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));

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
  it("asks the backend to start the connect, then goes to CeyPass, without starting a login", async () => {
    const { user } = open("/dashboard/profile");
    const seen = backend("POST", "/auth/ceypass/connect", { url: "https://pass.test/consent" });
    await user.click(await screen.findByRole("button", { name: "Connect" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledOnce());
    expect(assign).toHaveBeenCalledWith("https://pass.test/consent");
    expect(seen[0].body).toEqual({ return_to: "/dashboard/profile" });
    expect(sessionStorage.getItem("bitcoin-deepa-login-started")).toBeNull();
  });

  it("leaves a locked app to the passkey lock, with no error of its own", async () => {
    const { user } = open("/dashboard/profile");
    backend("POST", "/auth/ceypass/connect", () =>
      Response.json({ code: "passkey_required", message: "Unlock first" }, { status: 403 })
    );
    await user.click(await screen.findByRole("button", { name: "Connect" }));
    await vi.waitFor(() =>
      expect((screen.getByRole("button", { name: "Connect" }) as HTMLButtonElement).disabled).toBe(
        false
      )
    );
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByText("Couldn't connect CeyPass")).toBeNull();
  });

  it("without the profile box links a connected member to CeyPass, with no way to disconnect", async () => {
    backend("GET", "/auth/ceypass", { enabled: true, manage_url: "https://pass.test/profile" });
    const { user } = open("/dashboard/profile", userMe({ ceypass_link_id: "lnk_abcdefgh12" }));
    // A short label: a long one clipped on a narrow phone
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    expect(usePlatform().openLink).toHaveBeenCalledExactlyOnceWith("https://pass.test/profile");
    expect(screen.getByText("Your details and bank accounts")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Connect" })).toBeNull();
  });

  describe("CeyPass's profile box", () => {
    const status = { enabled: true, kyc: true, manage_url: "https://pass.test/profile" };
    const linked = () => userMe({ ceypass_link_id: "lnk_abcdefgh12" });

    it("is gone while the passkey lock is on, so an open box never covers it", async () => {
      backend("GET", "/auth/ceypass", status);
      const passkey = backend("GET", "/passkey", passkeyStatus({ unlocked: true }));
      const { queryClient } = open("/dashboard/profile", linked());
      await vi.waitFor(() => expect(passkey).toHaveLength(1));
      act(() => unlockApp());
      await vi.waitFor(() => expect(document.querySelector("ceypass-profile")).not.toBeNull());

      act(() => lockApp());
      expect(document.querySelector("ceypass-profile")).toBeNull();
      await vi.waitFor(() => expect(queryClient.isFetching()).toBe(0));
    });

    it("takes the place of Manage on the web, and its Log out ends the session here", async () => {
      backend("GET", "/passkey", noPasskey());
      backend("GET", "/auth/ceypass", status);
      open("/dashboard/profile", linked());
      await vi.waitFor(() => expect(document.querySelector("ceypass-profile")).not.toBeNull());
      const box = document.querySelector("ceypass-profile")!;
      expect(box.getAttribute("path")).toBe("https://api.test/auth/ceypass");
      expect(box.getAttribute("ceypass-url")).toBe("https://pass.test");
      expect(screen.queryByRole("button", { name: "Manage" })).toBeNull();

      // The box ended the backend session already
      backend("POST", "/auth/logout", failWith(401, "Unauthorized"));
      box.dispatchEvent(new CustomEvent("ceypass-signed-out"));
      await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
      expect(getSessionSnapshot().status).toBe("unauthenticated");
    });

    it("stays out of the Mini App, which keeps Manage", async () => {
      setPlatform(telegramPlatform());
      backend("GET", "/auth/ceypass", status);
      open("/dashboard/profile", linked());
      expect(await screen.findByRole("button", { name: "Manage" })).toBeTruthy();
      expect(document.querySelector("ceypass-profile")).toBeNull();
    });
  });

  it("offers Connect again when Bitcoin Deepa lost access to their CeyPass", async () => {
    backend("GET", "/auth/ceypass", { enabled: true, manage_url: "https://pass.test/profile" });
    const seen = backend("POST", "/auth/ceypass/connect", { url: "https://pass.test/consent" });
    const { user } = open(
      "/dashboard/profile",
      userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "needs_reconnect" })
    );
    expect(await screen.findByText("Connect it again to keep going")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Manage" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("https://pass.test/consent"));
    expect(seen).toHaveLength(1);
  });

  it("keeps Manage for an account on hold (the gate covers the app)", async () => {
    backend("GET", "/auth/ceypass", { enabled: true, manage_url: "https://pass.test/profile" });
    open(
      "/dashboard/profile",
      userMe({ ceypass_link_id: "lnk_abcdefgh12", ceypass_state: "on_hold" })
    );
    expect(await screen.findByRole("button", { name: "Manage" })).toBeTruthy();
  });

  it("says Connected when the backend doesn't give CeyPass's address", async () => {
    backend("GET", "/auth/ceypass", { enabled: true });
    open(
      "/dashboard/profile",
      userMe({
        id: "6f1c2a0e-1b2c-4d3e-8f90-123456789abc",
        telegram_id: null,
        ceypass_link_id: "lnk_abcdefgh12",
      })
    );
    expect(await screen.findByText("Connected")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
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
