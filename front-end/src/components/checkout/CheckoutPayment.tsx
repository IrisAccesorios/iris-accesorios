"use client";

import { useState, type ReactNode } from "react";
import type { PaymentMethod } from "@/types/checkout/checkout.types";
import type { CardData } from "./Checkout.types";
import { PAYMENT_FIELDS } from "./Checkout.validation";
import {
  ChevronRight,
  ChevronDown,
  CreditCard,
} from "lucide-react";

interface CheckoutPaymentProps {
  method: PaymentMethod | null;
  onMethodChange: (method: PaymentMethod) => void;
  onContinue: (card: CardData) => void;
  onFieldChange: (field: string) => void;
  isSubmitting: boolean;
  invalidField?: string;
  validationMessage?: string;
  confirmationFields?: ReactNode;
}

export default function CheckoutPayment({
  method,
  onMethodChange,
  onContinue,
  onFieldChange,
  isSubmitting,
  invalidField,
  validationMessage,
  confirmationFields,
}: CheckoutPaymentProps) {
  const errorFor = (field: string) => invalidField === field ? validationMessage : undefined;

  const [cardNumber, setCardNumber] =
    useState("");

  const [holderName, setHolderName] =
    useState("");

  const [expiration, setExpiration] =
    useState("");

  const [cvv, setCvv] =
    useState("");

  const handleCardNumberChange = (
    value: string,
  ) => {
    const numbersOnly = value
      .replace(/\D/g, "")
      .slice(0, 16);

    const formatted = numbersOnly
      .replace(/(.{4})/g, "$1 ")
      .trim();

    setCardNumber(formatted);

    onFieldChange(PAYMENT_FIELDS.number);
  };

  const getCardBrand = (
    value: string,
  ): "VISA" | "MASTERCARD" | null => {
    const firstDigit =
      value.replace(/\D/g, "")[0];

    if (firstDigit === "4") {
      return "VISA";
    }

    if (firstDigit === "5") {
      return "MASTERCARD";
    }

    return null;
  };

  const cardBrand =
    getCardBrand(cardNumber);

  const handleExpirationChange = (
    value: string,
  ) => {
    const numbersOnly = value
      .replace(/\D/g, "")
      .slice(0, 4);

    let formatted = numbersOnly;

    if (numbersOnly.length > 2) {
      formatted =
        numbersOnly.slice(0, 2) +
        "/" +
        numbersOnly.slice(2);
    }

    setExpiration(formatted);

    onFieldChange(PAYMENT_FIELDS.expiration);
  };

  const handleContinue = () => {
    onContinue({
      number: cardNumber.replace(/\s/g, ""),
      holderName,
      expiration,
      cvv,
      brand: cardBrand,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm font-medium text-gray-700">
        Selecciona tu forma de pago
      </p>

      <MethodRow
        id="checkout-payment-store"
        label="pago en local"
        expanded={
          method === "PAY_AT_STORE"
        }
        onClick={() =>
          onMethodChange("PAY_AT_STORE")
        }
      />

      <MethodRow
        id={PAYMENT_FIELDS.method}
        label="pago con tarjeta"
        expanded={method === "CARD"}
        onClick={() =>
          onMethodChange("CARD")
        }
      >
        <div className="mt-4 rounded-md border border-gray-200 p-4">
          <p className="mb-3 text-sm font-semibold text-gray-800">
            Tarjeta de Crédito/Débito
          </p>

          <div className="flex flex-col gap-3">
            <TextInput
              label="Número de tarjeta"
              placeholder="1234 5678 9012 4521"
              value={cardNumber}
              id={PAYMENT_FIELDS.number}
              error={errorFor(PAYMENT_FIELDS.number)}
              onChange={
                handleCardNumberChange
              }
              icon={
                <div className="flex items-center gap-2">
                  {cardBrand && (
                    <span className="text-xs font-semibold text-gray-600">
                      {cardBrand}
                    </span>
                  )}

                  <CreditCard
                    className="h-4 w-4 text-gray-400"
                    aria-hidden="true"
                  />
                </div>
              }
            />

            <TextInput
              label="Nombre en la tarjeta"
              placeholder="Nombre completo como aparece en la tarjeta"
              value={holderName}
              id={PAYMENT_FIELDS.holderName}
              error={errorFor(PAYMENT_FIELDS.holderName)}
              onChange={(value) => {
                setHolderName(value);

                onFieldChange(PAYMENT_FIELDS.holderName);
              }}
            />

            <div className="grid grid-cols-2 gap-3">
              <TextInput
                label="Fecha de vencimiento"
                placeholder="MM / AA"
                value={expiration}
                id={PAYMENT_FIELDS.expiration}
                error={errorFor(PAYMENT_FIELDS.expiration)}
                maxLength={5}
                onChange={
                  handleExpirationChange
                }
              />

              <TextInput
                label="Código de seguridad"
                placeholder="123"
                value={cvv}
                id={PAYMENT_FIELDS.cvv}
                error={errorFor(PAYMENT_FIELDS.cvv)}
                maxLength={4}
                onChange={(value) => {
                  setCvv(
                    value
                      .replace(/\D/g, "")
                      .slice(0, 4),
                  );

                  onFieldChange(PAYMENT_FIELDS.cvv);
                }}
              />
            </div>
          </div>
        </div>
      </MethodRow>

      {method && confirmationFields}
      <button
        type="button"
        onClick={handleContinue}
        disabled={isSubmitting}
        className="mt-2 w-full rounded-md bg-brand-primary py-3 text-sm font-medium text-white transition hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-gray-400"
      >
        {isSubmitting ? "Procesando compra..." : "Finalizar compra"}
      </button>
    </div>
  );
}

function MethodRow({
  id,
  label,
  expanded,
  onClick,
  children,
}: {
  id: string;
  label: string;
  expanded: boolean;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-md border ${
        expanded
          ? "border-brand-primary"
          : "border-gray-900"
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        id={id}
        aria-expanded={expanded}
        className={`flex w-full items-center justify-between px-4 py-3 text-left text-sm text-gray-700`}
      >
        {label}

        {expanded ? (
          <ChevronDown
            className="h-4 w-4 text-brand-primary"
            aria-hidden="true"
          />
        ) : (
          <ChevronRight
            className="h-4 w-4 text-gray-400"
            aria-hidden="true"
          />
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-4">
          {children}
        </div>
      )}
    </div>
  );
}

function TextInput({
  id,
  label,
  placeholder,
  value,
  error,
  icon,
  maxLength,
  onChange,
}: {
  id: string;
  label: string;
  placeholder?: string;
  value: string;
  error?: string;
  icon?: React.ReactNode;
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-gray-900">
        {label}
      </label>

      <div className="relative">
        <input
          id={id}
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          maxLength={maxLength}
          onChange={(e) =>
            onChange(e.target.value)
          }
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`w-full rounded-md border bg-white px-4 py-2.5 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 ${
            icon ? "pr-20" : ""
          } ${
            error
              ? "border-red-400 focus:border-red-400 focus:ring-red-100"
              : "border-gray-900 focus:border-brand-primary focus:ring-brand-primary/15"
          }`}
        />

        {icon && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {icon}
          </span>
        )}
      </div>

      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}
