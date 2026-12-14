"use client";

import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import { usePlatform } from "@/platform";

/**
 * What CeyPass does on this backend: `GET /auth/ceypass` → `{ enabled, kyc,
 * bank_accounts, required }`. `enabled` = Sign in with CeyPass (its CEYPASS_CLIENT_ID is
 * set); `kyc` / `bank_accounts` = verification and linked members' bank
 * accounts run on CeyPass (its API key is set too; missing on an older
 * backend); `required` = Mini App members must connect CeyPass to use the
 * app (CeyPassGate); `manage_url` = CeyPass's own site, where members change
 * their details and bank accounts. Public, so it works signed out.
 */
export type CeyPassStatus = {
  enabled: boolean;
  kyc?: boolean;
  bank_accounts?: boolean;
  required?: boolean;
  manage_url?: string | null;
};

export const ceyPassStatusOptions = () =>
  queryOptions({
    queryKey: queryKeys.ceyPassStatus,
    queryFn: () => fetchy.get<CeyPassStatus>("/auth/ceypass"),
    staleTime: 1000 * 60 * 5,
    retry: false,
  });

/**
 * True only once the backend says CeyPass is on. While it's loading, and when
 * it fails (or a backend without the route answers 404), the CeyPass buttons
 * stay hidden: a button that only answers "not available" is worse than none.
 */
export function useCeyPassEnabled(enabled = true) {
  const { data } = useQuery({ ...ceyPassStatusOptions(), enabled });
  return enabled && data?.enabled === true;
}

/** True only once the backend says identity verification runs on CeyPass */
export function useCeyPassKyc() {
  const { data } = useQuery(ceyPassStatusOptions());
  return data?.enabled === true && data.kyc === true;
}

/** CeyPass's own site ("Manage in CeyPass"), once the backend says it */
export function useCeyPassManageUrl() {
  const { data } = useQuery(ceyPassStatusOptions());
  return data?.enabled === true ? (data.manage_url ?? null) : null;
}

/** True only once the backend says Mini App members must connect CeyPass */
export function useCeyPassRequired(enabled = true) {
  const { data } = useQuery({ ...ceyPassStatusOptions(), enabled });
  return enabled && data?.required === true;
}

/**
 * Connect CeyPass to the signed-in member (Settings, and the wallet's Get
 * started card). On the web the backend checks the session is unlocked (a 403
 * passkey_required locks the app, so they unlock and tap again) and answers
 * with CeyPass's consent page. In the Mini App it answers a one-time link to
 * its own page, opened in this webview, which goes on to CeyPass. Either way
 * CeyPass sends them back to `returnTo` with ?ceypass=connected or
 * ?ceypass_error=<code> (ceyPassConnectMessage); the session stays as it is.
 * The Mini App also sends this launch's initData: the backend won't connect on
 * the session token alone (403 miniapp_reopen_required when it's too old).
 */
export function useConnectCeyPass() {
  const initData = usePlatform().launch?.initDataRaw;
  return useMutation({
    /** `switchAccount`: CeyPass asks who signs in ("Use a different CeyPass account") */
    mutationFn: (to: string | { returnTo: string; switchAccount?: boolean }) => {
      const { returnTo, switchAccount } = typeof to === "string" ? { returnTo: to } : to;
      return fetchy.post<{ url: string }>("/auth/ceypass/connect", {
        return_to: returnTo,
        ...(initData ? { init_data: initData } : {}),
        ...(switchAccount ? { switch_account: true } : {}),
      });
    },
    onSuccess: ({ url }) => window.location.assign(url),
  });
}
