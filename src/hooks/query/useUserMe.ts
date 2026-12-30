"use client";

import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import { useWalletPick, withWallet } from "@/lib/wallet-pick";
import { normalizeUsername, USERNAME_RE } from "@/lib/username";
import { useDebounced } from "@/hooks/useDebounced";
import type { WalletView } from "@/hooks/query/useWallets";

/** GET /user/me — the backend's user row (only the fields we show). */
export interface UserMe {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  is_profile_complete: boolean;
  /** Seed of the DiceBear avatar; null until the user picks one */
  avatar_seed?: string | null;
  /** The member's Bitcoin Deepa @username (not Telegram's); null until claimed, then permanent */
  username?: string | null;
  /** Their CeyPass link (`lnk_...`) once they connected CeyPass; null until then */
  ceypass_link_id?: string | null;
  /**
   * What CeyPass last said about their account: `needs_reconnect` (they
   * stopped sharing with us or deleted it: connect again), `on_hold`
   * (suspended); null when fine. Missing on an older backend
   */
  ceypass_state?: "needs_reconnect" | "on_hold" | null;
  /** Their Telegram id; null for a member who joined with CeyPass (no Telegram) */
  telegram_id?: string | number | null;
  /**
   * Web only: "pending" asks a member without Telegram whether they already
   * use Bitcoin Deepa in Telegram (TelegramQuestionSheet, and the Get started step); null once answered or linked
   */
  telegram_question?: "pending" | null;
  /**
   * Web only: the "Link your Telegram wallet" step opened the Mini App in a
   * Telegram account whose wallet uses another CeyPass account (email masked,
   * e.g. r•••@gmail.com; null if CeyPass couldn't say). Null otherwise.
   */
  telegram_link?: { status: "other_ceypass"; email_hint: string | null } | null;
  /**
   * `none`: a web member without a wallet yet (WalletSetup: Link Telegram,
   * or Use a web wallet); money actions answer 409 wallet_required until
   * then. Missing on an older backend (counts as ready)
   */
  wallet_status?: "none" | "ready";
  /** The wallet this request works with (Mini App: its Telegram account's; web: this tab's) */
  wallet?: WalletView | null;
}

/** Connected to CeyPass, and the link still works (not `needs_reconnect`) */
export const ceyPassConnected = (me: UserMe | undefined): boolean =>
  !!me?.ceypass_link_id && me.ceypass_state !== "needs_reconnect";

export const userMeOptions = () =>
  queryOptions({
    queryKey: withWallet(queryKeys.userMe),
    queryFn: () => fetchy.get<UserMe>("/user/me"),
  });

export function useUserMe() {
  useWalletPick();
  const isAuthed = useSession().status === "authenticated";
  return useQuery({ ...userMeOptions(), enabled: isAuthed });
}

/** Save a new avatar seed (the app draws the picture; the backend keeps only the seed). */
export function useSetAvatar() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (seed: string) => fetchy.patch<UserMe>("/user/avatar", { seed }),
    onSuccess: (me) => queryClient.setQueryData(userMeOptions().queryKey, me),
  });
}

/**
 * The user's avatar seed: the one they picked, else their Telegram id (so
 * everyone has a stable sprout before choosing). Null while loading.
 */
export function useAvatarSeed(): string | null {
  const session = useSession();
  const { data } = useUserMe();
  if (session.status !== "authenticated") return null;
  return data?.avatar_seed || session.user?.id || null;
}

export interface UsernameAvailability {
  username: string;
  available: boolean;
  reason: string | null;
}

/**
 * Whether a username can be claimed, for the hint while typing. Checks the
 * format locally first (no request for an invalid name), then asks the
 * backend once typing pauses.
 */
export function useUsernameAvailability(input: string) {
  const isAuthed = useSession().status === "authenticated";
  const username = useDebounced(normalizeUsername(input));
  const valid = USERNAME_RE.test(username);
  const query = useQuery({
    queryKey: queryKeys.usernameAvailability(username),
    queryFn: () =>
      fetchy.get<UsernameAvailability>(
        `/user/username/availability?username=${encodeURIComponent(username)}`
      ),
    enabled: isAuthed && valid,
    staleTime: 30_000,
  });
  // Still typing (the debounced value is behind) counts as checking
  const settled = username === normalizeUsername(input);
  return { username, valid, settled, ...query };
}

/** Claim the user's username: once, it can't be changed afterwards. */
export function useClaimUsername() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (username: string) => fetchy.post<UserMe>("/user/username", { username }),
    onSuccess: (me) => queryClient.setQueryData(userMeOptions().queryKey, me),
  });
}

/**
 * Web only: a one-time Mini App start param for the "Link your Telegram
 * wallet" step (`POST /user/telegram-link-ticket`, 30 min). The launch it
 * opens tells this member when that Telegram wallet uses another CeyPass
 * account (`telegram_link`). Null when there's none; the link then opens the
 * Mini App plainly. A ticket works once: `useTelegramLinkStartParam().used`
 * fetches the next one after a tap.
 */
export function useTelegramLinkStartParam(enabled: boolean) {
  const queryClient = useQueryClient();
  const memberId = useUserMe().data?.id;
  const on = enabled && !!memberId;
  const query = useQuery({
    queryKey: queryKeys.telegramLinkTicket(memberId ?? ""),
    queryFn: async () =>
      (await fetchy.post<{ start_param: string | null }>("/user/telegram-link-ticket", {}))
        .start_param,
    enabled: on,
    // Under the backend's 30 min
    staleTime: 20 * 60 * 1000,
    refetchInterval: on ? 20 * 60 * 1000 : false,
    retry: false,
  });
  return {
    startParam: query.data ?? null,
    used: () => {
      if (memberId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.telegramLinkTicket(memberId),
        });
      }
    },
  };
}

/**
 * Answer "Already use Bitcoin Deepa in Telegram?" (`POST /user/telegram-question`).
 * The question closes at once and isn't asked again, whatever the backend answers.
 */
export function useAnswerTelegramQuestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (answer: "yes" | "no") =>
      // keepalive: "Yes" also opens Telegram, which may leave the page
      fetchy.post<void>("/user/telegram-question", { answer }, { keepalive: true }),
    onMutate: () => {
      queryClient.setQueryData<UserMe>(userMeOptions().queryKey, (me) =>
        me ? { ...me, telegram_question: null } : me
      );
    },
  });
}
