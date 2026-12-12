"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { useCeyPassManageUrl } from "@/hooks/query/useCeyPass";
import { type CheckoutDetailField, useSaveCheckoutDetails } from "@/hooks/query/useCheckoutDetails";
import { checkoutAddressSchema, checkoutCitySchema, checkoutPhoneSchema } from "@/lib/validations";
import { haptic, usePlatform } from "@/platform";

type Field = "phone" | "address" | "city";

const SCHEMAS = {
  phone: checkoutPhoneSchema,
  address: checkoutAddressSchema,
  city: checkoutCitySchema,
} as const;

function fieldError(name: Field, value: string) {
  const result = SCHEMAS[name].safeParse(value);
  return result.success ? undefined : result.error.issues[0]?.message;
}

/**
 * The checkout step: a PayHere checkout answered 409
 * `checkout_details_required` with `missing`. Asks for the phone and/or an
 * address (used only until CeyPass has the one on their ID), saves them with
 * `PUT /user/checkout-details`, then `onSaved` tries the checkout again. A
 * missing email can't be typed here: it's confirmed on CeyPass.
 */
export function CheckoutDetailsForm({
  missing,
  onSaved,
}: {
  missing: CheckoutDetailField[];
  onSaved: () => void;
}) {
  const platform = usePlatform();
  const manageUrl = useCeyPassManageUrl();
  const save = useSaveCheckoutDetails();
  const askPhone = missing.includes("phone");
  const askAddress = missing.includes("address");
  const fields: Field[] = [
    ...(askPhone ? (["phone"] as const) : []),
    ...(askAddress ? (["address", "city"] as const) : []),
  ];
  const [values, setValues] = useState<Record<Field, string>>({
    phone: "",
    address: "",
    city: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [stillMissing, setStillMissing] = useState<CheckoutDetailField[]>([]);

  if (missing.includes("email")) {
    return (
      <div role="alert" className="bg-card shadow-card flex flex-col gap-3 rounded-xl px-4 py-3">
        <div>
          <p className="text-ink text-[15px] leading-5 font-bold">Confirm your email on CeyPass</p>
          <p className="text-ink2 mt-1 text-[13px] leading-4.5">
            PayHere sends your receipt there. Confirm it on CeyPass, then come back and pay.
          </p>
        </div>
        {manageUrl && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              haptic.impact("light");
              platform.openLink(manageUrl);
            }}
          >
            Manage in CeyPass
          </Button>
        )}
      </div>
    );
  }

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const all: Partial<Record<Field, string>> = {};
    for (const name of fields) all[name] = fieldError(name, values[name]);
    setErrors(all);
    if (fields.some((name) => all[name])) {
      haptic.notify("error");
      return;
    }
    haptic.impact("medium");
    save.mutate(
      {
        ...(askPhone ? { phone: checkoutPhoneSchema.parse(values.phone) } : {}),
        ...(askAddress
          ? {
              address: checkoutAddressSchema.parse(values.address),
              city: checkoutCitySchema.parse(values.city),
            }
          : {}),
      },
      {
        onSuccess: ({ missing: left }) => {
          if (left.length) {
            setStillMissing(left);
            haptic.notify("error");
            return;
          }
          onSaved();
        },
        onError: () => haptic.notify("error"),
      }
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 pt-3">
      <p className="text-ink2 text-[13px] leading-4.5">
        {askPhone && askAddress
          ? "PayHere needs your phone number and address. We'll use the address on your ID once it's verified."
          : askPhone
            ? "PayHere needs your phone number."
            : "PayHere needs your address. We'll use the one on your ID once it's verified."}
      </p>
      <div className="flex flex-col gap-5">
        {fields.map((name) => (
          <TextField
            key={name}
            name={name}
            type={name === "phone" ? "tel" : "text"}
            label={name === "phone" ? "Phone" : name === "address" ? "Address" : "City"}
            placeholder={
              name === "phone"
                ? "e.g. 0771234567"
                : name === "address"
                  ? "e.g. 12 Galle Road"
                  : "e.g. Colombo"
            }
            value={values[name]}
            onChange={(e) => {
              const value = e.target.value;
              setValues((prev) => ({ ...prev, [name]: value }));
              setErrors((prev) => ({ ...prev, [name]: fieldError(name, value) }));
            }}
            error={errors[name]}
            required
          />
        ))}
      </div>
      {(save.error || stillMissing.length > 0) && (
        <p role="alert" className="text-loss text-[13px] leading-4.5">
          {save.error instanceof Error
            ? save.error.message
            : "We still need a few details. Check them and try again."}
        </p>
      )}
      <Button type="submit" loading={save.isPending}>
        Save and continue
      </Button>
    </form>
  );
}
