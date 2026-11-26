import { MAX_PROXY_UPLOAD_BYTES } from "@/lib/upload-limits";
import type { VariantAttributes } from "@/types/variant-attributes.types";
import { z } from "zod";
import { HEX_COLOR } from "../constants/color.constants";
import type { PurchaseCatalog } from "../types/purchase-variant.types";
import { IRIS_ATTRIBUTES, LEGACY_ATTRIBUTES, variantIdentity } from "../utils/purchase-variants";

export const ALLOWED_INVOICE_TYPES = ["image/png", "image/jpeg", "application/pdf"] as const;
export const MAX_INVOICE_SIZE_BYTES = MAX_PROXY_UPLOAD_BYTES;

export const invoiceSchema = z
  .custom<File>((value) => typeof File !== "undefined" && value instanceof File, "*Por favor, adjunta tu factura.")
  .refine((file) => ALLOWED_INVOICE_TYPES.includes(file.type as (typeof ALLOWED_INVOICE_TYPES)[number]), "*El formato de la factura no está permitido.")
  .refine((file) => file.size <= MAX_INVOICE_SIZE_BYTES, "*La factura no debe superar 4 MiB.");

const requiredText = (message: string) => z.string().trim().min(1, message);
const quantitySchema = z.string().trim().regex(/^\d+$/, "*Ingresa una cantidad válida.").refine((value) => Number(value) > 0, "*La cantidad debe ser mayor que 0.");
const unitCostSchema = z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/, "*Ingresa un costo válido.").refine((value) => Number(value) >= 0, "*El costo no puede ser negativo.");
const catalogSchema = z.enum(["a", "b"]);
const variantDraftSchema = z.object({
  id: z.string().min(1),
  catalogContext: catalogSchema.optional(),
  size: z.string().nullish(),
  color: z.string().nullish(),
  material: z.string().nullish(),
  colorBase: z.string().nullish(),
  colorDetail: z.string().nullish(),
  quantity: z.string(),
  unitCost: z.string(),
});

export const newProductVariantSchema = variantDraftSchema.extend({
  quantity: quantitySchema,
  unitCost: unitCostSchema,
});

const irisLabels = { material: "material", colorBase: "color base", colorDetail: "color detalle" };

function validateAttributes(row: VariantAttributes, catalog: PurchaseCatalog, addIssue: (field: keyof VariantAttributes, message: string) => void) {
  if (catalog === "b") {
    for (const field of IRIS_ATTRIBUTES) {
      const value = row[field];
      if (!value?.trim()) {
        if (field !== "colorDetail") addIssue(field, `*Ingresa ${irisLabels[field]}.`);
      } else if (value.length > (field === "material" ? 100 : 50)) {
        addIssue(field, `*${irisLabels[field]} excede el límite de caracteres.`);
      }
    }
    return;
  }
  if (!row.size?.trim()) addIssue("size", "*Ingresa una talla.");
  else if (row.size.trim().length > 50) addIssue("size", "*La talla no debe superar 50 caracteres.");
  if (!HEX_COLOR.test(row.color?.trim() ?? "")) addIssue("color", "*Usa un color hexadecimal, por ejemplo #000000.");
}

const productFields = {
  name: requiredText("*El nombre del producto es requerido."),
  brand: requiredText("*La marca es requerida."),
  category: requiredText("*Selecciona una categoría."),
  gender: z.enum(["FEMALE", "MALE", "UNISEX", "EMPTY", ""]),
  catalogContext: catalogSchema,
};

export function purchaseVariantsSchema(catalog: PurchaseCatalog) {
  return z.array(newProductVariantSchema).min(1).superRefine((rows, context) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      validateAttributes(row, catalog, (field, message) => context.addIssue({ code: "custom", path: [index, field], message }));
      const key = variantIdentity(row, catalog);
      if (seen.has(key)) context.addIssue({ code: "custom", path: [index, "row"], message: "*Esta combinación de variante está repetida." });
      seen.add(key);
    });
  });
}

