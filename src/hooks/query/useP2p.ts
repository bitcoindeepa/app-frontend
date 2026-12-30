"use client";

import { useEffect } from "react";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import { usePasskeyApproval } from "@/hooks/query/usePasskey";
import fetchy, { FetchyError } from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import { useWalletPick, withWallet } from "@/lib/wallet-pick";
import {
  looksLikeInvoice,
  p2pPollInterval,
  RECEIVE_POLL_CLOSED_MS,
  RECEIVE_POLL_MS,
  type DecodedInvoice,
  type P2pMe,
  type P2pRecipient,
  type P2pTransfer,
  type ReceiveInvoice,
  type ReceiveStatus,
} from "@/lib/p2p";
import { useDebounced } from "@/hooks/useDebounced";
import { normalizeUsername, USERNAME_RE } from "@/lib/username";
import { sendSubmitted, transferSeen } from "@/lib/analytics/confirmed";

export interface P2pSendInput {
  to_telegram_id: number;
  amount: number;
  memo?: string;
  /** One per payment, reused on every retry of it (the bot won't send twice) */
  idempotency_key: string;
}

export interface P2pInvoicePayInput {
  /** As normalizeInvoice leaves it */
  invoice: string;
  memo?: string;
  /** One per payment, reused on every retry of it (the bot never pays an invoice twice) */
  idempotency_key: string;
}

/** Don't retry what retrying can't fix (4xx: relogin_required, not found, ...) */
const retryUnless4xx = (failures: number, error: unknown) =>
  !(error instanceof FetchyError && error.status < 500) && failures < 2;

export const p2pMeOptions = () =>
  queryOptions({
    queryKey: withWallet(queryKeys.p2pMe),
    queryFn: () => fetchy.get<P2pMe>("/p2p/me"),
    staleTime: 15_000,
    retry: retryUnless4xx,
  });

export const p2pTransferOptions = (id: string) =>
  queryOptions({
    queryKey: queryKeys.p2pTransfer(id),
    queryFn: () => fetchy.get<P2pTransfer>(`/p2p/transfers/${id}`),
    staleTime: 0,
    refetchInterval: (query) => p2pPollInterval(query.state.data?.status),
    retry: retryUnless4xx,
  });

export function useP2pMe(enabled = true) {
  useWalletPick();
  const isAuthed = useSession().status === "authenticated";
  return useQuery({ ...p2pMeOptions(), enabled: isAuthed && enabled });
}

export function useP2pTransfer(id: string) {
  const isAuthed = useSession().status === "authenticated";
  const queryClient = useQueryClient();
  const query = useQuery({ ...p2pTransferOptions(id), enabled: isAuthed && !!id });

  // Once it's final the balance and the transfer history changed (once per status)
  const status = query.data?.status;
  useEffect(() => {
    if (status && p2pPollInterval(status) === false) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.walletSummary });
      void queryClient.invalidateQueries({ queryKey: ["bot-transactions"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.p2pMe });
    }
  }, [status, queryClient]);

  // send_completed, for a send made in this tab
  const transfer = query.data;
  useEffect(() => {
    if (transfer) transferSeen(transfer);
  }, [transfer]);

  return query;
}

/**
 * Finds a member by their Bitcoin Deepa @username (the backend's own DB). Looks up once typing pauses, and only names
 * that pass the format check; a 404 means no one has it.
 */
export function useRecipient(input: string) {
  const isAuthed = useSession().status === "authenticated";
  const username = useDebounced(normalizeUsername(input));
  const valid = USERNAME_RE.test(username);
  const query = useQuery({
    queryKey: queryKeys.p2pRecipient(username),
    queryFn: () => fetchy.post<P2pRecipient>("/p2p/resolve", { to: username }),
    enabled: isAuthed && valid,
    staleTime: 60_000,
    retry: false,
  });
  const settled = username === normalizeUsername(input);
  return { username, valid, settled, ...query };
}

/**
 * What a pasted invoice asks for (amount, description, expiry), read once it
 * looks like an invoice. Nothing is paid. Errors are the bot's
 * user-facing messages (invalid, expired, no amount).
 */
