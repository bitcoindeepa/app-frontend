"use client";

import { queryOptions, useMutation, useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/useSession";
import fetchy from "@/lib/fetchy";
import { queryKeys } from "@/lib/query-keys";
import type { User } from "@/lib/types";
import { track } from "@/lib/analytics";

export interface KycStatusResponse {
  status: NonNullable<User["kycStatus"]>;
  url?: string;
}

export const kycStatusOptions = () =>
  queryOptions({
    queryKey: queryKeys.kycStatus,
    queryFn: () => fetchy.get<KycStatusResponse>("/user/kyc/status"),
    // Changes outside the app (the user finishes KYC on the provider's page):
    // refetch whenever they come back to the app. Fresh for 30s otherwise, so
    // every tab/sheet that reads it doesn't refetch it on mount.
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
  });

export function useKycStatus() {
  const isAuthed = useSession().status === "authenticated";
  return useQuery({ ...kycStatusOptions(), enabled: isAuthed });
}

/**
 * No details to send (CeyPass reads them off their ID): only where to come
 * back to once they finish (`?kyc=done` is added)
 */
type KycInitiatePayload = { returnTo?: string };

interface KycInitiateResponse {
  url?: string;
  message?: string;
}

export function useKycInitiate() {
  return useMutation({
    mutationFn: (payload: KycInitiatePayload) =>
      fetchy.post<KycInitiateResponse, KycInitiatePayload>("/user/kyc/initiate", payload),
    // Verification started, not finished (that happens on CeyPass). Nothing about the member.
    onSuccess: () => track("kyc_started"),
  });
}
