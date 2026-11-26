"use client";

import { useState } from "react";
import type { ContactData } from "./Checkout.types";
import { CONTACT_FIELDS, formatCheckoutPhoneInput, validateContact } from "./Checkout.validation";

export default function CheckoutContact({
  data,
  onDataChange,
  invalidField,
}: {
  data: ContactData;
  onDataChange: (data: ContactData) => void;
  invalidField?: string;
}) {
  const [touched, setTouched] = useState<Partial<Record<keyof ContactData, boolean>>>({});
  const errors = validateContact(data);

  function markTouched(field: keyof ContactData) {
    setTouched((previous) => ({ ...previous, [field]: true }));
  }

  function update(field: keyof ContactData, value: string) {
    let nextValue = value;
    if (field === "dui") nextValue = value.replace(/\D/g, "").slice(0, 9);
    if (field === "phone") nextValue = formatCheckoutPhoneInput(value);
    onDataChange({ ...data, [field]: nextValue });
    if (field === "phone" || field === "email") markTouched(field);
  }

  const fields = [
    { field: "fullName", label: "Nombre Completo", autoComplete: "name" },
    { field: "email", label: "Correo electrónico", type: "email", autoComplete: "email" },
    { field: "dui", label: "Ingresa un número de identificación", inputMode: "numeric", maxLength: 9 },
    { field: "phone", label: "Ingresa tu número de teléfono", type: "tel", inputMode: "numeric", autoComplete: "tel-national" },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      {fields.map(({ field, label, ...inputProps }) => {
        const id = CONTACT_FIELDS[field];
        const error = touched[field] || invalidField === id ? errors[field] : undefined;

        return (
          <div key={field}>
            <input
              {...inputProps}
              id={id}
              value={data[field]}
              placeholder={label}
              aria-label={label}
              onChange={(event) => update(field, event.target.value)}
              onBlur={() => markTouched(field)}
              aria-invalid={Boolean(error)}
              aria-required="true"
              aria-describedby={error ? `${id}-error` : undefined}
              className={`w-full rounded-md border bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-900 focus:outline-none focus:ring-2 ${
                error
                  ? "border-red-400 focus:ring-red-100"
                  : "border-gray-900 focus:border-brand-primary focus:ring-brand-primary/15"
              }`}
            />
            {error && <p id={`${id}-error`} className="mt-1 text-xs text-red-500">{error}</p>}
          </div>
        );
      })}
    </div>
  );
}
