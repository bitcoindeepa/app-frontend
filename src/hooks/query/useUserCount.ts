"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import fetchy from "@/lib/fetchy";

export const userCountOptions = () =>
  queryOptions({
    queryKey: queryKeys.userCount,
    queryFn: () => fetchy.get<{ count: number | null }>("/stats/members"),
  });

/**
 * Community member count: everyone with a Bitcoin Deepa wallet, from the
 * backend's GET /stats/members (the bot's user total, cached there).
 * `count` is null while loading and when the backend has no count yet.
 */
export function useUserCount() {
  const { data, isPending } = useQuery(userCountOptions());
  // isPending only until the first count arrives; refetches keep showing the cached one.
  return { count: data?.count ?? null, isLoading: isPending };
}
