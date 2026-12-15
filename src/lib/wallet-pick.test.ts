// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWalletPick,
  getWalletPick,
  pickWallet,
  subscribeWalletPick,
  withWallet,
} from "@/lib/wallet-pick";

/** An in-memory Storage: one per "tab" (sessionStorage), one for the browser (localStorage) */
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(i: number) {
    return [...this.items.keys()][i] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
}

let browser: MemoryStorage;
const tabs = { a: new MemoryStorage(), b: new MemoryStorage() };
let current: keyof typeof tabs = "a";
/** Act as one tab of the same browser */
const inTab = (tab: keyof typeof tabs) => (current = tab);

beforeEach(() => {
  browser = new MemoryStorage();
  tabs.a = new MemoryStorage();
  tabs.b = new MemoryStorage();
  inTab("a");
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => tabs[current]);
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => browser);
});

afterEach(() => vi.restoreAllMocks());

describe("wallet pick", () => {
  it("none at first: the backend uses the member's first wallet", () => {
    expect(getWalletPick()).toBeNull();
    expect(withWallet(["wallet-summary"])).toEqual(["wallet-summary", "first"]);
  });

  it("each tab keeps its own pick", () => {
    pickWallet("w_tg");
    inTab("b");
    // A new tab starts where this browser last was
    expect(getWalletPick()).toBe("w_tg");
    pickWallet("w_web");

    inTab("a");
    expect(getWalletPick()).toBe("w_tg");
    expect(withWallet(["p2p", "me"])).toEqual(["p2p", "me", "w_tg"]);
    inTab("b");
    expect(getWalletPick()).toBe("w_web");
  });

  it("a tab that already picked doesn't follow another tab's later pick", () => {
    pickWallet("w_tg");
    inTab("b");
    pickWallet("w_web");
    inTab("a");
    expect(getWalletPick()).toBe("w_tg");
  });

  it("tells listeners about a change (not a repeat), and forgetting goes back to the first wallet", () => {
    const changed = vi.fn();
    const stop = subscribeWalletPick(changed);
    pickWallet("w_web");
    pickWallet("w_web");
    expect(changed).toHaveBeenCalledTimes(1);

    clearWalletPick();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(getWalletPick()).toBeNull();
    // A new tab doesn't start on the forgotten wallet either
    inTab("b");
    expect(getWalletPick()).toBeNull();
    stop();
  });
});
