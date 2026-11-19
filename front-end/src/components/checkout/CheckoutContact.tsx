"use client";

import { useEffect, useState } from "react";
import {
  readAccessToken,
  readSessionUser,
} from "@/lib/auth-session";
import { isValidDui } from "@/lib/validations/dui";

export interface ContactData {
  fullName: string;
  email: string;
  dui: string;
  phone: string;
}

type ContactErrors = Partial<Record<keyof ContactData, string>>;

interface CheckoutContactProps {
  onDataChange?: (data: ContactData) => void;
}

function validate(data: ContactData): ContactErrors {
  const errors: ContactErrors = {};

  if (!data.fullName.trim()) {
    errors.fullName = "Ingresa tu nombre completo";
  }

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      data.email.trim(),
    )
  ) {
    errors.email = "Ingresa un correo electrónico válido";
  }

  if (!isValidDui(data.dui)) {
    errors.dui =
      data.dui.length === 9
        ? "El DUI ingresado no es válido"
        : "Ingresa los 9 dígitos de tu DUI";
  }

  /*
   * El teléfono solamente muestra error cuando
   * el usuario ya comenzó a escribir.
   */
  if (
    data.phone.length > 0 &&
    !/^\d{8}$/.test(data.phone)
  ) {
    errors.phone =
      "Ingresa un número de teléfono válido de 8 dígitos";
  }

  return errors;
}

export default function CheckoutContact({ onDataChange }: CheckoutContactProps) {
  const [data, setData] = useState<ContactData>({
    fullName: "",
    email: "",
    dui: "",
    phone: "",
  });

  const [touched, setTouched] = useState<
    Partial<Record<keyof ContactData, boolean>>
  >({});

  const [loadingUser, setLoadingUser] = useState(true);

  const errors = validate(data);

  useEffect(() => {
    onDataChange?.(data);
  }, [data, onDataChange]);

  useEffect(() => {
    if (!readAccessToken()) {
      setLoadingUser(false);
      return;
    }

    const user = readSessionUser();

    if (user) {
      const sessionUser = user as typeof user & {
        fullName?: string;
        dui?: string;
        phone?: string;
      };

      setData({
        fullName: sessionUser.fullName ?? sessionUser.nombre ?? "",
        email: sessionUser.email ?? "",
        dui: (sessionUser.dui ?? "").replace(/\D/g, "").slice(0, 9),
        phone: (sessionUser.phone ?? "").replace(/\D/g, "").slice(-8),
      });
    }

    setLoadingUser(false);
  }, []);

  const isFieldInvalid = (
    field: keyof ContactData,
  ) => {
    return (
      Boolean(touched[field]) &&
      Boolean(errors[field])
    );
  };

  const update = (
    field: keyof ContactData,
    value: string,
  ) => {
    /*
     * El teléfono solamente permite números
     * y máximo 8 dígitos.
     */
    if (field === "phone") {
      value = value
        .replace(/\D/g, "")
        .slice(0, 8);
    }

    if (field === "dui") {
      value = value
        .replace(/\D/g, "")
        .slice(0, 9);
    }

    setData((prev) => ({
      ...prev,
      [field]: value,
    }));

    /*
     * Al escribir teléfono hacemos que el error
     * aparezca inmediatamente.
     */
    if (field === "phone") {
      setTouched((prev) => ({
        ...prev,
        phone: true,
      }));
    }
  };

  const markTouched = (
    field: keyof ContactData,
  ) => {
    setTouched((prev) => ({
      ...prev,
      [field]: true,
    }));
  };

  if (loadingUser) {
    return (
      <div className="flex flex-col gap-4">
        <div className="h-[50px] animate-pulse rounded-md bg-gray-100" />
        <div className="h-[50px] animate-pulse rounded-md bg-gray-100" />
        <div className="h-[50px] animate-pulse rounded-md bg-gray-100" />
        <div className="h-[50px] animate-pulse rounded-md bg-gray-100" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <TextField
        label="Nombre Completo"
        value={data.fullName}
        error={
          isFieldInvalid("fullName")
            ? errors.fullName
            : undefined
        }
        onChange={(value) =>
          update("fullName", value)
        }
        onBlur={() =>
          markTouched("fullName")
        }
      />

      <TextField
        label="Correo electrónico"
        type="email"
        value={data.email}
        error={
          isFieldInvalid("email")
            ? errors.email
            : undefined
        }
        onChange={(value) =>
          update("email", value)
        }
        onBlur={() =>
          markTouched("email")
        }
      />

      <TextField
        label="Ingresa un número de identificación"
        inputMode="numeric"
        maxLength={9}
        value={data.dui}
        error={
          isFieldInvalid("dui")
            ? errors.dui
            : undefined
        }
        onChange={(value) =>
          update("dui", value)
        }
        onBlur={() =>
          markTouched("dui")
        }
      />

      <TextField
        label="Ingresa tu número de teléfono"
        required
        value={data.phone}
        error={
          isFieldInvalid("phone")
            ? errors.phone
            : undefined
        }
        onChange={(value) =>
          update("phone", value)
        }
        onBlur={() =>
          markTouched("phone")
        }
      />
    </div>
  );
}

function TextField({
  label,
  value,
  error,
  type = "text",
  inputMode,
  maxLength,
  required,
  onChange,
  onBlur,
}: {
  label: string;
  value: string;
  error?: string;
  type?: string;
  inputMode?: "numeric";
  maxLength?: number;
  required?: boolean;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  return (
    <div>
      <input
        type={type}
        inputMode={inputMode}
        maxLength={maxLength}
        value={value}
        placeholder={label}
        onChange={(e) =>
          onChange(e.target.value)
        }
        onBlur={onBlur}
        aria-invalid={Boolean(error)}
        aria-required={required}
        className={`w-full rounded-md border bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-900 focus:outline-none focus:ring-2 ${
          error
            ? "border-red-400 focus:ring-red-100"
            : "border-gray-900 focus:border-brand-primary focus:ring-brand-primary/15"
        }`}
      />

      {error && (
        <p className="mt-1 text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}
