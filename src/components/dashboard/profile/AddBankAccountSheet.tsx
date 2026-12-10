"use client";

import { useEffect, useRef } from "react";
import { Lock } from "lucide-react";
import { Bone } from "@/components/ui/bone";
import { Button } from "@/components/ui/button";
import { Emoji } from "@/components/ui/emoji";
import { List, ListRow, SectionLabel } from "@/components/ui/section";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { Icon } from "@/components/dashboard/settings/icons";
import {
  useAddBankOnCeyPass,
  useCeyPassBankAccount,
  useCeyPassBankOptions,
} from "@/hooks/query/useBankAccounts";
import { useCeyPassEnabled } from "@/hooks/query/useCeyPass";
import { useUserMe } from "@/hooks/query/useUserMe";
import { FetchyError } from "@/lib/fetchy";
import { haptic } from "@/platform";
import { StatementBankAccountSheet } from "./StatementBankAccountSheet";

/** Where CeyPass sends the member back to: the settings page (PayoutAccountSection shows the result) */
export const BANK_RETURN_TO = "/dashboard/profile";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

/**
 * Add a payout account. A member linked to CeyPass adds it on CeyPass's own
 * page (or uses one already verified there for another app); anyone else
 * uploads a statement here for our review.
 */
export function AddBankAccountSheet(props: Props) {
  const ceyPassOn = useCeyPassEnabled();
  const { data: me } = useUserMe();
  return ceyPassOn && me?.ceypass_link_id ? (
    <CeyPassBankAccountSheet {...props} />
  ) : (
    <StatementBankAccountSheet {...props} />
  );
}

/** A refusal as text; a locked app shows the passkey lock instead (they tap again) */
function failure(e: Error): string | null {
  if (e instanceof FetchyError && e.code === "passkey_required") return null;
  if (e instanceof FetchyError && e.code === "ceypass_required") {
    return "Allow Bitcoin Deepa to use your bank accounts, then try again.";
  }
  return e.message || "Something went wrong. Try again in a minute.";
}

function CeyPassBankAccountSheet({ open, onOpenChange }: Props) {
  const toast = useToast();
  const options = useCeyPassBankOptions(open);
  const addNew = useAddBankOnCeyPass();
  const useExisting = useCeyPassBankAccount();
  const busy = addNew.isPending || addNew.isSuccess || useExisting.isPending;

  const failed = (title: string) => (e: Error) => {
    const description = failure(e);
    if (description === null) return;
    haptic.notify("error");
    toast({ type: "error", title, description });
  };

  const goAdd = () => {
    haptic.impact("medium");
    addNew.mutate(BANK_RETURN_TO, { onError: failed("Couldn't add a bank account") });
  };

  const use = (ceypassId: string) => {
    haptic.impact("medium");
    useExisting.mutate(ceypassId, {
      onSuccess: () => {
        haptic.notify("success");
        toast({ type: "success", title: "Bank account added" });
        onOpenChange(false);
      },
      onError: failed("Couldn't use this account"),
    });
  };

  const existing = options.data ?? [];

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title="Add bank account"
      hideClose={busy}
      flow
      footer={
        <div className="flex flex-col gap-2">
          <Button onClick={goAdd} loading={addNew.isPending || addNew.isSuccess} disabled={busy}>
            {existing.length > 0 ? "Add a new account" : "Continue"}
          </Button>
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
            Add the account you want your rupees paid to, with a recent bank statement. We check it
            against your ID before paying out.
          </p>
        </div>
        {options.isLoading ? (
          <Bone className="h-14 w-full rounded-xl" />
        ) : existing.length > 0 ? (
          <div className="flex flex-col gap-2">
            <SectionLabel>Already verified</SectionLabel>
            <List>
              {existing.map((o) => (
                <ListRow
                  key={o.ceypassId}
                  onClick={busy ? undefined : () => use(o.ceypassId)}
                  icon={<Icon name="bank" className="text-ink2" />}
                  title={o.bankName}
                  subtitle={`•••• ${o.accountNumber} · ${o.accountName}`}
                  after={<span className="text-link text-[14px] font-semibold">Use</span>}
                />
              ))}
            </List>
            <p className="text-ink3 text-[12px] leading-4">
              Verified for another Ceylon Cash app. Use it here with no new statement.
            </p>
          </div>
        ) : null}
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
      description: "We'll verify it within a few hours.",
    });
    onSubmitted();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast]);
}