export function useDecodedInvoice(invoice: string) {
  const isAuthed = useSession().status === "authenticated";
  // Typed by hand, it is read once it stops changing, not on every key
  const settled = useDebounced(invoice);
  const valid = looksLikeInvoice(invoice);
  const current = settled === invoice;
  const query = useQuery({
    queryKey: withWallet(queryKeys.p2pInvoice(settled)),
    queryFn: () => fetchy.post<DecodedInvoice>("/p2p/invoice/decode", { invoice: settled }),
    enabled: isAuthed && looksLikeInvoice(settled),
    staleTime: 60_000,
    retry: retryUnless4xx,
  });
  // Only an answer for exactly what is in the box counts
  return {
    valid,
    ...query,
    data: current ? query.data : undefined,
    error: current ? query.error : null,
    isFetching: valid && (!current || query.isFetching),
  };
}

/**
 * Pay a Lightning invoice from this tab's wallet (fetchy's X-Wallet-Id). On
 * the web each payment is approved with a passkey first, for that invoice.
 * The bot waits up to 15 s: a 202 in_flight is polled with useP2pTransfer.
 */
export function usePayInvoice() {
  const queryClient = useQueryClient();
  const approve = usePasskeyApproval();
  return useMutation({
    mutationFn: async (input: P2pInvoicePayInput) => {
      const headers = await approve({
        action: "p2p_invoice",
        invoice: input.invoice,
        idempotency_key: input.idempotency_key,
      });
      return fetchy.post<P2pTransfer>("/p2p/invoice/pay", input, { headers });
    },
    onSuccess: (transfer) => {
      queryClient.setQueryData(queryKeys.p2pTransfer(transfer.id), transfer);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.walletSummary });
      void queryClient.invalidateQueries({ queryKey: ["bot-transactions"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.p2pMe });
    },
  });
}

/** Make an invoice that pays into this tab's wallet. Nothing leaves it, so no passkey. */
export function useCreateReceiveInvoice() {
  return useMutation({
    mutationFn: (input: { amount: number; memo?: string }) =>
      fetchy.post<ReceiveInvoice>("/p2p/invoice/create", input),
  });
}

/**
 * Whether our invoice was paid, asked again until it is paid or expired:
 * less often once its sheet is closed, so the balance still catches up.
 */
export function useReceiveStatus(invoice: ReceiveInvoice | null, open: boolean) {
  const paymentHash = invoice?.payment_hash;
  const isAuthed = useSession().status === "authenticated";
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: withWallet(queryKeys.p2pReceive(paymentHash ?? "")),
    queryFn: () => fetchy.get<ReceiveStatus>(`/p2p/invoice/${paymentHash}`),
    enabled: isAuthed && !!paymentHash,
    staleTime: 0,
    // Pending until told otherwise, so a failed check stays an error until one gets through
    initialData: invoice
      ? { payment_hash: invoice.payment_hash, status: "pending", amount: invoice.amount }
      : undefined,
    // Goes on after a failed check too (the next one may get through), but once
    // the sheet is closed not for another wallet's invoice or one past its expiry
    refetchInterval: ({ state }) => {
      if (state.data && state.data.status !== "pending") return false;
      if (open) return RECEIVE_POLL_MS;
      const failed = state.status === "error";
      const notThisWallets = state.error instanceof FetchyError && state.error.status === 404;
      const pastExpiry = !!invoice && state.errorUpdatedAt >= Date.parse(invoice.expires_at);
      return failed && (notThisWallets || pastExpiry) ? false : RECEIVE_POLL_CLOSED_MS;
    },
    retry: false,
  });

  const paid = query.data?.status === "paid";
  useEffect(() => {
    if (!paid) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.walletSummary });
    void queryClient.invalidateQueries({ queryKey: ["bot-transactions"] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.p2pMe });
  }, [paid, queryClient]);

  return query;
}

/**
 * Send sats from this tab's wallet (fetchy's X-Wallet-Id). On the web each
 * send is approved with a passkey first (mandatory), for that same wallet.
 */
export function useP2pSend() {
  const queryClient = useQueryClient();
  const approve = usePasskeyApproval();
  return useMutation({
    mutationFn: async (input: P2pSendInput) => {
      const headers = await approve({
        action: "p2p_send",
        to_telegram_id: input.to_telegram_id,
        amount: input.amount,
        idempotency_key: input.idempotency_key,
      });
      return fetchy.post<P2pTransfer>("/p2p/send", input, { headers });
    },
    onSuccess: (transfer) => {
      queryClient.setQueryData(queryKeys.p2pTransfer(transfer.id), transfer);
      // Accepted, maybe not completed yet (useP2pTransfer sees that). No amount or recipient.
      sendSubmitted(transfer);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.walletSummary });
      void queryClient.invalidateQueries({ queryKey: ["bot-transactions"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.p2pMe });
    },
  });
}
