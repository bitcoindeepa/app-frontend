import { beforeEach, describe, expect, it } from "vitest";
import {
  accountOnHold,
  ceyPassGateReason,
  ceyPassRequired,
  clearCeyPassGate,
  clearOnHold,
  getCeyPassGateSnapshot,
  setCeyPassLogin,
  type CeyPassLoginStatus,
} from "@/lib/ceypass-gate";

const login = (status: CeyPassLoginStatus) => ({
  login: { status },
  required: false,
  onHold: false,
});

describe("ceyPassGateReason", () => {
  it.each(["connect_required", "conflict", "unavailable"] as const)(
    "a login answering %s shows the gate while the backend requires CeyPass",
    (status) => {
      expect(ceyPassGateReason(login(status), true)).toBe(status);
    }
  );

  it.each(["connect_required", "conflict", "unavailable"] as const)(
    "a login answering %s changes nothing while the backend's gate is off",
    (status) => {
      expect(ceyPassGateReason(login(status), false)).toBeNull();
    }
  );

  it.each(["off", "connected"] as const)("a login answering %s lets them in", (status) => {
    expect(ceyPassGateReason(login(status), true)).toBeNull();
  });

  it("a 403 ceypass_required shows the connect screen, even before GET /auth/ceypass answers", () => {
    expect(ceyPassGateReason({ login: null, required: true, onHold: false }, false)).toBe(
      "connect_required"
    );
  });

  it("a 403 keeps what the login said about why", () => {
    expect(
      ceyPassGateReason({ login: { status: "conflict" }, required: true, onHold: false }, false)
    ).toBe("conflict");
  });

  it("nothing heard yet: no gate", () => {
    expect(ceyPassGateReason({ login: null, required: false, onHold: false }, true)).toBeNull();
  });

  it("a login answering on_hold shows the on-hold screen, whatever the backend's gate says", () => {
    expect(ceyPassGateReason(login("on_hold"), true)).toBe("on_hold");
    expect(ceyPassGateReason(login("on_hold"), false)).toBe("on_hold");
  });

  it("a 403 account_on_hold shows it before anything else", () => {
    expect(
      ceyPassGateReason(
        { login: { status: "connect_required" }, required: true, onHold: true },
        true
      )
    ).toBe("on_hold");
    expect(ceyPassGateReason({ login: null, required: false, onHold: true }, false)).toBe(
      "on_hold"
    );
  });
});

describe("clearOnHold", () => {
  beforeEach(() => clearCeyPassGate());

  it("drops the hold from a 403 and keeps everything else", () => {
    setCeyPassLogin({ status: "connected" });
    ceyPassRequired();
    accountOnHold();
    clearOnHold();
    expect(getCeyPassGateSnapshot()).toEqual({
      login: { status: "connected" },
      required: true,
      onHold: false,
    });
  });

  it("a login that said on_hold now counts as connected", () => {
    setCeyPassLogin({ status: "on_hold" });
    clearOnHold();
    expect(getCeyPassGateSnapshot().login).toEqual({ status: "connected" });
  });

  it("changes nothing when nothing is on hold", () => {
    setCeyPassLogin({ status: "conflict", code: "ceypass_in_use" });
    const before = getCeyPassGateSnapshot();
    clearOnHold();
    expect(getCeyPassGateSnapshot()).toBe(before);
  });
});
