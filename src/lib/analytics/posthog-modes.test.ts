import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ph = vi.hoisted(() => ({
  init: vi.fn(),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  capture: vi.fn(),
}));
vi.mock("posthog-js", () => ({ default: ph }));

async function load() {
  vi.resetModules();
  return import("./posthog");
}

describe("PostHog modes", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test");
    for (const fn of Object.values(ph)) fn.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("before a choice: runs cookieless (on_reject + opt-out) and still captures", async () => {
    const p = await load();
    p.stopPosthog();
    expect(ph.init).toHaveBeenCalledTimes(1);
    expect(ph.init.mock.calls[0][1]).toMatchObject({
      cookieless_mode: "on_reject",
      disable_session_recording: true,
    });
    expect(ph.opt_out_capturing).toHaveBeenCalledTimes(1);
    p.capturePosthog("send_completed");
    expect(ph.capture).toHaveBeenCalledWith("send_completed", undefined);
  });

  it("accept switches to the anonymous id without an extra $opt_in event; decline goes back", async () => {
    const p = await load();
    p.stopPosthog();
    p.startPosthog();
    expect(ph.opt_in_capturing).toHaveBeenCalledWith({ captureEventName: false });
    p.startPosthog();
    expect(ph.opt_in_capturing).toHaveBeenCalledTimes(1);
    p.stopPosthog();
    expect(ph.opt_out_capturing).toHaveBeenCalledTimes(2);
    expect(ph.init).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a key", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "");
    const p = await load();
    p.stopPosthog();
    p.startPosthog();
    p.capturePosthog("send_completed");
    expect(ph.init).not.toHaveBeenCalled();
    expect(ph.capture).not.toHaveBeenCalled();
  });
});
