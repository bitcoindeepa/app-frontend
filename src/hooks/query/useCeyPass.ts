"use client";

import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";

/**
 * Whether the backend has "Sign in with CeyPass" on (its CEYPASS_CLIENT_ID is
 * set): `GET /auth/ceypass` → `{ enabled }`. Public, so it works signed out.
 */
export const ceyPassStatusOptions = () =>
  queryOptions({
    queryKey: queryKeys.ceyPassStatus,
    queryFn: () => fetchy.get<{ enabled: boolean }>("/auth/ceypass"),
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

/**
 * Connect CeyPass to the signed-in member (Settings, and the wallet's Get
 * started card). On the web the backend checks the session is unlocked (a 403
 * passkey_required locks the app, so they unlock and tap again) and answers
 * with CeyPass's consent page. In the Mini App it answers a one-time link to
 * its own page, opened in this webview, which goes on to CeyPass. Either way
 * CeyPass sends them back to `returnTo` with ?ceypass=connected or
 * ?ceypass_error=<code> (ceyPassConnectMessage); the session stays as it is.
 */
export const useConnectCeyPass = () =>
  useMutation({
    mutationFn: (returnTo: string) =>
      fetchy.post<{ url: string }>("/auth/ceypass/connect", { return_to: returnTo }),
    onSuccess: ({ url }) => window.location.assign(url),
  });

/** Disconnect CeyPass (409 ceypass_only_sign_in when it's their only sign-in) */
export function useDisconnectCeyPass() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => fetchy.delete<void>("/auth/ceypass"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.userMe }),
  });
}
