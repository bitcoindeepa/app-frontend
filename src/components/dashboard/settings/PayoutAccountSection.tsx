"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Bone } from "@/components/ui/bone";
import { List, ListRow, Section } from "@/components/ui/section";
import { useToast } from "@/components/ui/toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  AddBankAccountSheet,
  useBankReturnToast,
} from "@/components/dashboard/profile/AddBankAccountSheet";
import { BANK_STATUS_BADGE } from "@/components/dashboard/profile/bank-status";
import {
  type BankAccount,
  useBankAccounts,
  useChoosePayoutAccount,
  useRemoveBankAccount,
} from "@/hooks/query/useBankAccounts";
import { useKycStatus } from "@/hooks/query/useKyc";
import { FetchyError } from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import { haptic, usePlatform } from "@/platform";
import { Icon } from "./icons";

const NOTE = {
  PENDING_REVIEW:
    "We check your statement against your ID before paying out. This usually takes a few hours.",
  VERIFIED: "Rupees from selling sats are sent to this account.",
} as const;

/** Where LKR goes when the member sells: the current bank account, its review status, add/remove. */
export function PayoutAccountSection() {
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const platform = usePlatform();
  const { data: kyc, isLoading: kycLoading } = useKycStatus();
  const { data: accounts, current, isLoading, picker } = useBankAccounts();
  const remove = useRemoveBankAccount();
  const choose = useChoosePayoutAccount();
  const queryClient = useQueryClient();
  // Back from adding it on CeyPass
  useBankReturnToast(
    () => void queryClient.invalidateQueries({ queryKey: queryKeys.bankAccounts })
  );

  const kycApproved = kyc?.status === "APPROVED";

  const openAdd = () => {
    haptic.impact("medium");
    setAdding(true);
  };

  // Ask first: Telegram's native popup in the Mini App, the confirm sheet on the web.
  const onRemove = async () => {
    if (!current) return;
    haptic.impact("light");
    const confirmed = await platform.confirm({
      title: current.onCeyPass ? "Remove from Bitcoin Deepa?" : "Remove bank account?",
      // Removing here never deletes it from CeyPass: other Ceylon Cash apps may use it
      message: current.onCeyPass
        ? `${current.bankName} ${current.accountNumber} won't get payouts from Bitcoin Deepa any more. It stays on your Ceylon Cash account for your other apps, and you can use it here again later.`
        : `${current.bankName} ${current.accountNumber} won't get payouts any more. To sell again, you'll add an account and wait for it to be verified.`,
      confirmText: "Remove",
      cancelText: "Keep it",
      destructive: true,
    });
    if (!confirmed) return;
    haptic.impact("rigid");
    try {
      await remove.mutateAsync(current.id);
      haptic.notify("success");
      toast({
        type: "success",
        title: current.onCeyPass ? "Removed from Bitcoin Deepa" : "Bank account removed",
      });
    } catch (err) {
      haptic.notify("error");
      toast({
        type: "error",
        title: "Couldn't remove the account",
        description:
          err instanceof FetchyError && err.status === 409
            ? "A sale to this account is still in progress."
            : err instanceof Error
              ? err.message
              : undefined,
      });
    }
  };

  const addRow = (title: string, subtitle: string) => (
    <ListRow
      onClick={openAdd}
      icon={<Icon name="plus" className="text-link" />}
      title={<span className="text-link">{title}</span>}
      subtitle={subtitle}
    />
  );

  const onChoose = (account: BankAccount) => {
    if (!account.ceypassId || choose.isPending) return;
    haptic.impact("medium");
    choose.mutate(account.ceypassId, {
      onSuccess: () => {
        haptic.notify("success");
        toast({
          type: "success",
          title: "Payout account changed",
          description: `Sales now pay ${account.bankName} ${account.accountNumber}.`,
        });
      },
      onError: (err) => {
        // A locked app shows the passkey lock instead (they tap again)
        if (err instanceof FetchyError && err.code === "passkey_required") return;
        haptic.notify("error");
        toast({
          type: "error",
          title: "Couldn't change the payout account",
          description: err.message,
        });
      },
    });
  };

  let rows: React.ReactNode;
  let note: React.ReactNode = null;

  if (isLoading || kycLoading) {
    rows = (
      <div className="flex min-h-14 items-center gap-3 px-3.5 py-3">
        <Bone className="size-9 rounded-[10px]" />
        <div className="flex flex-col gap-2">
          <Bone className="h-3.5 w-32" />
          <Bone className="h-3 w-44" />
        </div>
      </div>
    );
  } else if (!kycApproved) {
    rows = (
      <ListRow
        className="opacity-70"
        icon={<Icon name="bank" className="text-ink2" />}
        title="Bank account"
        subtitle="Verify your identity first"
      />
    );
    note = "Once you're verified, add the bank account you want to get paid to.";
  } else if (picker) {
    // Their accounts on CeyPass: tap a verified one to be paid there
    const chosen = current?.chosen ? current : null;
    rows = (
      <>
        {(accounts ?? []).map((account) => {
          const badge = account.chosen
            ? { variant: "active" as const, label: "Payouts" }
            : account.status === "VERIFIED"
              ? null
              : BANK_STATUS_BADGE[account.status];
          return (
            <ListRow
              key={account.id}
              className={account.selectable || account.chosen ? undefined : "opacity-70"}
              onClick={
                account.selectable && !account.chosen && !choose.isPending
                  ? () => onChoose(account)
                  : undefined
              }
              icon={<Icon name="bank" className="text-ink2" />}
              title={
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{account.bankName}</span>
                  {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
                </span>
              }
              subtitle={`${account.accountNumber} · ${account.accountName}`}
              after={
                account.selectable && !account.chosen ? (
                  <span className="text-link text-[14px] font-semibold">Use</span>
                ) : undefined
              }
            />
          );
        })}
        {addRow("Add account", "On CeyPass, with a bank statement")}
      </>
    );
    note = chosen?.fellBack ? (
      <span className="text-loss">
        The account you chose is no longer available on CeyPass, so sales now pay {chosen.bankName}{" "}
        {chosen.accountNumber}.
      </span>
    ) : chosen ? (
      NOTE.VERIFIED
    ) : current?.status === "PENDING_REVIEW" ? (
      "CeyPass is checking your statement against your ID. This usually takes a few hours."
    ) : (
      "Add the bank account you want to get paid to."
    );
  } else if (!current) {
    rows = addRow("Add bank account", "Get LKR when you sell sats");
  } else {
    const badge = BANK_STATUS_BADGE[current.status];
    const canRemove = current.status !== "REJECTED";
    rows = (
      <>
        <ListRow
          icon={<Icon name="bank" className="text-ink2" />}
          title={
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{current.bankName}</span>
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </span>
          }
          subtitle={`${current.accountNumber} · ${current.accountName}`}
          after={
            canRemove && (
              <button
                type="button"
                aria-label={`Remove ${current.bankName} ${current.accountNumber}`}
                disabled={remove.isPending}
                onClick={() => void onRemove()}
                className="press text-ink3 flex size-11 shrink-0 items-center justify-center rounded-lg border-0 bg-transparent disabled:opacity-50"
              >
                <Icon name="trash" />
              </button>
            )
          }
        />
        {current.status === "REJECTED" &&
          addRow(
            "Add another account",
            current.onCeyPass ? "Try another account" : "Upload a new statement"
          )}
      </>
    );
    note =
      current.status === "REJECTED" ? (
        <span className="text-loss">
          {current.rejectionReason || "This account couldn't be verified against your identity."}
        </span>
      ) : current.onCeyPass && current.status === "PENDING_REVIEW" ? (
        "Your statement is being checked against your ID. This usually takes a few hours."
      ) : (
        NOTE[current.status]
      );
  }

  return (
    <>
      <Section title="Payout account">
        <div className="flex flex-col gap-2">
          <List>{rows}</List>
          {note && <p className="text-ink3 text-[12px] leading-4">{note}</p>}
        </div>
      </Section>
      <AddBankAccountSheet open={adding} onOpenChange={setAdding} />
    </>
  );
}
