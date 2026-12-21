"use client";

import { useEffect, useRef, useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import fetchy from "@/lib/fetchy";
import { getCeyPassGateSnapshot } from "@/lib/ceypass-gate";
import { queryKeys } from "@/lib/query-keys";
import { signInWithTelegram } from "@/hooks/useRegisterUser";
import { useToast } from "@/components/ui/toast";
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

/** How long the Mini App keeps watching for the member's return from the browser */
export const BROWSER_CONNECT_WATCH_MS = 10 * 60_000;

/**
 * Back from connecting in the browser (or "I've finished"): sign in again
 * from this launch's initData, which asks CeyPass again and says what the
 * gate shows, and refetch everything. True once CeyPass is connected.
 */
async function checkBrowserConnect(
  initDataRaw: string | undefined,
  queryClient: QueryClient
): Promise<boolean> {
  const relogin = initDataRaw ? await signInWithTelegram(initDataRaw).catch(() => null) : null;
  void queryClient.invalidateQueries();
  return !!relogin && !relogin.rejected && getCeyPassGateSnapshot().login?.status === "connected";
}

/**
 * Connect CeyPass to the signed-in member (Settings, the wallet's Get
 * started card, the Mini App's gate). On the web the backend checks the
 * session is unlocked (a 403 passkey_required locks the app, so they unlock
 * and tap again) and answers with CeyPass's consent page, and CeyPass sends
 * them back to `returnTo` with ?ceypass=connected or ?ceypass_error=<code>
 * (ceyPassConnectMessage).
 *
 * In the Mini App it answers a one-time link (`in_browser`) opened in the
 * phone's browser: Telegram's webview can't use passkeys, so a CeyPass
 * account with one couldn't sign in there. That browser ends on
 * /ceypass-connected ("go back to Telegram"); when the member is back here
 * (`openedInBrowser`: the page shows again, or `checkNow`) the app signs in
 * again from this launch's initData and refetches. The Mini App also sends
 * this launch's initData: the backend won't connect on the session token
 * alone (403 miniapp_reopen_required when it's too old).
 */
export function useConnectCeyPass() {
  const platform = usePlatform();
  const inMiniApp = platform.kind === "telegram";
  const initData = platform.launch?.initDataRaw;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [openedInBrowser, setOpenedInBrowser] = useState(false);
  const mutation = useMutation({
    /** `switchAccount`: CeyPass asks who signs in ("Use a different CeyPass account") */
    mutationFn: (to: string | { returnTo: string; switchAccount?: boolean }) => {
      const { returnTo, switchAccount } = typeof to === "string" ? { returnTo: to } : to;
      return fetchy.post<{ url: string }>("/auth/ceypass/connect", {
        return_to: returnTo,
        ...(initData ? { init_data: initData } : {}),
        ...(switchAccount ? { switch_account: true } : {}),
        ...(inMiniApp ? { in_browser: true } : {}),
      });
    },
    onSuccess: ({ url }) => {
      if (!inMiniApp) {
        window.location.assign(url);
        return;
      }
      platform.openLink(url);
      setOpenedInBrowser(true);
    },
  });
  // The page stays open in the Mini App: the button is ready again
  const reset = mutation.reset;
  const succeeded = inMiniApp && mutation.isSuccess;
  useEffect(() => {
    if (succeeded) reset();
  }, [succeeded, reset]);

  // One check at a time: a second call (focus right after visibilitychange,
  // or "I've finished") gets the running one's answer
  const checking = useRef<Promise<boolean> | null>(null);
  const checkNow = (): Promise<boolean> => {
    if (checking.current) return checking.current;
    const run = (async () => {
      try {
        const connected = await checkBrowserConnect(initData, queryClient);
        if (connected) {
          setOpenedInBrowser(false);
          toast({ type: "success", title: "CeyPass connected" });
        }
        return connected;
      } finally {
        checking.current = null;
      }
    })();
    checking.current = run;
    return run;
  };
  const checkRef = useRef(checkNow);
  useEffect(() => {
    checkRef.current = checkNow;
  });

  // Back from the browser: the Mini App shows again
  useEffect(() => {
    if (!openedInBrowser) return;
    const onReturn = () => {
      if (document.visibilityState === "visible") void checkRef.current();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    const stop = window.setTimeout(() => setOpenedInBrowser(false), BROWSER_CONNECT_WATCH_MS);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.clearTimeout(stop);
    };
  }, [openedInBrowser]);

  return { ...mutation, openedInBrowser, checkNow };
}
