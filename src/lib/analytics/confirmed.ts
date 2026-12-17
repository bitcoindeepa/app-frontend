import type { P2pTransfer } from "@/lib/p2p";
import { FINAL_P2P_STATUSES } from "@/lib/p2p";
import type { Subscription } from "@/lib/types";
import { track, trackOnce } from "./index";

/*
 * Events that count only once the backend confirms them: a plan is started
 * when its first payment went through, a send is completed when the transfer
 * says so. What this tab is waiting for is kept in sessionStorage (it survives
 * the trip to PayHere and a reload); the ids in it are never sent.
 */

const PLAN_KEY = "bitcoin-deepa-analytics-plan-checkout";
const SENDS_KEY = "bitcoin-deepa-analytics-sends";

function read<T>(key: string): T | null {
  try {
    return JSON.parse(window.sessionStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the event is not sent, rather than sent too early
  }
}

/**
 * Off to PayHere for a plan. Remembers the plan they already have, if any, so
 * a switch isn't counted from the plan being replaced.
 */
export function planCheckoutStarted(current: Subscription | null | undefined): void {
  const switching = !!current?.isActive;
  track("plan_checkout_started", { kind: switching ? "switch" : "new" });
  write(PLAN_KEY, { previous: switching ? (current.payhereSubId ?? null) : null });
}

/**
 * The current plan as the backend has it. After a checkout in this tab, a
 * different active plan means its first payment went through (the backend
 * creates the plan then): `subscription_started`, once.
 */
export function planSeen(plan: Subscription | null | undefined): void {
  if (!plan?.isActive || !plan.payhereSubId) return;
  const checkout = read<{ previous: string | null }>(PLAN_KEY);
  if (!checkout || plan.payhereSubId === checkout.previous) return;
  write(PLAN_KEY, null);
  track("subscription_started");
}

function readSends(): string[] {
  const list = read<unknown>(SENDS_KEY);
  return Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
}

/** A send was accepted: counted now if it's already completed, else when `transferSeen` says so. */
export function sendSubmitted(transfer: P2pTransfer): void {
  if (transfer.status === "completed") {
    trackOnce("send_completed", transfer.id, { visit: true });
  } else if (!FINAL_P2P_STATUSES.includes(transfer.status)) {
    write(SENDS_KEY, [...new Set([...readSends(), transfer.id])].slice(-20));
  }
}

/** A transfer's latest status. Only sends made in this tab count, not old ones opened from Activity. */
export function transferSeen(transfer: P2pTransfer): void {
  if (!FINAL_P2P_STATUSES.includes(transfer.status)) return;
  const waiting = readSends();
  if (!waiting.includes(transfer.id)) return;
  const rest = waiting.filter((id) => id !== transfer.id);
  write(SENDS_KEY, rest.length ? rest : null);
  if (transfer.status === "completed") {
    trackOnce("send_completed", transfer.id, { visit: true });
  }
}
