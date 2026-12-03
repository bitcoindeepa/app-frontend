"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";

/**
 * Connect CeyPass to the signed-in member (Settings, web only). The backend
 * checks the session is unlocked (a 403 passkey_required locks the app, so
 * they unlock and tap again) and answers with CeyPass's consent page, which
 * sends them back to `returnTo` with ?ceypass=connected or
 * ?ceypass_error=<code> (ceyPassConnectMessage). The session stays as it is.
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
