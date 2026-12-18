// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { setPlatform, webPlatform } from "@/test/platform";
import { Analytics } from "./Analytics";

const calls = vi.hoisted(() => [] as string[]);

vi.mock("@/platform", async () => (await import("@/test/platform")).platformModule());
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("@/lib/analytics", () => ({
  useConsent: () => "accepted",
  takeNewMemberSignUp: () => calls.push("takeNewMemberSignUp"),
  startAnalytics: () => calls.push("startAnalytics"),
  stopAnalytics: () => calls.push("stopAnalytics"),
  analyticsPageView: () => calls.push("analyticsPageView"),
}));

describe("Analytics", () => {
  beforeEach(() => {
    calls.length = 0;
    setPlatform(webPlatform());
  });
  afterEach(cleanup);

  it("takes a web sign-up's marker off the address before the tools start or see a page", () => {
    render(<Analytics />);
    expect(calls).toEqual(["takeNewMemberSignUp", "startAnalytics", "analyticsPageView"]);
  });
});
