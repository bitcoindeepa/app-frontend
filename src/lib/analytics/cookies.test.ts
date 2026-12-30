// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://app.bitcoindeepa.com/dashboard"}
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteTrackingCookies } from "./cookies";

let consent: "accepted" | "declined" | null = null;
vi.mock("./consent", () => ({
  getConsent: () => consent,
  setConsent: vi.fn(),
  useConsent: vi.fn(),
}));
vi.mock("./ga", () => ({
  gaOn: true,
  gaEvent: vi.fn(),
  gaPageView: vi.fn(),
  startGa: vi.fn(),
  stopGa: vi.fn(),
}));

const names = () =>
  document.cookie
    .split("; ")
    .filter(Boolean)
    .map((c) => c.split("=")[0])
    .sort();

/** What GA and the Pixel leave behind (on the parent domain), and cookies that aren't theirs */
function setCookies() {
  for (const name of ["_ga", "_ga_VX3KGZGMYL", "_fbp", "_fbc"])
    document.cookie = `${name}=1; Path=/; Domain=.bitcoindeepa.com`;
  document.cookie = "_ga_HOSTONLY=1; Path=/";
  document.cookie = "_gallery=1; Path=/";
  document.cookie = "c15t=1; Path=/; Domain=.bitcoindeepa.com";
}
const THEIRS = ["_fbc", "_fbp", "_ga", "_ga_HOSTONLY", "_ga_VX3KGZGMYL"];
const OTHERS = ["_gallery", "c15t"];

beforeEach(() => {
  consent = null;
  setCookies();
});

describe("tracking cookies", () => {
  it("deletes GA's and the Pixel's, on this host and its parent domain, and no others", () => {
    expect(names()).toEqual([...THEIRS, ...OTHERS].sort());
    deleteTrackingCookies();
    expect(names()).toEqual(OTHERS);
  });

  it("go when consent is withdrawn", async () => {
    vi.resetModules();
    const { startAnalytics, stopAnalytics } = await import("./index");
    consent = "accepted";
    startAnalytics({ inTelegram: false });
    expect(names()).toEqual([...THEIRS, ...OTHERS].sort());

    consent = "declined";
    stopAnalytics();
    expect(names()).toEqual(OTHERS);
  });

  it("stay on a visit that never accepted here: they may be the website's", async () => {
    vi.resetModules();
    const { stopAnalytics } = await import("./index");
    stopAnalytics();
    consent = "declined";
    stopAnalytics();
    expect(names()).toEqual([...THEIRS, ...OTHERS].sort());
  });
});
