"use client";

import { useSyncExternalStore } from "react";
import fetchy from "@/lib/fetchy";

/*
 * Push notifications on this device (web / installed PWA only; the Mini App
 * has Telegram's own messages). Same design as CeyFi's: the browser holds the
 * subscription (service worker + PushManager), the backend holds where to
 * send and which categories this device wants (`/push`). This module keeps
 * the two in step and exposes one snapshot for the UI.
 *
 * - "unsupported": no Push API, or no service worker (dev builds don't register one).
 * - "ios-install": iOS only delivers Web Push to the Home Screen app (16.4+), never to Safari tabs.
 * - "denied": the member blocked notifications; only the browser / OS settings can undo that.
 * - "server-off": the backend has no VAPID keys configured.
 * - "off" / "on": whether this device is subscribed for the signed-in member.
 *
 * `bitcoin-deepa-push-user` remembers which member switched push on here, so the
 * same member signing back in is resubscribed silently (permission is already
 * granted) and a different one is not.
 */

export type PushStatus = "unsupported" | "ios-install" | "denied" | "server-off" | "off" | "on";
export type PushPlatform = "ios_pwa" | "android" | "desktop" | "browser";
/** Per-device switches; announcements always come while push is on */
export type PushCategories = { money: boolean; account: boolean };

type Snapshot = {
  status: PushStatus;
  categories: PushCategories | null;
  endpoint: string | null;
  /** The first check of this browser finished */
  ready: boolean;
};

/** The backend's row for this device */
type DeviceResponse = {
  endpoint: string;
  platform: PushPlatform;
  categories: { MONEY: boolean; ACCOUNT: boolean };
};

const USER_KEY = "bitcoin-deepa-push-user";
const DEFAULT_CATEGORIES: PushCategories = { money: true, account: true };

const toCategories = (r: DeviceResponse): PushCategories => ({
  money: r.categories.MONEY,
  account: r.categories.ACCOUNT,
});

let snap: Snapshot = { status: "off", categories: null, endpoint: null, ready: false };
let serverKey: string | null | undefined;
const listeners = new Set<() => void>();
const set = (patch: Partial<Snapshot>) => {
  snap = { ...snap, ...patch };
  listeners.forEach((l) => l());
};

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
const owner = () => storage()?.getItem(USER_KEY) ?? null;
const setOwner = (userId: string | null) => {
  if (userId) storage()?.setItem(USER_KEY, userId);
  else storage()?.removeItem(USER_KEY);
};

const standalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

// iPadOS reports itself as a Mac; touch points tell them apart.
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes("Mac") && navigator.maxTouchPoints > 1);

/** What the browser can do, before asking anything. */
export function pushEnv(): "ok" | "unsupported" | "ios-install" {
  if (typeof window === "undefined") return "unsupported";
  const missing =
    !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window);
  // iOS Safari tabs have no Notification at all; installing the app adds it
  if (missing) return isIos() && !standalone() ? "ios-install" : "unsupported";
  return "ok";
}

export function pushPlatform(): PushPlatform {
  if (isIos()) return standalone() ? "ios_pwa" : "browser";
  if (/Android/i.test(navigator.userAgent)) return "android";
  return standalone() ? "desktop" : "browser";
}

/** The registered worker, if any. Never waits: in dev there is none and `ready` would hang. */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration("/")) ?? null;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  return (await (await registration())?.pushManager.getSubscription()) ?? null;
}

/** The server's VAPID key, fetched once per page load. */
async function key(): Promise<string | null> {
  if (serverKey === undefined) {
    serverKey = (await fetchy.get<{ key: string | null }>("/push/key")).key;
  }
  return serverKey;
}

/** Fetch the key ahead, so `enablePush` can call the browser straight from the tap (Safari wants the gesture intact). */
export const preloadPushKey = () => {
  void key().catch(() => {});
};

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Whether a subscription was made with this VAPID key (a new key needs a fresh subscription). */
export function sameKey(sub: PushSubscription, vapid: string): boolean {
  const k = sub.options?.applicationServerKey;
  if (!k) return false;
  const a = new Uint8Array(k);
  const b = keyBytes(vapid);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

async function subscribeHere(vapid: string): Promise<PushSubscription> {
  const reg = await registration();
  if (!reg) throw new Error("no-worker");
  const existing = await reg.pushManager.getSubscription();
  if (existing && sameKey(existing, vapid)) return existing;
  if (existing) await existing.unsubscribe().catch(() => {});
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(vapid),
  });
}

async function register(sub: PushSubscription): Promise<PushCategories> {
  const json = sub.toJSON();
  const res = await fetchy.post<DeviceResponse>("/push", {
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh,
    auth: json.keys?.auth,
    platform: pushPlatform(),
    userAgent: navigator.userAgent.slice(0, 500),
  });
  return toCategories(res);
}

