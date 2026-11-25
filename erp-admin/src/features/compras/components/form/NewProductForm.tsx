"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { VariantRow } from "./VariantRow";
import type { PurchaseCatalog, PurchaseVariantErrors, PurchaseVariantField, PurchaseVariantValue } from "../../types/purchase-variant.types";
import type { PurchaseCategory } from "@/features/categorias/services/categories.service";
import { CategoryManagerModal } from "@/features/categorias/components/CategoryManagerModal";
import type { VariantAttributes } from "@/types/variant-attributes.types";

export type NewProductDraft = {
name: string;
brand: string;
category: string;
gender: ProductGender;
catalogContext: PurchaseCatalog;
variants: PurchaseVariantValue[];
};

export type ProductGender = "FEMALE" | "MALE" | "UNISEX" | "EMPTY" | "";

type NewProductFormProps = {
value: NewProductDraft;
onChange: (value: NewProductDraft) => void;
categories: readonly PurchaseCategory[];
categoriesLoading: boolean;
categoriesError: string | null;
onCategoriesChanged: () => Promise<void>;
errors?: NewProductFormErrors;
allowVariantRemoval?: boolean;
lockCatalog?: boolean;
inventoryVariants?: Readonly<Record<string, VariantAttributes>>;
showStockTotal?: boolean;
};

export type NewProductFormErrors = {
name?: string;
brand?: string;
category?: string;
variants?: Record<string, PurchaseVariantErrors>;
variantsGeneral?: string;
};

function createVariant(id?: string): PurchaseVariantValue {
const fallbackId = `variant-${Date.now()}-${Math.random().toString(16).slice(2)}`;

return {
id:
id ??
(typeof crypto !== "undefined" && "randomUUID" in crypto
? crypto.randomUUID()
: fallbackId),
size: "",
quantity: "",
unitCost: "",
color: "",
};
}

export function createInitialNewProductDraft(): NewProductDraft {
return {
name: "",
brand: "",
category: "",
gender: "",
catalogContext: "a",
variants: [createVariant()],
};
}

export function NewProductForm({
value,
onChange,
categories,
categoriesLoading,
categoriesError,
onCategoriesChanged,
errors,
allowVariantRemoval = false,
lockCatalog = false,
inventoryVariants,
showStockTotal = false,
}: NewProductFormProps) {
const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
const updateVariant = (id: string, field: PurchaseVariantField, fieldValue: string) => {
onChange({
...value,
variants: value.variants.map((variant) =>
variant.id === id ? { ...variant, [field]: fieldValue } : variant,
),
});
};

const addVariant = () => {
onChange({ ...value, variants: [...value.variants, createVariant()] });
};

const removeVariant = (id: string) => {
onChange({
...value,
variants: value.variants.filter((variant) => variant.id !== id),
});
};

const stockTotal = value.variants.reduce((sum, variant) => {
const quantity = Number(variant.quantity);
return Number.isFinite(quantity) && quantity >= 0 ? sum + quantity : sum;
}, 0);

return (

/* ... */
<section aria-labelledby="new-product-title">
<h2 id="new-product-title" className="text-xl font-semibold text-[#202124]">
Añadir Compra
</h2>

{/* Nombre del Producto */}
<div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,535px)_210px] lg:items-start lg:gap-12">
<div className="min-w-0">
<div className="flex min-w-0 flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
<label
htmlFor="purchase-product-name"
className="shrink-0 text-sm font-medium lg:w-[89px]"
>
Nombre del
<br />
producto:
</label>
<input
id="purchase-product-name"
type="text"
value={value.name}
aria-invalid={errors?.name ? true : undefined}
aria-describedby={errors?.name ? "purchase-product-name-error" : undefined}
onChange={(event) => onChange({ ...value, name: event.target.value })}
className="h-11 w-full min-w-0 rounded-[5px] border border-[#878A92] bg-white px-3 text-sm outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary lg:max-w-[430px]"
/>
</div>
<div className="min-h-6 pt-1 lg:pl-[105px]">
{errors?.name && (
<p id="purchase-product-name-error" role="alert" className="text-xs text-red-600">
{errors.name}
</p>
)}
</div>
</div>

{/*  Categoría */}

