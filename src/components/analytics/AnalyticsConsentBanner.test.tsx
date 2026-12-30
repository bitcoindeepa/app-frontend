// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { setPlatform, webPlatform } from "@/test/platform";
import { AnalyticsConsentBanner, BANNER_DELAY_MS } from "./AnalyticsConsentBanner";

const nav = vi.hoisted(() => ({ pathname: "/" }));
const analytics = vi.hoisted(() => ({ consent: null as "accepted" | "declined" | null }));

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
vi.mock("@/lib/analytics", () => ({
  analyticsOn: true,
  useConsent: () => analytics.consent,
  setConsent: vi.fn(),
  startAnalytics: vi.fn(),
  track: vi.fn(),
}));

const banner = () => screen.queryByRole("dialog", { name: "Analytics consent" });

describe("AnalyticsConsentBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setPlatform(webPlatform());
    nav.pathname = "/";
    analytics.consent = null;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("never shows on the sign-in screen", () => {
    render(<AnalyticsConsentBanner />);
    act(() => vi.advanceTimersByTime(BANNER_DELAY_MS * 2));
    expect(banner()).toBeNull();
  });

  it("shows inside the app only after the delay, which keeps counting across screens", () => {
    nav.pathname = "/dashboard";
    const view = render(<AnalyticsConsentBanner />);
    act(() => vi.advanceTimersByTime(BANNER_DELAY_MS - 5_000));
    expect(banner()).toBeNull();
    // Moving to another tab doesn't restart the wait.
    nav.pathname = "/dashboard/activity";
    view.rerender(<AnalyticsConsentBanner />);
    act(() => vi.advanceTimersByTime(5_000));
    expect(banner()).not.toBeNull();
  });

  it("stays hidden once the member has decided", () => {
    nav.pathname = "/dashboard";
    analytics.consent = "declined";
    render(<AnalyticsConsentBanner />);
    act(() => vi.advanceTimersByTime(BANNER_DELAY_MS));
    expect(banner()).toBeNull();
  });
});
