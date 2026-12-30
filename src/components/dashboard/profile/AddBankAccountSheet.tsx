"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { Bone } from "@/components/ui/bone";
import { Button } from "@/components/ui/button";
import { Emoji } from "@/components/ui/emoji";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useAddBankOnCeyPass } from "@/hooks/query/useBankAccounts";
import { ceyPassStatusOptions, useConnectCeyPass } from "@/hooks/query/useCeyPass";
import { ceyPassConnectMessage } from "@/lib/auth";
import { useUserMe } from "@/hooks/query/useUserMe";
import { FetchyError } from "@/lib/fetchy";
import { haptic } from "@/platform";
import { StatementBankAccountSheet } from "./StatementBankAccountSheet";

/** Where CeyPass sends the member back to: the settings page (PayoutAccountSection shows the result) */
export const BANK_RETURN_TO = "/dashboard/profile";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/**
 * Add a payout account. A member linked to CeyPass adds it on CeyPass's own
 * page (accounts already there are in the payout picker); anyone else
 * uploads a statement here for our review.
 */
export function AddBankAccountSheet(props: Props) {
  const status = useQuery(ceyPassStatusOptions());
  const me = useUserMe();
  // The backend overruled the pick: 409 ceypass_bank_required on the upload
  // (add it on CeyPass), or ceypass_required from CeyPass's routes (CeyPass
  // can't take it here: upload a statement)
  const [forced, setForced] = useState<"ceypass" | "statement" | null>(null);
  const toStatement = useCallback(() => setForced("statement"), []);
  // Which form isn't known until both answer (a failed status check means CeyPass is off)
  if (!forced && (status.isPending || me.isPending)) {
    return (
      <Sheet open={props.open} onOpenChange={props.onOpenChange} title="Add bank account" flow>
        <div className="flex flex-col gap-3 px-4 pt-1 pb-6">
          <Bone className="h-16 w-full rounded-xl" />
          <Bone className="h-12 w-full rounded-xl" />
        </div>
      </Sheet>
    );
  }
  const onCeyPass =
    forced === "ceypass" ||
    (forced !== "statement" &&
      status.data?.enabled === true &&
      status.data.bank_accounts === true &&
      !!me.data?.ceypass_link_id);
  return onCeyPass ? (
    <CeyPassBankAccountSheet {...props} onStatementRequired={toStatement} />
  ) : (
    <StatementBankAccountSheet {...props} onCeyPassRequired={() => setForced("ceypass")} />
  );
}

/** CeyPass's bank routes aren't on for this member (e.g. no API key there yet) */
const ceyPassOff = (e: unknown) => e instanceof FetchyError && e.code === "ceypass_required";

/** A refusal as text; a locked app shows the passkey lock instead (they tap again) */
function failure(e: Error): string | null {
  if (e instanceof FetchyError && e.code === "passkey_required") return null;
  return e.message || "Something went wrong. Try again in a minute.";
}

/** Connected before bank accounts were asked for: CeyPass's consent page asks for them */
const needsConsent = (e: unknown) =>
  e instanceof FetchyError && e.code === "ceypass_consent_required";

function CeyPassBankAccountSheet({
  open,
  onOpenChange,
  onStatementRequired,
}: Props & { onStatementRequired: () => void }) {
  const toast = useToast();
  const addNew = useAddBankOnCeyPass();
  const connect = useConnectCeyPass();
  const [consent, setAskConsent] = useState(false);
  const busy = addNew.isPending || addNew.isSuccess || connect.isPending || connect.isSuccess;

  const failed = (title: string) => (e: Error) => {
    if (ceyPassOff(e)) {
      onStatementRequired();
      return;
    }
    if (needsConsent(e)) {
      setAskConsent(true);
      return;
    }
    const description = failure(e);
    if (description === null) return;
    haptic.notify("error");
    toast({ type: "error", title, description });
  };

  const goAdd = () => {
    haptic.impact("medium");
    addNew.mutate(BANK_RETURN_TO, { onError: failed("Couldn't add a bank account") });
  };

  const allow = () => {
    haptic.impact("medium");
    connect.mutate(BANK_RETURN_TO, {
      onError: (e) => {
        if (e instanceof FetchyError && e.code === "passkey_required") return;
        haptic.notify("error");
        toast({
          type: "error",
          title: "Couldn't open CeyPass",
          description: ceyPassConnectMessage(e instanceof FetchyError ? (e.code ?? "") : ""),
        });
      },
    });
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title="Add bank account"
      hideClose={busy}
      flow
      footer={
        <div className="flex flex-col gap-2">
          {consent ? (
            <Button
              onClick={allow}
              loading={connect.isPending || connect.isSuccess}
              disabled={busy}
            >
              Allow access
            </Button>
          ) : (
            <Button onClick={goAdd} loading={addNew.isPending || addNew.isSuccess} disabled={busy}>
              Continue
            </Button>
          )}
          <p className="text-ink3 flex items-start justify-center gap-1.5 text-center text-[12px] leading-4">
            <Lock size={12} className="mt-0.5 shrink-0" />
            You&apos;ll add it on CeyPass, the secure sign-in for Ceylon Cash. Your statement stays
            there.
          </p>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-4 pt-1 pb-3">
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <Emoji src="/emoji/wallet.webp" size={64} />
          <p className="text-ink2 text-[14px] leading-5">
            {consent
              ? "Allow Bitcoin Deepa to use your bank accounts, then add the one you want your rupees paid to."
              : "Add the account you want your rupees paid to, with a recent bank statement. It's checked against your ID before any payout."}
          </p>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * CeyPass sends the member back with ?bank=submitted (or ?bank=cancelled):
 * shown once as a toast and dropped from the address.
 */
export function useBankReturnToast(onSubmitted: () => void) {
  const toast = useToast();
  // Once per page load, whatever re-renders
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const url = new URL(window.location.href);
    const result = url.searchParams.get("bank");
    if (result === null) return;
    url.searchParams.delete("bank");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (result !== "submitted") return;
    haptic.notify("success");
    toast({
      type: "success",
      title: "Bank account submitted",
      description: "It's usually checked within a few hours.",
    });
    onSubmitted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);
}