<div className="min-w-0 lg:w-[210px]">
<select
id="purchase-category"
aria-label="Categorías"
value={value.category}
aria-invalid={errors?.category ? true : undefined}
aria-describedby={errors?.category ? "purchase-category-error" : undefined}
onChange={(event) => onChange({ ...value, category: event.target.value })}
disabled={categoriesLoading || Boolean(categoriesError)}
className="h-9 w-full border-0 border-b border-[#B7BAC2] bg-white px-1 pr-8 text-sm outline-none focus:border-brand-primary focus:ring-0"
>
<option value="">
{categoriesLoading
? "Cargando categorías..."
: categoriesError
? "Categorías no disponibles"
: categories.length === 0
? "No hay categorías"
: "Categorías"}
</option>
{categories.map((category) => (
<option key={category.id} value={String(category.id)}>
{category.name}
</option>
))}
</select>
<button
type="button"
onClick={() => setCategoryManagerOpen(true)}
className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-primary hover:underline"
>
<Plus className="h-3.5 w-3.5" />
Agregar o administrar categorías
</button>
<div className="min-h-6 pt-1">
{(errors?.category || categoriesError) && (
<p id="purchase-category-error" role="alert" className="text-xs text-red-600">
{errors?.category ?? categoriesError}
</p>
)}
</div>
</div>
</div>

{!lockCatalog && (
  <label className="mt-5 flex max-w-[275px] flex-col gap-1 text-sm font-medium">
    Tipo de variante
    <select
      value={value.catalogContext}
      onChange={(event) => onChange({ ...value, catalogContext: event.target.value === "b" ? "b" : "a" })}
      className="h-10 rounded-[5px] border border-[#878A92] bg-white px-3 text-sm"
    >
      <option value="a">Talla y color</option>
      <option value="b">Joyería Iris</option>
    </select>
  </label>
)}

<CategoryManagerModal
open={categoryManagerOpen}
categories={categories}
onClose={() => setCategoryManagerOpen(false)}
onChanged={onCategoriesChanged}
onCreated={(category) =>
onChange({ ...value, category: String(category.id) })
}
onDeleted={(categoryId) => {
if (value.category === String(categoryId)) {
onChange({ ...value, category: "" });
}
}}
/>

{/* MARCA */}

<div className="mt-2 grid gap-6 lg:grid-cols-[minmax(0,535px)_210px] lg:items-start lg:gap-12">
<div className="max-w-[535px]">
<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
<label htmlFor="purchase-product-brand" className="shrink-0 text-sm font-medium sm:w-[89px]">
Marca:
</label>
<input
id="purchase-product-brand"
type="text"
value={value.brand}
aria-invalid={errors?.brand ? true : undefined}
aria-describedby={errors?.brand ? "purchase-product-brand-error" : undefined}
onChange={(event) => onChange({ ...value, brand: event.target.value })}
className="h-11 w-full rounded-[5px] border border-[#878A92] bg-white px-3 text-sm outline-none
focus:border-brand-primary focus:ring-1 focus:ring-brand-primary sm:max-w-[430px]"
/>
</div>
<div className="min-h-6 pt-1 sm:pl-[105px]">
{errors?.brand && (
<p id="purchase-product-brand-error" role="alert" className="text-xs text-red-600">
{errors.brand}
</p>
)}
</div>
</div>

{value.catalogContext === "a" && <div className="min-w-0 lg:w-[210px]">
<label htmlFor="purchase-product-gender" className="sr-only">
Género
</label>
<select
id="purchase-product-gender"
value={value.gender}
onChange={(event) =>
onChange({
...value,
gender: event.target.value as ProductGender,
})
}
className="h-11 w-full rounded-[5px] border border-[#878A92] bg-white px-3 pr-8 text-sm outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary"
>
<option value="" disabled>Género</option>
<option value="FEMALE">Femenino</option>
<option value="MALE">Masculino</option>
<option value="UNISEX">Unisex</option>
<option value="EMPTY">Vacío</option>
</select>
</div>}
</div>


{/* Tallas */}

<fieldset className="mt-10">
<legend className="mb-5 text-[15px] font-medium text-[#202124]">
{value.catalogContext === "b" ? "Ingreso de stock por variante" : "Ingreso de Stock por Talla"}
</legend>
<div>
{value.variants.map((variant, index) => (
<VariantRow
key={variant.id}
value={variant}
catalogContext={variant.catalogContext ?? value.catalogContext}
inventoryVariant={inventoryVariants?.[variant.id]}
onChange={updateVariant}
onAdd={addVariant}
showAddButton={index === value.variants.length - 1}
onRemove={
allowVariantRemoval && (lockCatalog || value.variants.length > 1)
? removeVariant
: undefined
}
errors={errors?.variants?.[variant.id]}
/>
))}
{value.variants.length === 0 && (
  <button type="button" onClick={addVariant} className="text-sm font-semibold text-brand-primary">
    Agregar variante
  </button>
)}
</div>
{errors?.variantsGeneral && (
<p role="alert" className="mt-2 text-xs text-red-600">
{errors.variantsGeneral}
</p>
)}
</fieldset>
{showStockTotal && (
<div className="mt-4 text-center">
<p className="text-sm font-semibold">STOCK TOTAL</p>
<output aria-label="Stock total" className="mt-1 block text-lg font-bold">
{stockTotal}
</output>
</div>
)}
</section>
);
}
