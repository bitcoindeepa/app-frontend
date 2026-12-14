// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { setPlatform, telegramPlatform } from "@/test/platform";
import { renderScreen } from "@/test/render";
import { answer, backend, failWith, startBackend } from "@/test/server";
import { miniAppLogin, signOut } from "@/test/session";
import { getIsExistingUserFromStorage } from "@/lib/auth";
import { useRegisterUser } from "@/hooks/useRegisterUser";
import Home from "@/app/page";

const nav = vi.hoisted(() => ({ router: { replace: vi.fn() } }));
vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ useRouter: () => nav.router }));
vi.mock("@/app/context/theme", () => ({
  useTheme: () => ({ isDark: false, setPreference: vi.fn() }),
}));

startBackend();

/** The app-wide launch sign-in runs beside the page, as in the real app */
function Launch() {
  useRegisterUser();
  return null;
}

/** The Mini App opens on / */
function open() {
  // Mongo's /api/user (abandoned): the welcome screen must never call it
  const mongo = [
    ...answer("GET", "*/api/user", { status: 200, count: 1 }),
    ...answer("POST", "*/api/user", { status: 201 }),
  ];
  const view = renderScreen(
    <>
      <Launch />
      <Home />
    </>
  );
  return { ...view, mongo };
}

beforeEach(() => {
  signOut();
  localStorage.clear();
  sessionStorage.clear();
  nav.router.replace.mockReset();
  setPlatform(telegramPlatform());
});

describe("Mini App welcome screen", () => {
  it("shows a new member the welcome screen with the member count from /stats/members", async () => {
    backend("POST", "/auth/telegram/miniapp", miniAppLogin({ isRegistered: false }));
    const stats = backend("GET", "/stats/members", { count: 12840 });
    const { mongo } = open();

    expect(
      await screen.findByRole("heading", { name: /Fastest Growing Bitcoin Community/ })
    ).toBeTruthy();
    expect(await screen.findByText("12,840")).toBeTruthy();
    expect(stats).toHaveLength(1);
    expect(nav.router.replace).not.toHaveBeenCalled();
    expect(mongo).toHaveLength(0);
  });

  it("sends a member on a new device (isRegistered) to the wallet and remembers them", async () => {
    backend("POST", "/auth/telegram/miniapp", miniAppLogin({ isRegistered: true }));
    backend("GET", "/stats/members", { count: 5 });
    const { mongo } = open();

    await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/dashboard?tab=wallet"));
    expect(screen.queryByRole("heading")).toBeNull();
    expect(getIsExistingUserFromStorage()).toBe(true);
    expect(mongo).toHaveLength(0);
  });

  it("sends a remembered member to the wallet without waiting for the sign-in", async () => {
    localStorage.setItem("bitcoin-deepa-is-existing-user", "true");
    // never answers: the redirect can't depend on it
    backend("POST", "/auth/telegram/miniapp", () => new Promise<never>(() => {}) as never);
    open();
    await waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith("/dashboard?tab=wallet"));
  });

  it("shows the welcome screen when the sign-in fails, rather than waiting", async () => {
    backend("POST", "/auth/telegram/miniapp", failWith(503, "down"));
    backend("GET", "/stats/members", { count: 5 });
    open();
    expect(
      await screen.findByRole("heading", { name: /Fastest Growing Bitcoin Community/ })
    ).toBeTruthy();
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it("hides the member count when the backend has none yet", async () => {
    backend("POST", "/auth/telegram/miniapp", miniAppLogin({ isRegistered: false }));
    const stats = backend("GET", "/stats/members", { count: null });
    open();

    await screen.findByRole("heading", { name: /Fastest Growing Bitcoin Community/ });
    await waitFor(() => expect(stats).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Members joined")).toBeNull());
    expect(screen.queryByText("Joined")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });
});
