// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const ga = vi.fn();
const pixel = vi.fn();
const posthog = vi.fn();
let consent: "accepted" | "declined" | null = null;

vi.mock("./ga", () => ({
  gaOn: true,
  gaEvent: (...a: unknown[]) => ga(...a),
  gaPageView: vi.fn(),
  startGa: vi.fn(),
  stopGa: vi.fn(),
}));
vi.mock("./meta", () => ({
  pixelOn: true,
  pixelEvent: (...a: unknown[]) => pixel(...a),
  pixelPageView: vi.fn(),
  startPixel: vi.fn(),
  stopPixel: vi.fn(),
}));
vi.mock("./posthog", () => ({
  posthogOn: true,
  capturePosthog: (...a: unknown[]) => posthog(...a),
  startPosthog: vi.fn(),
  stopPosthog: vi.fn(),
}));
vi.mock("./consent", () => ({
  getConsent: () => consent,
  setConsent: vi.fn(),
  useConsent: vi.fn(),
}));

async function load() {
  vi.resetModules();
  return import("./index");
}

describe("key events", () => {
  beforeEach(() => {
    ga.mockClear();
    pixel.mockClear();
    posthog.mockClear();
    consent = null;
    sessionStorage.clear();
    localStorage.clear();
  });

  it("holds a sign-up made before the choice and sends it on Accept", async () => {
    const a = await load();
    a.track("sign_up", { method: "telegram" });
    expect(posthog).toHaveBeenCalledWith("sign_up", { method: "telegram" });
    expect(ga).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("bitcoin-deepa-analytics-held")).not.toContain("tg");

    consent = "accepted";
    a.startAnalytics({ inTelegram: false });
    expect(ga).toHaveBeenCalledWith("sign_up", { method: "telegram" });
    expect(pixel).toHaveBeenCalledWith("CompleteRegistration", undefined);
    // Sent once only
    a.startAnalytics({ inTelegram: false });
    expect(ga).toHaveBeenCalledTimes(1);
  });

  it("drops held key events on Decline", async () => {
    const a = await load();
    a.track("sign_up", { method: "telegram" });
    consent = "declined";
    a.stopAnalytics();
    consent = "accepted";
    a.startAnalytics({ inTelegram: false });
    expect(ga).not.toHaveBeenCalled();
  });

  it("doesn't hold ordinary events", async () => {
    const a = await load();
    a.track("send_completed");
    consent = "accepted";
    a.startAnalytics({ inTelegram: false });
    expect(ga).not.toHaveBeenCalled();
    expect(posthog).toHaveBeenCalledWith("send_completed", undefined);
  });

  it("holds a key event fired before the tools start for a member who already accepted", async () => {
    consent = "accepted";
    const a = await load();
    a.track("subscription_started");
    expect(ga).not.toHaveBeenCalled();
    a.startAnalytics({ inTelegram: false });
    expect(ga).toHaveBeenCalledWith("subscription_started", undefined);
  });

  it("sends a completed order once per device, without its id", async () => {
    consent = "accepted";
    const a = await load();
    a.startAnalytics({ inTelegram: false });
    a.trackOnce("buy_order_completed", "ord_9");
    a.trackOnce("buy_order_completed", "ord_9");
    a.trackOnce("buy_order_completed", "ord_10");
    expect(ga).toHaveBeenCalledTimes(2);
    expect(JSON.stringify([ga.mock.calls, pixel.mock.calls, posthog.mock.calls])).not.toContain(
      "ord_"
    );
  });

  it("counts a web sign-up from the CeyPass return once, and cleans the address", async () => {
    window.history.replaceState(null, "", "/dashboard?tab=wallet&new_member=1#top");
    const a = await load();
    a.takeNewMemberSignUp();
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(
      "/dashboard?tab=wallet#top"
    );
    expect(posthog).toHaveBeenCalledWith("sign_up", { method: "ceypass" });

    // Held until the member chooses, like the Mini App's sign-up
    consent = "accepted";
    a.startAnalytics({ inTelegram: false });
    expect(ga).toHaveBeenCalledWith("sign_up", { method: "ceypass" });
    expect(pixel).toHaveBeenCalledWith("CompleteRegistration", undefined);

    // The address is clean now: a second read (a re-render, a reload) counts nothing
    a.takeNewMemberSignUp();
    expect(posthog).toHaveBeenCalledTimes(1);
  });

  it("leaves a sign-up in CeyPass's small window to the page that opened it", async () => {
    window.history.replaceState(null, "", "/?ceypass=signed_in&new_member=1");
    window.name = "ceypass-sign-in";
    window.opener = window;
    try {
      const a = await load();
      a.takeNewMemberSignUp();
      expect(posthog).not.toHaveBeenCalled();
      // Still there for the page that opened it to read
      expect(window.location.search).toBe("?ceypass=signed_in&new_member=1");
    } finally {
      window.name = "";
      window.opener = null;
    }
  });

  it("counts nothing without the marker, and leaves the address alone", async () => {
    window.history.replaceState(null, "", "/dashboard?new_members=1");
    const a = await load();
    a.takeNewMemberSignUp();
    expect(window.location.search).toBe("?new_members=1");
    expect(posthog).not.toHaveBeenCalled();
  });
});