/** Re-reads permission and subscription into the snapshot. */
export async function refreshPush(): Promise<void> {
  try {
    const env = pushEnv();
    if (env !== "ok") return set({ status: env });
    if (Notification.permission === "denied") return set({ status: "denied" });
    if (!(await registration())) return set({ status: "unsupported" });
    const sub = await currentSubscription();
    set({
      status: sub && Notification.permission === "granted" ? "on" : "off",
      endpoint: sub?.endpoint ?? null,
    });
  } catch {
    set({ status: "unsupported" });
  } finally {
    if (!snap.ready) set({ ready: true });
  }
}

/**
 * Turn push on for `userId`. Call straight from a tap: the permission prompt
 * comes first, before any network call, because Safari only shows it inside
 * the member's gesture. Returns the resulting status.
 */
export async function enablePush(userId: string): Promise<PushStatus> {
  const env = pushEnv();
  if (env !== "ok") {
    set({ status: env });
    return env;
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    set({ status: permission === "denied" ? "denied" : "off" });
    return snap.status;
  }
  const vapid = await key();
  if (!vapid) {
    set({ status: "server-off" });
    return "server-off";
  }
  const sub = await subscribeHere(vapid);
  const categories = await register(sub);
  setOwner(userId);
  set({ status: "on", endpoint: sub.endpoint, categories });
  return "on";
}

/** Turn push off on this device: tell the server (best effort), then drop the browser's subscription. */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  setOwner(null);
  if (sub) {
    await fetchy.post("/push/remove", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  set({ status: pushEnv() === "ok" ? "off" : snap.status, endpoint: null, categories: null });
}

/**
 * Logging out, while the session still works: remove this device on the
 * server and drop the browser's subscription, so it stops getting the old
 * member's notifications. Keeps the owner, so the same member signing back in
 * gets push again without being asked. Never throws.
 */
export async function forgetPushOnLogout(): Promise<void> {
  try {
    const sub = await currentSubscription();
    if (!sub) return;
    await fetchy.post("/push/remove", { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
    set({ status: snap.status === "on" ? "off" : snap.status, endpoint: null, categories: null });
  } catch {
    // Push isn't available here: nothing to forget
  }
}

/**
 * Signed out any other way (a 401 after the session expired or was revoked,
 * or "log out of all devices" from another device): drop the browser's
 * subscription so this device stops getting that member's notifications. The
 * server can't be told without a session; its next push here gets a 410 and
 * the row goes. Keeps the owner, so the same member signing back in gets push
 * again without being asked. Never throws.
 */
export async function dropPushLocally(): Promise<void> {
  try {
    const sub = await currentSubscription();
    if (sub) await sub.unsubscribe().catch(() => {});
  } catch {
    // Push isn't available here
  }
  set({ status: snap.status === "on" ? "off" : snap.status, endpoint: null, categories: null });
}

/**
 * After sign-in and on every start: make sure this device's subscription is
 * on the server for this member. The register call is an upsert, so this also
 * picks up a subscription the browser renewed by itself.
 */
export async function syncPush(userId: string): Promise<void> {
  await refreshPush();
  if (pushEnv() !== "ok" || Notification.permission !== "granted") return;
  try {
    const sub = await currentSubscription();
    if (owner() !== userId) {
      // Someone else turned push on here, or nobody did: never carry it over to this member
      if (sub) await sub.unsubscribe().catch(() => {});
      return set({ status: "off", endpoint: null, categories: null });
    }
    const vapid = await key();
    if (!vapid) return set({ status: "server-off" });
    const fresh = sub && sameKey(sub, vapid) ? sub : await subscribeHere(vapid);
    const categories = await register(fresh);
    set({ status: "on", endpoint: fresh.endpoint, categories });
  } catch {
    // Offline or the server refused: the next start tries again
  }
}

export async function setPushCategory(patch: Partial<PushCategories>): Promise<void> {
  if (!snap.endpoint) return;
  const before = snap.categories;
  set({ categories: { ...(before ?? DEFAULT_CATEGORIES), ...patch } });
  try {
    const res = await fetchy.patch<DeviceResponse>("/push", { endpoint: snap.endpoint, ...patch });
    set({ categories: toCategories(res) });
  } catch (e) {
    set({ categories: before });
    throw e;
  }
}

/** A sample notification to this device. */
export async function sendTestPush(): Promise<boolean> {
  if (!snap.endpoint) return false;
  const res = await fetchy.post<{ delivered: boolean }>("/push/test", { endpoint: snap.endpoint });
  return res.delivered;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const SERVER: Snapshot = { status: "off", categories: null, endpoint: null, ready: false };

/** This device's push state for the UI. `ready` is false until the first check finished. */
export function usePush(): Snapshot {
  return useSyncExternalStore(
    subscribe,
    () => snap,
    () => SERVER
  );
}

/** For tests: forget the cached key and state */
export function resetPushForTests(): void {
  serverKey = undefined;
  snap = { status: "off", categories: null, endpoint: null, ready: false };
}
