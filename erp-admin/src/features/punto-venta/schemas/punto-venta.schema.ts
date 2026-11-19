import { z } from "zod";

export const discountSchema = z.object({
  type: z.enum(["PERCENTAGE", "FIXED"]),
  value: z.number().nonnegative(),
});

export const cartLineSchema = z.object({
  id: z.string().min(1),
  itemId: z.string().min(1),
  variantId: z.string().min(1).nullable(),
  type: z.enum(["PRODUCT", "SERVICE"]),
  name: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
  subtotal: z.number().nonnegative(),
});

export const paymentMethodSchema = z.enum([
  "CASH",
  "CARD",
  "TRANSFER",
  "OTHER",
]);

export const puntoVentaSchema = z.object({
  search: z.string(),
  cart: z.array(cartLineSchema),
  discount: discountSchema.nullable(),
  paymentMethod: paymentMethodSchema.nullable(),
});

export type PuntoVentaInput = z.input<typeof puntoVentaSchema>;
