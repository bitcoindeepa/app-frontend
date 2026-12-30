// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { stubLocation } from "@/test/dom";
import { setPlatform, webPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { backend, failWith, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import VerificationDetailsPage from "@/app/verification/details/page";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => router }));

startBackend();

let location: ReturnType<typeof stubLocation>;

function open() {
  return renderScreen(<VerificationDetailsPage />);
}

const startButton = () =>
  screen.getByRole("button", { name: "Start verification" }) as HTMLButtonElement;

beforeEach(async () => {
  signOut();
  setPlatform(webPlatform({ isMobileDevice: true }));
  location = stubLocation("/verification/details");
  router.push.mockReset();
  await signInWeb();
});

describe("the verification details page", () => {
  it("says what verifying takes, under a title that says what this is", () => {
    open();
    expect(screen.getByText("Verify your identity")).toBeTruthy();
    expect(screen.queryByText("Your details")).toBeNull();
    expect(screen.getByText("Your NIC, driving licence or passport")).toBeTruthy();
    expect(screen.getByText("A quick selfie")).toBeTruthy();
    expect(screen.getByText("About 2 minutes")).toBeTruthy();
    expect(screen.getByText(/works across Ceylon Cash apps/)).toBeTruthy();
  });

  it("asks for no details: CeyPass reads them off the ID", () => {
    open();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(startButton().disabled).toBe(false);
  });

  describe("starting", () => {
    it("starts a verification on CeyPass and goes there, saving no profile", async () => {
      const started = backend("POST", "/user/kyc/initiate", {
        url: "https://pass.test/verify/abc",
      });
      const { user } = open();

      await user.click(startButton());

      await waitFor(() => expect(location.href).toBe("https://pass.test/verify/abc"));
      // Didit sends them back to the verification page, which waits for the result
      expect(started[0].body).toEqual({ returnTo: "/verification" });
    });

    it("shows the reason when the verification can't be started, and can be tried again", async () => {
      backend("POST", "/user/kyc/initiate", failWith(503, "The verification service is down"));
      const { user } = open();

      await user.click(startButton());

      expect((await screen.findByRole("alert")).textContent).toContain(
        "The verification service is down"
      );
      expect(startButton().disabled).toBe(false);
    });

    it("asks a member without CeyPass to confirm their email, then goes there and back here", async () => {
      backend("POST", "/user/kyc/initiate", () =>
        Response.json(
          { code: "ceypass_required", message: "Connect CeyPass to verify your identity." },
          { status: 409 }
        )
      );
      const connect = backend("POST", "/auth/ceypass/connect", { url: "https://pass.test/go" });
      const { user } = open();

      await user.click(startButton());

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Confirm your email first");
      expect(alert.textContent).not.toContain("Verification error");
      await user.click(screen.getByRole("button", { name: "Continue" }));
      await waitFor(() => expect(location.assign).toHaveBeenCalledWith("https://pass.test/go"));
      expect(connect[0].body).toEqual({ return_to: "/verification/details" });
    });

    it("asks a member who connected before to allow verification, the same way", async () => {
      backend("POST", "/user/kyc/initiate", () =>
        Response.json(
          { code: "ceypass_consent_required", message: "Allow Bitcoin Deepa on CeyPass." },
          { status: 409 }
        )
      );
      backend("POST", "/auth/ceypass/connect", { url: "https://pass.test/consent" });
      const { user } = open();
      await user.click(startButton());

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("Allow identity verification");
      await user.click(screen.getByRole("button", { name: "Continue" }));
      await waitFor(() =>
        expect(location.assign).toHaveBeenCalledWith("https://pass.test/consent")
      );
    });

    it("says how confirming the email went when CeyPass sends them back", async () => {
      location = stubLocation("/verification/details?ceypass=connected");
      open();
      expect(await screen.findByText("Email confirmed")).toBeTruthy();

      location = stubLocation("/verification/details?ceypass_error=ceypass_in_use");
      open();
      expect(await screen.findByText("Couldn't confirm your email")).toBeTruthy();
      expect(
        screen.getByText("That CeyPass account is already used by another Bitcoin Deepa account.")
      ).toBeTruthy();
    });

    it("stays on the page when the backend returns no link", async () => {
      const started = backend("POST", "/user/kyc/initiate", { message: "Already verified" });
      const { user } = open();

      await user.click(startButton());

      await waitFor(() => expect(started).toHaveLength(1));
      expect(location.href).toBe("https://app.bitcoindeepa.com/verification/details");
    });
  });

  it("goes back to the verification page", async () => {
    const { user } = open();
    await user.click(screen.getByRole("button", { name: /back/i }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/verification");
  });
});
