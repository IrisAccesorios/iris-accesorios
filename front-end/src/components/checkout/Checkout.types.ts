import type { DeliveryType, PaymentMethod } from "@/types/checkout/checkout.types";

export type CheckoutStep = "contact" | "shipping" | "payment";

export interface ContactData {
  fullName: string;
  email: string;
  dui: string;
  phone: string;
}

export interface ShippingData {
  departmentId: string;
  districtId: string;
  addressLine: string;
  city: string;
  branchId: string;
  saveInfo: boolean;
}

export interface CardData {
  number: string;
  holderName: string;
  expiration: string;
  cvv: string;
  brand?: "VISA" | "MASTERCARD" | null;
}

export interface CheckoutIssue {
  message: string;
  step?: CheckoutStep;
  field?: string;
  code?: string;
}

export interface CheckoutFormValues {
  contact: ContactData;
  shipping: ShippingData;
  deliveryType: DeliveryType;
  method: PaymentMethod | null;
}
