"use client";

import { useMutation } from "@tanstack/react-query";
import fetchy, { FetchyError } from "@/lib/fetchy";

/** What a PayHere checkout can ask for (email = confirm it on CeyPass) */
export type CheckoutDetailField = "email" | "phone" | "address";

export interface CheckoutDetails {
  phone?: string;
  address?: string;
  city?: string;
}

/**
 * The fields a checkout (`POST /buy/payhere-link`,
 * `POST /subscription/payhere-link`) asked for with 409
 * `checkout_details_required`, or null for any other error.
 */
export function checkoutDetailsMissing(error: unknown): CheckoutDetailField[] | null {
  if (!(error instanceof FetchyError) || error.code !== "checkout_details_required") return null;
  const missing = (error.data as { missing?: unknown } | undefined)?.missing;
  return Array.isArray(missing)
    ? missing.filter((f): f is CheckoutDetailField => ["email", "phone", "address"].includes(f))
    : [];
}

/**
 * The checkout step: saves the phone (ours; CeyPass doesn't verify phones)
 * and, until CeyPass has the address on their ID, an address. Answers what
 * is still missing.
 */
export function useSaveCheckoutDetails() {
  return useMutation({
    mutationFn: (details: CheckoutDetails) =>
      fetchy.put<{ missing: CheckoutDetailField[] }, CheckoutDetails>(
        "/user/checkout-details",
        details
      ),
  });
}
