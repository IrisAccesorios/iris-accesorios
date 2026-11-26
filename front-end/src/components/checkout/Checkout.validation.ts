import { isValidDui } from "@/lib/validations/dui";
import type { DeliveryType, PaymentMethod } from "@/types/checkout/checkout.types";
import type { CardData, ContactData, ShippingData } from "./Checkout.types";

export const CONTACT_FIELDS = {
  fullName: "checkout-full-name",
  email: "checkout-email",
  dui: "checkout-dui",
  phone: "checkout-phone",
} as const;

export const PAYMENT_FIELDS = {
  method: "checkout-payment-card",
  number: "checkout-card-number",
  holderName: "checkout-card-holder",
  expiration: "checkout-card-expiration",
  cvv: "checkout-card-cvv",
  legal: "checkout-legal",
} as const;

export const EMAIL_REQUIRED = "Ingresa tu correo electrónico.";
export const EMAIL_INVALID = "Revisa tu correo. Escríbelo como nombre@dominio.com.";
export const EMAIL_GMAIL_INVALID = "Si tu correo es de Gmail, el dominio debe ser gmail.com.";
export const PHONE_REQUIRED = "Ingresa tu número de teléfono para continuar.";
export const PHONE_INVALID = "Escribe un número de teléfono de 8 dígitos, por ejemplo, 71234567.";
export const BRANCH_REQUIRED = "Elige la sucursal donde quieres retirar tu pedido.";
export const INCOMPATIBLE_PAYMENT = "Para pagar en el local, selecciona Retiro en tienda.";
export const PAYMENT_REQUIRED = "Selecciona una forma de pago para continuar.";

const EMAIL_FORMAT = /^[a-z0-9_!#$%&'*+/=?^`{|}~+-]+(?:\.[a-z0-9_!#$%&'*+/=?^`{|}~+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const PHONE_FORMAT = /^(?:\+503[1-9]\d{7}|[1-9]\d{3} \d{4}|[1-9]\d{7})$/;

export function formatCheckoutPhoneInput(value: string): string {
  return value.trimStart().replace(/^\+503/, "").replace(/\D/g, "").slice(0, 8);
}

export function normalizeContact(contact: ContactData): ContactData {
  return { ...contact, email: contact.email.trim(), phone: contact.phone.trim() };
}

export function validateContact(data: ContactData): Partial<Record<keyof ContactData, string>> {
  const { fullName, email, dui, phone } = normalizeContact(data);
  const errors: Partial<Record<keyof ContactData, string>> = {};

  if (!fullName.trim()) errors.fullName = "Ingresa tu nombre completo";
  if (!email) errors.email = EMAIL_REQUIRED;
  else if (email.length > 254 || email.indexOf("@") > 64 || !EMAIL_FORMAT.test(email)) errors.email = EMAIL_INVALID;
  else {
    const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
    if (domain.startsWith("gmail.") && domain !== "gmail.com") errors.email = EMAIL_GMAIL_INVALID;
  }
  if (!isValidDui(dui)) {
    errors.dui = dui.length === 9 ? "El DUI ingresado no es válido" : "Ingresa los 9 dígitos de tu DUI";
  }
  if (!phone) errors.phone = PHONE_REQUIRED;
  else if (!PHONE_FORMAT.test(phone)) errors.phone = PHONE_INVALID;

  return errors;
}

export function validateShipping(type: DeliveryType, data: ShippingData) {
  if (type === "STORE_PICKUP") {
    return data.branchId ? undefined : { field: "branchId", message: BRANCH_REQUIRED };
  }

  if (!data.departmentId) return { field: "departmentId", message: "Selecciona un departamento." };
  if (!data.districtId) return { field: "districtId", message: "Selecciona un distrito." };
  if (!data.addressLine.trim()) return { field: "addressLine", message: "Ingresa una dirección." };
  if (!data.city.trim()) return { field: "city", message: "Ingresa una ciudad." };
}

export function validatePayment(method: PaymentMethod | null, type: DeliveryType, card: CardData) {
  if (!method) return { field: PAYMENT_FIELDS.method, message: PAYMENT_REQUIRED };
  if (method === "PAY_AT_STORE") {
    return type === "HOME_DELIVERY"
      ? { step: "shipping" as const, field: "checkout-store-pickup", message: INCOMPATIBLE_PAYMENT }
      : undefined;
  }

  if (!card.number.trim()) return { field: PAYMENT_FIELDS.number, message: "Ingresa el número de tarjeta" };
  if (!card.holderName.trim()) return { field: PAYMENT_FIELDS.holderName, message: "Ingresa el nombre de la tarjeta" };
  if (!card.expiration.trim()) return { field: PAYMENT_FIELDS.expiration, message: "Ingresa la fecha de vencimiento" };

  const match = /^(\d{2})\/(\d{2})$/.exec(card.expiration);
  const month = Number(match?.[1]);
  const year = Number(match?.[2]);
  const now = new Date();
  const currentYear = now.getFullYear() % 100;
  if (!match || month < 1 || month > 12 || year < currentYear ||
      (year === currentYear && month < now.getMonth() + 1)) {
    return { field: PAYMENT_FIELDS.expiration, message: "Ingresa una fecha de vencimiento válida" };
  }
  if (!card.cvv.trim()) return { field: PAYMENT_FIELDS.cvv, message: "Ingresa el código de seguridad" };
}
