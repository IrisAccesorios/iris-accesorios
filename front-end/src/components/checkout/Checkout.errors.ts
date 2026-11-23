import type { CheckoutIssue } from "./Checkout.types";
import {
  CONTACT_FIELDS,
  INCOMPATIBLE_PAYMENT,
  PAYMENT_FIELDS,
  PHONE_INVALID,
} from "./Checkout.validation";

export const CHECKOUT_FAILURE = "No pudimos confirmar tu pedido. Intenta de nuevo.";

const targets: Record<string, Pick<CheckoutIssue, "step" | "field">> = {
  "contact.fullName": { step: "contact", field: CONTACT_FIELDS.fullName },
  "contact.email": { step: "contact", field: CONTACT_FIELDS.email },
  "contact.dui": { step: "contact", field: CONTACT_FIELDS.dui },
  "contact.phone": { step: "contact", field: CONTACT_FIELDS.phone },
  "delivery.branchId": { step: "shipping", field: "branchId" },
  "delivery.departmentId": { step: "shipping", field: "departmentId" },
  "delivery.districtId": { step: "shipping", field: "districtId" },
  "delivery.addressLine": { step: "shipping", field: "addressLine" },
  "delivery.city": { step: "shipping", field: "city" },
  paymentMethod: { step: "payment", field: PAYMENT_FIELDS.method },
};

function findTarget(details: unknown) {
  if (!details || typeof details !== "object" || !("field" in details)) return undefined;
  const field = details.field;
  return typeof field === "string" && Object.hasOwn(targets, field) ? targets[field] : undefined;
}

export function toCheckoutIssue(code: string | undefined, message: string, details: unknown): CheckoutIssue {
  const target = findTarget(details);
  switch (code) {
    case "INVALID_CONTACT_PHONE":
      return { code, message: PHONE_INVALID, ...(target ?? targets["contact.phone"]) };
    case "INVALID_PAYMENT_COMBINATION":
      return { code, message: INCOMPATIBLE_PAYMENT, step: "shipping", field: "checkout-store-pickup" };
    case "BRANCH_NOT_FOUND":
    case "BRANCH_NOT_AVAILABLE_FOR_PICKUP":
    case "BRANCH_MISMATCH":
      return { code, message, ...targets["delivery.branchId"] };
    case "INVALID_DELIVERY_DATA":
      return { code, message, step: "shipping", ...target };
    case "PAYMENT_FAILED":
      return { code, message, step: "payment", field: PAYMENT_FIELDS.number };
    case "STOCK_CONFLICT":
    case "STOCK_INSUFFICIENT":
      return { code, message: "No hay stock suficiente para completar la compra. Revisa tu carrito e intenta nuevamente.", field: "checkout-summary" };
    case "PRICE_CHANGED":
      return { code, message: "El precio de uno o más productos cambió. Revisa el resumen actualizado antes de intentar nuevamente.", field: "checkout-summary" };
    case "LEGAL_DOCUMENT_VERSION_CHANGED":
      return { code, message: "Se actualizaron los documentos legales. Revisa los cambios y confirma la nueva versión.", step: "payment", field: PAYMENT_FIELDS.legal };
    case "LEGAL_REACCEPTANCE_REQUIRED":
      return { code, message: "Acepta los documentos pendientes antes de volver a finalizar la compra.", field: PAYMENT_FIELDS.legal };
    case "LEGAL_ACCEPTANCE_REQUIRED":
    case "LEGAL_DOCUMENT_NOT_PUBLISHED":
      return { code, message, step: "payment", field: PAYMENT_FIELDS.legal };
    case "VALIDATION_ERROR": {
      if (target) return { code, message, ...target };
      const firstGroup = Array.isArray(details) ? details[0]?.field : undefined;
      if (firstGroup === "contact") return { code, message, step: "contact" };
      if (firstGroup === "delivery") return { code, message, step: "shipping" };
      if (firstGroup === "paymentMethod" || firstGroup === "card") return { code, message, step: "payment" };
      if (firstGroup === "legalAcceptances") return { code, message, step: "payment", field: PAYMENT_FIELDS.legal };
      break;
    }
    case "CHECKOUT_ALREADY_PROCESSING":
    case "IDEMPOTENCY_KEY_REUSED":
      return { code, message };
  }
  return target ? { code, message, ...target } : { code, message: CHECKOUT_FAILURE };
}