export const newProductSchema = z.object({
  ...productFields,
  variants: z.array(variantDraftSchema),
}).superRefine((form, context) => {
  const result = purchaseVariantsSchema(form.catalogContext).safeParse(form.variants);
  if (!result.success) {
    for (const issue of result.error.issues) context.addIssue({ code: "custom", path: ["variants", ...issue.path], message: issue.message });
  }
}).and(z.object({ invoice: invoiceSchema }));

export const restockRowSchema = variantDraftSchema.extend({
  inventoryDetailId: z.string().min(1).optional(),
  isNew: z.boolean().optional(),
});

export function restockRowsSchema(catalog: PurchaseCatalog) {
  return z.array(restockRowSchema).min(1).superRefine((rows, context) => {
    if (!rows.some((row) => Number(row.quantity) > 0)) {
      context.addIssue({ code: "custom", message: "*Ingresa una cantidad en al menos una variante." });
    }
    const seen = new Set(rows.filter((row) => !row.isNew).map((row) => variantIdentity(row, catalog)));
    rows.forEach((row, index) => {
      if (!row.isNew && !row.quantity.trim()) return;
      const addIssue = (field: string, message: string) => context.addIssue({ code: "custom", path: [index, field], message });
      const quantity = quantitySchema.safeParse(row.quantity);
      const cost = unitCostSchema.safeParse(row.unitCost);
      if (!quantity.success) addIssue("quantity", quantity.error.issues[0].message);
      if (!cost.success) addIssue("unitCost", cost.error.issues[0].message);
      if (!row.isNew) {
        if (!row.inventoryDetailId) addIssue("row", "*La variante no tiene un identificador de inventario.");
        return;
      }
      validateAttributes(row, catalog, addIssue);
      const key = variantIdentity(row, catalog);
      if (seen.has(key)) addIssue("row", "*Esta combinación de variante está repetida.");
      seen.add(key);
    });
  });
}

export const restockSchema = z.object({
  selectedProductId: requiredText("*Selecciona un producto existente."),
  search: z.string(),
  catalogContext: catalogSchema,
  sizes: z.array(restockRowSchema),
}).superRefine((form, context) => {
  const result = restockRowsSchema(form.catalogContext).safeParse(form.sizes);
  if (!result.success) {
    for (const issue of result.error.issues) context.addIssue({ code: "custom", path: ["sizes", ...issue.path], message: issue.message });
  }
}).and(z.object({ invoice: invoiceSchema }));

export const editPurchaseSchema = z.object({
  ...productFields,
  date: requiredText("*Selecciona la fecha."),
  supplierId: requiredText("*Selecciona el proveedor."),
  variants: z.array(newProductVariantSchema),
  originalVariants: z.array(variantDraftSchema),
  replacementInvoice: invoiceSchema.nullable(),
}).superRefine((form, context) => {
  const originals = new Map(form.originalVariants.map((row) => [row.id, row]));
  const seen = new Set<string>();
  form.variants.forEach((row, index) => {
    const previous = originals.get(row.id);
    const catalog = row.catalogContext ?? form.catalogContext;
    const attributes = catalog === "b" ? IRIS_ATTRIBUTES : LEGACY_ATTRIBUTES;
    const addIssue = (field: string, message: string) => context.addIssue({ code: "custom", path: ["variants", index, field], message });
    if (!previous || attributes.some((field) => (previous[field] ?? "") !== (row[field] ?? ""))) {
      validateAttributes(row, catalog, addIssue);
    }
    if (!attributes.some((field) => row[field]?.trim())) return;
    const key = variantIdentity(row, catalog);
    if (seen.has(key)) addIssue("row", "*Esta combinación de variante está repetida.");
    seen.add(key);
  });
});

export type NewProductVariantInput = z.input<typeof newProductVariantSchema>;
export type NewProductFormInput = z.input<typeof newProductSchema>;
export type RestockRowInput = z.input<typeof restockRowSchema>;
export type RestockFormInput = z.input<typeof restockSchema>;
export type InvoiceInput = z.input<typeof invoiceSchema>;
export type EditPurchaseInput = z.input<typeof editPurchaseSchema>;
