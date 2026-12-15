import { describe, expect, it } from "vitest";
import { walletSetupNeeded } from "@/lib/wallet-setup";

describe("walletSetupNeeded", () => {
  const base = { web: true, walletStatus: "ready" as const, meUpdatedAt: 1000, requiredAt: null };

  it("web, /user/me says none: yes", () => {
    expect(walletSetupNeeded({ ...base, walletStatus: "none" })).toBe(true);
  });

  it("web with a wallet: no", () => {
    expect(walletSetupNeeded(base)).toBe(false);
  });

  it("a 409 wallet_required after /user/me said ready: yes", () => {
    expect(walletSetupNeeded({ ...base, requiredAt: 2000 })).toBe(true);
  });

  it("a fresher /user/me saying ready wins over an older 409", () => {
    expect(walletSetupNeeded({ ...base, requiredAt: 500 })).toBe(false);
  });

  it("an older backend without wallet_status: no", () => {
    expect(walletSetupNeeded({ ...base, walletStatus: undefined })).toBe(false);
  });

  it("Mini App: never", () => {
    expect(walletSetupNeeded({ ...base, web: false, walletStatus: "none", requiredAt: 2000 })).toBe(
      false
    );
  });
});
