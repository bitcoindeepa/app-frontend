"use client";

import { useState } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import type { BankAccountFormData } from "@/lib/validations";

export interface Bank {
  code: number;
  name: string;
}

export type BankAccountStatus = "PENDING_REVIEW" | "VERIFIED" | "REJECTED";

/** GET /bank-accounts item. The account number is masked (last 4 digits). */
export interface BankAccount {
  id: string;
  bankCode: number;
  bankName: string;
  accountNumber: string;
  accountName: string;
  status: BankAccountStatus;
  rejectionReason: string | null;
  createdAt: string;
  reviewedAt: string | null;
  /** Added on CeyPass, which checks the statement (backends before it leave it out) */
  onCeyPass?: boolean;
  /**
   * The payout picker (a member linked to CeyPass): every item is one of their
   * CeyPass accounts, read live, and `id` is the CeyPass account id
   */
  ceypassId?: string;
  /** Their default account on CeyPass */
  isDefault?: boolean;
  /** Payouts go to this one */
  chosen?: boolean;
  /** Verified on CeyPass: can be chosen (in review / rejected are only shown) */
  selectable?: boolean;
  /** This read moved payouts to it: the one they chose was removed or is no longer verified on CeyPass */
  fellBack?: boolean;
}

interface StatementUpload {
  key: string;
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  maxBytes: number;
}

export const banksOptions = () =>
  queryOptions({
    queryKey: queryKeys.banks,
    queryFn: () => fetchy.get<Bank[]>("/bank-accounts/banks"),
    staleTime: 60 * 60_000,
  });

export const bankAccountsOptions = () =>
  queryOptions({
    queryKey: queryKeys.bankAccounts,
    queryFn: () => fetchy.get<BankAccount[]>("/bank-accounts"),
    // Verified by an admin outside the app: refetch whenever the user is back.
    // Fresh for 30s otherwise (not refetched by every screen that mounts it).
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
  });

export function useBanks(enabled = true) {
  const isAuthed = useSession().status === "authenticated";
  return useQuery({ ...banksOptions(), enabled: isAuthed && enabled });
}

export function useBankAccounts() {
  const isAuthed = useSession().status === "authenticated";
  const query = useQuery({ ...bankAccountsOptions(), enabled: isAuthed });
  const accounts = query.data ?? [];
  // The payout picker: the chosen account is where sales pay; with none
  // chosen, one in review (or the last rejected) explains why
  const picker = accounts.some((a) => a.ceypassId !== undefined);
  const current = picker
    ? (accounts.find((a) => a.chosen) ??
      accounts.find((a) => a.status === "PENDING_REVIEW") ??
      accounts.find((a) => a.status === "REJECTED") ??
      null)
    : // One account in review or verified at a time; a rejected one is history.
      (accounts.find((a) => a.status !== "REJECTED") ?? accounts[0] ?? null);
  return {
    ...query,
    current,
    verified: current?.status === "VERIFIED" ? current : null,
    picker,
  };
}

export type AddBankAccountStep = "idle" | "uploading" | "submitting";

/**
 * Upload the statement to a temporary presigned URL, then submit the account
 * for review. `step` drives the button label.
 */
export function useAddBankAccount() {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<AddBankAccountStep>("idle");

  const mutation = useMutation({
    mutationFn: async (data: BankAccountFormData) => {
      try {
        setStep("uploading");
        const upload = await fetchy.post<StatementUpload>("/bank-accounts/statement-upload", {
          contentType: data.statement.type,
          size: data.statement.size,
        });
        try {
          await fetchy.putRaw(upload.uploadUrl, data.statement, upload.headers);
        } catch {
          throw new Error("Couldn't upload the statement, please try again");
        }

        setStep("submitting");
        return await fetchy.post<BankAccount>("/bank-accounts", {
          bankCode: data.bankCode,
          accountNumber: data.accountNumber,
          accountName: data.accountName,
          statementKey: upload.key,
        });
      } finally {
        setStep("idle");
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.bankAccounts }),
  });

  return { ...mutation, step };
}

/**
 * Members linked to CeyPass add a new account on CeyPass's own page (the
 * statement goes there, never through us): the backend answers a one-time
 * link and the app goes there. CeyPass sends them back to `returnTo` with
 * ?bank=submitted or ?bank=cancelled (useBankReturnToast).
 */
export const useAddBankOnCeyPass = () =>
  useMutation({
    mutationFn: (returnTo: string) =>
      fetchy.post<{ url: string }>("/bank-accounts/ceypass-session", { returnTo }),
    onSuccess: ({ url }) => window.location.assign(url),
  });

/** Choose where payouts go from the picker: one of their verified CeyPass accounts */
export function useChoosePayoutAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ceypassId: string) =>
      fetchy.post<BankAccount>(`/bank-accounts/ceypass/${encodeURIComponent(ceypassId)}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.bankAccounts }),
  });
}

export function useRemoveBankAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => fetchy.delete<void>(`/bank-accounts/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.bankAccounts }),
  });
}
