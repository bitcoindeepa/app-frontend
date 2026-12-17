// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { queryKeys } from "@/lib/query-keys";
import { createTestQueryClient, renderScreen } from "@/test/render";
import { setPlatform, webPlatform } from "@/test/platform";
import { backend, failWith, startBackend } from "@/test/server";
import { signInWeb, signOut } from "@/test/session";
import { planCheckoutStarted } from "@/lib/analytics/confirmed";
import PaymentSuccessPage from "./page";

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("@/lib/celebrate", () => ({ celebrate: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ track, trackOnce: vi.fn() }));
vi.mock("@/lib/analytics/index", () => ({ track, trackOnce: vi.fn() }));

startBackend();

const PLAN = {
  payhere_sub_id: "S1",
  package_id: "p1",
  package_name: "Shrimp Weekly",
  frequency: "weekly",
  dca_price: 1000,
  subscription_start_date: "2026-11-23T00:00:00Z",
  created_at: "2026-11-23T00:00:00Z",
  updated_at: "2026-11-23T00:00:00Z",
  is_active: true,
};

/** How many times the page asked for the current plan again */
const planRefreshes = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(
    ([filters]) =>
      JSON.stringify((filters as { queryKey?: unknown } | undefined)?.queryKey) ===
      JSON.stringify(queryKeys.subscriptionCurrent)
  ).length;

describe("plan payment success", () => {
  beforeEach(() => {
    signOut();
    setPlatform(webPlatform());
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("keeps refetching the plan for ~30 s, since the webhook usually lands after the redirect", async () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    renderScreen(<PaymentSuccessPage />, { queryClient });

    expect(screen.getByText("Payment successful")).toBeTruthy();
    expect(planRefreshes(invalidate)).toBe(1);

    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(planRefreshes(invalidate)).toBe(2);

    await act(() => vi.advanceTimersByTimeAsync(25_000));
    expect(planRefreshes(invalidate)).toBe(5);

    // And then stops
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(planRefreshes(invalidate)).toBe(5);
  });

  it("stops refetching once the member leaves the page", async () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const { unmount } = renderScreen(<PaymentSuccessPage />, { queryClient });

    unmount();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(planRefreshes(invalidate)).toBe(1);
  });
});

describe("subscription_started", () => {
  beforeEach(async () => {
    setPlatform(webPlatform());
    sessionStorage.clear();
    track.mockReset();
    await signInWeb();
  });

  it("waits for PayHere's confirmation, not for landing on the page", async () => {
    let paid = false;
    const asked = backend("GET", "/subscription/current", () =>
      paid ? PLAN : Response.json({ message: "Subscription not found" }, { status: 404 })
    );
    planCheckoutStarted(null);
    track.mockReset();
    const { queryClient } = renderScreen(<PaymentSuccessPage />);

    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(track).not.toHaveBeenCalled();

    // The webhook landed: the page's next refetch finds the plan
    paid = true;
    await act(() => queryClient.invalidateQueries({ queryKey: queryKeys.subscriptionCurrent }));
    await waitFor(() => expect(track).toHaveBeenCalledWith("subscription_started"));
    expect(track).toHaveBeenCalledTimes(1);
  });

  it("isn't sent when the page is opened without a checkout", async () => {
    const asked = backend("GET", "/subscription/current", PLAN);
    const { queryClient } = renderScreen(<PaymentSuccessPage />);
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(track).not.toHaveBeenCalled();
  });

  it("isn't sent when the plan can't be read", async () => {
    const asked = backend("GET", "/subscription/current", failWith(500, "Down"));
    planCheckoutStarted(null);
    track.mockReset();
    const { queryClient } = renderScreen(<PaymentSuccessPage />);
    await waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(track).not.toHaveBeenCalled();
  });
});
