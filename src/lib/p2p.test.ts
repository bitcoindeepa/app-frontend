import { describe, expect, it } from "vitest";
import {
  isReloginError,
  looksLikeInvoice,
  normalizeInvoice,
  normalizeRecipient,
  p2pPollInterval,
  recipientLabel,
  withFeeReserve,
  type P2pTransferStatus,
} from "@/lib/p2p";

describe("p2pPollInterval", () => {
  it("doesn't poll before the transfer has loaded", () => {
    expect(p2pPollInterval(undefined)).toBe(false);
  });

  it.each<P2pTransferStatus>(["completed", "failed", "cancelled", "expired"])(
    "stops once the transfer is %s",
    (status) => {
      expect(p2pPollInterval(status)).toBe(false);
    }
  );

  it("polls every 2.5s while it runs or waits for Confirm", () => {
    expect(p2pPollInterval("processing")).toBe(2_500);
    expect(p2pPollInterval("awaiting_confirmation")).toBe(2_500);
  });

  it("polls every 20s while a payment is in flight", () => {
    expect(p2pPollInterval("in_flight")).toBe(20_000);
  });
});

describe("recipientLabel", () => {
  it("shows the name and the @username", () => {
    expect(recipientLabel({ telegram_id: 1, name: "Bob Silva", username: "bob" })).toBe(
      "Bob Silva (@bob)"
    );
  });

  it("doesn't repeat a name that is the @username", () => {
    expect(recipientLabel({ telegram_id: 1, name: "@bob", username: "bob" })).toBe("@bob");
  });

  it("falls back to the name, the @username, then the id", () => {
    expect(recipientLabel({ telegram_id: 1, name: "Bob Silva" })).toBe("Bob Silva");
    expect(recipientLabel({ telegram_id: 1, username: "bob", name: null })).toBe("@bob");
    expect(recipientLabel({ telegram_id: 12345 })).toBe("12345");
    expect(recipientLabel(undefined)).toBe("");
  });
});

describe("helpers", () => {
  it("recognises the relogin error", () => {
    expect(isReloginError("relogin_required")).toBe(true);
    expect(isReloginError("passkey_required")).toBe(false);
    expect(isReloginError(undefined)).toBe(false);
  });

  it("trims the recipient as typed", () => {
    expect(normalizeRecipient("  @Bob ")).toBe("@Bob");
  });
});

describe("invoices", () => {
  it("reads a pasted invoice the way the bot does", () => {
    expect(normalizeInvoice(" Lightning:LNBC10U1P\nABC def ")).toBe("lnbc10u1pabcdef");
  });

  it("knows a bolt11 invoice from other text", () => {
    // BOLT 11's own example: 2,500 µBTC for "1 cup coffee"
    const real =
      "lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpuaztrnwngzn3kdzw5hydlzf03qdgm2hdq27cqv3agm2awhz5se903vruatfhq77w3ls4evs3ch9zw97j25emudupq63nyw24cg27h2rspfj9srp";
    expect(looksLikeInvoice(real)).toBe(true);
    expect(looksLikeInvoice("lntb1u1" + "q".repeat(117))).toBe(true);
    expect(looksLikeInvoice("lnbcrt1" + "q".repeat(117))).toBe(true);
    // No amount: the shape is fine (the bot refuses it, with its reason)
    expect(looksLikeInvoice("lnbc1" + "q".repeat(117))).toBe(true);
    // Too short: no room for the signature
    expect(looksLikeInvoice(real.slice(0, 60))).toBe(false);
    // A letter bech32 never uses (b, i, o), or a bad amount multiplier
    expect(looksLikeInvoice(real.replace("pvjluez", "pvjloez"))).toBe(false);
    expect(looksLikeInvoice("lnbc2500x1" + "q".repeat(117))).toBe(false);
    expect(looksLikeInvoice("lnbc02500u1" + "q".repeat(117))).toBe(false);
    // Upper case before normalizeInvoice, other networks, other things
    expect(looksLikeInvoice(real.toUpperCase())).toBe(false);
    expect(looksLikeInvoice("lnxy1" + "q".repeat(117))).toBe(false);
    expect(looksLikeInvoice("bc1q" + "q".repeat(117))).toBe(false);
    expect(looksLikeInvoice("lnbc1")).toBe(false);
    expect(looksLikeInvoice("")).toBe(false);
  });
});

describe("withFeeReserve", () => {
  it("adds the bot's 2% routing fee reserve, rounded up", () => {
    expect(withFeeReserve(98)).toBe(100);
    expect(withFeeReserve(21_000)).toBe(21_429);
    expect(withFeeReserve(1)).toBe(2);
  });
});
