// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backend, startBackend } from "@/test/server";

startBackend();

// A VAPID public key (65 bytes, base64url) and another one, as the server sends them
const KEY = `B${"A".repeat(86)}`;
const OTHER_KEY = `B${"Q".repeat(86)}`;
const DEVICE = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  platform: "android",
  categories: { MONEY: true, ACCOUNT: true },
};

interface FakeSubscription {
  endpoint: string;
  options: { applicationServerKey: ArrayBufferLike };
  toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
  unsubscribe: () => Promise<boolean>;
}

/** A browser that can do Web Push: Notification, a service worker and its PushManager */
function fakeBrowser({ permission = "default" as NotificationPermission, grant = "granted" } = {}) {
  let subscription: FakeSubscription | null = null;
  function fakeSubscription(key: Uint8Array): FakeSubscription {
    const sub: FakeSubscription = {
      endpoint: DEVICE.endpoint,
      options: { applicationServerKey: key.buffer },
      toJSON: () => ({ endpoint: DEVICE.endpoint, keys: { p256dh: "p256", auth: "secret" } }),
      unsubscribe: vi.fn(async () => {
        subscription = null;
        return true;
      }),
    };
    return sub;
  }
  const pushManager = {
    getSubscription: vi.fn(async () => subscription),
    subscribe: vi.fn(async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
      subscription = fakeSubscription(applicationServerKey);
      return subscription;
    }),
  };
  const notification = {
    permission,
    requestPermission: vi.fn(async () => {
      notification.permission = grant as NotificationPermission;
      return grant;
    }),
  };
  vi.stubGlobal("Notification", notification);
  vi.stubGlobal("PushManager", function PushManager() {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: vi.fn(async () => ({ pushManager })) },
  });
  Object.defineProperty(navigator, "userAgent", {
    configurable: true,
    value: "Mozilla/5.0 (Linux; Android 14) Chrome/131",
  });
  return {
    pushManager,
    notification,
    subscribed: () => subscription,
    preSubscribe: (key: string, keyBytes: (k: string) => Uint8Array) => {
      subscription = fakeSubscription(keyBytes(key));
    },
  };
}

async function load() {
  vi.resetModules();
  return import("@/lib/push");
}

describe("push", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "serviceWorker");
    Reflect.deleteProperty(navigator, "userAgent");
  });

  it("is unsupported without the Push API, and asks iPhone Safari to install the app", async () => {
    const push = await load();
    expect(push.pushEnv()).toBe("unsupported");
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
    });
    expect(push.pushEnv()).toBe("ios-install");
  });

  it("turns push on: permission first, then subscribes with the server's key and registers the device", async () => {
    const browser = fakeBrowser();
    const push = await load();
    backend("GET", "/push/key", { key: KEY });
    const registered = backend("POST", "/push", DEVICE);

    await expect(push.enablePush("member-1")).resolves.toBe("on");

    expect(browser.notification.requestPermission).toHaveBeenCalled();
    const [{ applicationServerKey }] = browser.pushManager.subscribe.mock.calls[0];
    expect(Array.from(applicationServerKey)).toEqual(Array.from(push.keyBytes(KEY)));
    expect(registered[0].body).toEqual({
      endpoint: DEVICE.endpoint,
      p256dh: "p256",
      auth: "secret",
      platform: "android",
      userAgent: expect.stringContaining("Android"),
    });
    expect(localStorage.getItem("bitcoin-deepa-push-user")).toBe("member-1");
  });

  it("stops at a refused permission without calling the server", async () => {
    fakeBrowser({ grant: "denied" });
    const push = await load();
    await expect(push.enablePush("member-1")).resolves.toBe("denied");
  });

  it("says so when the server has push off", async () => {
    fakeBrowser();
    const push = await load();
    backend("GET", "/push/key", { key: null });
    await expect(push.enablePush("member-1")).resolves.toBe("server-off");
  });

  it("re-registers the same member's device on start, and a new key gets a new subscription", async () => {
    const browser = fakeBrowser({ permission: "granted" });
    const push = await load();
    browser.preSubscribe(OTHER_KEY, push.keyBytes);
    localStorage.setItem("bitcoin-deepa-push-user", "member-1");
    backend("GET", "/push/key", { key: KEY });
    const registered = backend("POST", "/push", DEVICE);

    await push.syncPush("member-1");

    expect(browser.pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(registered).toHaveLength(1);
  });

  it("never carries push over to another member signing in on the device", async () => {
    const browser = fakeBrowser({ permission: "granted" });
    const push = await load();
    browser.preSubscribe(KEY, push.keyBytes);
    localStorage.setItem("bitcoin-deepa-push-user", "member-1");

    await push.syncPush("member-2");

    expect(browser.subscribed()).toBeNull();
  });

  it("forgets the device on logout: removed on the server, then in the browser", async () => {
    const browser = fakeBrowser({ permission: "granted" });
    const push = await load();
    browser.preSubscribe(KEY, push.keyBytes);
    const removed = backend("POST", "/push/remove", {});

    await push.forgetPushOnLogout();

    expect(removed[0].body).toEqual({ endpoint: DEVICE.endpoint });
    expect(browser.subscribed()).toBeNull();
  });

  it("drops the subscription when signed out another way, and the same member gets it back", async () => {
    const browser = fakeBrowser({ permission: "granted" });
    const push = await load();
    browser.preSubscribe(KEY, push.keyBytes);
    localStorage.setItem("bitcoin-deepa-push-user", "member-1");

    await push.dropPushLocally();
    expect(browser.subscribed()).toBeNull();
    // Kept: signing back in turns push on again without asking
    expect(localStorage.getItem("bitcoin-deepa-push-user")).toBe("member-1");

    backend("GET", "/push/key", { key: KEY });
    const registered = backend("POST", "/push", DEVICE);
    await push.syncPush("member-1");
    expect(registered).toHaveLength(1);
    expect(browser.notification.requestPermission).not.toHaveBeenCalled();
  });

  it("does nothing on logout where push isn't available", async () => {
    const push = await load();
    await expect(push.forgetPushOnLogout()).resolves.toBeUndefined();
  });
});
