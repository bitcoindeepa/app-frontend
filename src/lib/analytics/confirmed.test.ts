// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { P2pTransfer } from "@/lib/p2p";
import type { Subscription } from "@/lib/types";
import { planCheckoutStarted, planSeen, sendSubmitted, transferSeen } from "./confirmed";

const track = vi.hoisted(() => vi.fn());
const trackOnce = vi.hoisted(() => vi.fn());
vi.mock("./index", () => ({ track, trackOnce }));

const plan = (id: string | undefined, isActive = true) =>
  ({ payhereSubId: id, isActive }) as Subscription;
const transfer = (status: P2pTransfer["status"], id = "tr_1") => ({ id, status }) as P2pTransfer;

const started = () => track.mock.calls.filter(([e]) => e === "subscription_started").length;

beforeEach(() => {
  track.mockReset();
  trackOnce.mockReset();
  sessionStorage.clear();
});

describe("subscription_started", () => {
  it("is sent once, when the new plan is active", () => {
    planCheckoutStarted(null);
    expect(track).toHaveBeenCalledWith("plan_checkout_started", { kind: "new" });

    planSeen(null);
    expect(started()).toBe(0);

    planSeen(plan("S1"));
    planSeen(plan("S1"));
    expect(started()).toBe(1);
  });

  it("isn't sent for a plan nobody checked out in this tab (the page opened directly)", () => {
    planSeen(plan("S1"));
    expect(started()).toBe(0);
  });

  it("on a switch, waits for the new plan while the old one still runs", () => {
    planCheckoutStarted(plan("S1"));
    expect(track).toHaveBeenCalledWith("plan_checkout_started", { kind: "switch" });

    planSeen(plan("S1"));
    expect(started()).toBe(0);

    planSeen(plan("S2"));
    expect(started()).toBe(1);
  });

  it("ignores a plan that isn't active", () => {
    planCheckoutStarted(null);
    planSeen(plan("S1", false));
    expect(started()).toBe(0);
  });
});

describe("send_completed", () => {
  it("is sent at once for a send that is already completed", () => {
    sendSubmitted(transfer("completed"));
    expect(trackOnce).toHaveBeenCalledWith("send_completed", "tr_1", { visit: true });
  });

  it.each(["processing", "awaiting_confirmation", "in_flight"] as const)(
    "waits for a send that is still %s",
    (status) => {
      sendSubmitted(transfer(status));
      transferSeen(transfer(status));
      expect(trackOnce).not.toHaveBeenCalled();

      transferSeen(transfer("completed"));
      transferSeen(transfer("completed"));
      expect(trackOnce).toHaveBeenCalledTimes(1);
    }
  );

  it.each(["failed", "cancelled", "expired"] as const)("never counts one that %s", (status) => {
    sendSubmitted(transfer(status));
    sendSubmitted(transfer("processing", "tr_2"));
    transferSeen(transfer(status, "tr_2"));
    expect(trackOnce).not.toHaveBeenCalled();
    expect(sessionStorage).toHaveLength(0);
  });

  it("doesn't count an old transfer opened from Activity", () => {
    transferSeen(transfer("completed"));
    expect(trackOnce).not.toHaveBeenCalled();
  });
});
