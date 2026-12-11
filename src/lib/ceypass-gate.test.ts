import { describe, expect, it } from "vitest";
import { ceyPassGateReason, type CeyPassLoginStatus } from "@/lib/ceypass-gate";

const login = (status: CeyPassLoginStatus) => ({ login: { status }, required: false });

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
    expect(ceyPassGateReason({ login: null, required: true }, false)).toBe("connect_required");
  });

  it("a 403 keeps what the login said about why", () => {
    expect(ceyPassGateReason({ login: { status: "conflict" }, required: true }, false)).toBe(
      "conflict"
    );
  });

  it("nothing heard yet: no gate", () => {
    expect(ceyPassGateReason({ login: null, required: false }, true)).toBeNull();
  });
});
