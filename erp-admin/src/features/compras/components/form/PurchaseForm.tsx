"use client";

import { CalendarDays, ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import type { ZodIssue } from "zod";
import type { VariantAttributes } from "@/types/variant-attributes.types";

import {
  invoiceSchema,
  editPurchaseSchema,
  newProductSchema,
  restockSchema,
} from "../../schemas/purchaseForm.schema";
import {
  AddedProductsTable,
  type AddedProduct,
} from "./AddedProductsTable";
import { FileUploadInput } from "./FileUploadInput";
import { IncomeDetailsPanel } from "./IncomeDetailsPanel";
import {
  createInitialNewProductDraft,
  NewProductForm,
  type NewProductDraft,
  type NewProductFormErrors,
} from "./NewProductForm";
import { PurchaseSuccessModal } from "./PurchaseSuccessModal";
import {
  INITIAL_RESTOCK_DRAFT,
  createInitialRestockDraft,
  RestockProductForm,
  type RestockDraft,
  type RestockFormErrors,
} from "./RestockProductForm";
import { Tabs, type TabItem } from "./Tabs";
import type { EditablePurchase } from "../../types/purchaseEdit.types";
import {
  getPurchaseChanges,
  type PurchaseEditSnapshot,
} from "../../utils/getPurchaseChanges";
import { addPurchaseRowError, mapPurchaseRowErrors, type PurchaseRowErrors } from "../../utils/purchase-row-errors";
import { getRestockVariants, toPurchaseVariantRequest } from "../../utils/purchase-variants";
import type { RestockSize } from "../../types/purchase-variant.types";
import { DeletePurchaseConfirmModal } from "../DeletePurchaseConfirmModal";
import { DeletePurchaseSuccessModal } from "../DeletePurchaseSuccessModal";
import { usePurchaseSuppliers } from "../../hooks/usePurchaseSuppliers";
import { usePurchaseCategories } from "@/features/categorias/hooks/usePurchaseCategories";
import {
  createNewProductPurchase,
  createRestockPurchase,
  PurchasesServiceError,
  updatePurchase,
  uploadPurchaseInvoice,
} from "../../services/purchases.service";

type PurchaseTab = "new-product" | "restock-product";

type PurchaseFormProps = {
  mode?: "create" | "edit";
  initialData?: EditablePurchase;
  reference?: string;
  inventoryVariants?: Readonly<Record<string, VariantAttributes>>;
};

const PURCHASE_TABS: readonly TabItem<PurchaseTab>[] = [
  { value: "new-product", label: "Nuevo producto" },
  { value: "restock-product", label: "Reabastecer producto" },
];

function getLocalDate(): string {
  const now = new Date();
  const offsetDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return offsetDate.toISOString().slice(0, 10);
}

function getInvoiceIssue(issues: ZodIssue[]): string {
  return issues.find((issue) => issue.path[0] === "invoice")?.message ?? "";
}

function mapNewProductErrors(
  issues: ZodIssue[],
  draft: NewProductDraft,
): NewProductFormErrors {
  const errors: NewProductFormErrors = { variants: {} };
  for (const issue of issues) {
    const [section, index, field] = issue.path;
    if (section === "name" && !errors.name) errors.name = issue.message;
    if (section === "brand" && !errors.brand) errors.brand = issue.message;
    if (section === "category" && !errors.category) errors.category = issue.message;
    if (section !== "variants") continue;
    if (typeof index !== "number") {
      if (!errors.variantsGeneral) errors.variantsGeneral = issue.message;
      continue;
    }
    const variant = draft.variants[index];
    if (variant && errors.variants) addPurchaseRowError(errors.variants, variant.id, field, issue.message);
  }
  return errors;
}

function mapRestockErrors(
  issues: ZodIssue[],
  draft: RestockDraft,
): RestockFormErrors {
  const errors: RestockFormErrors = { sizes: {} };
  for (const issue of issues) {
    const [section, index] = issue.path;
    if (section === "selectedProductId" && !errors.selectedProductId) {
      errors.selectedProductId = issue.message;
    }
    if (section !== "sizes") continue;
    if (typeof index !== "number") {
      if (!errors.sizesGeneral) errors.sizesGeneral = issue.message;
      continue;
    }
    const row = draft.sizes[index];
    if (row && errors.sizes) addPurchaseRowError(errors.sizes, row.id, issue.path[2], issue.message);
  }
  return errors;
}

function getFormError(error: unknown, ids: Parameters<typeof mapPurchaseRowErrors>[1]) {
  const message = error instanceof Error ? error.message : "No se pudo completar la operación.";
  if (!(error instanceof PurchasesServiceError)) return { message, rows: {} };
  const { rows, otherMessages } = mapPurchaseRowErrors(error.fields, ids);
  return { rows, message: [message, ...otherMessages].join(" ") };
}

export function PurchaseForm({
  mode = "create",
  initialData,
  reference,
  inventoryVariants,
}: PurchaseFormProps) {
  const isEdit = mode === "edit";
  const router = useRouter();
  const {
    suppliers,
    loading: suppliersLoading,
    error: suppliersError,
  } = usePurchaseSuppliers();
  const {
    categories,
    loading: categoriesLoading,
    error: categoriesError,
    refresh: refreshCategories,
  } = usePurchaseCategories();
  const [originalEditData] = useState<PurchaseEditSnapshot | null>(() =>
    initialData
      ? {
          date: initialData.date,
          supplierId: initialData.supplierId,
          productName: initialData.product.name,
          brand: initialData.product.brand ?? "",
          categoryId: initialData.product.category,
          gender: initialData.product.gender ?? null,
          catalogContext: initialData.product.catalogContext,
          variants: initialData.product.variants.map((variant) => ({ ...variant })),
        }
      : null,
  );
  const [activeTab, setActiveTab] = useState<PurchaseTab>("new-product");
  const [purchaseDate, setPurchaseDate] = useState(() => initialData?.date ?? getLocalDate());
  const [supplierId, setSupplierId] = useState(() => initialData?.supplierId ?? "");
  const [supplierValidationVisible, setSupplierValidationVisible] = useState(false);
  const [registerError, setRegisterError] = useState("");
  const [invoice, setInvoice] = useState<File | null>(null);
  const [removeInvoice, setRemoveInvoice] = useState(false);
  const uploadedInvoice = useRef<{ file: File; url: string } | null>(null);
  const [invoiceError, setInvoiceError] = useState("");
  const [editRowErrors, setEditRowErrors] = useState<PurchaseRowErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [newProduct, setNewProduct] = useState<NewProductDraft>(() =>
    initialData
      ? {
          name: initialData.product.name,
          brand: initialData.product.brand ?? "",
          category: initialData.product.category,
          gender: initialData.product.gender ?? "EMPTY",
          catalogContext: initialData.product.catalogContext,
          variants: initialData.product.variants.map((variant) => ({ ...variant })),
        }
      : createInitialNewProductDraft(),
  );
  const [restock, setRestock] = useState<RestockDraft>(INITIAL_RESTOCK_DRAFT);
  const [newProductInteracted, setNewProductInteracted] = useState(false);
  const [restockInteracted, setRestockInteracted] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [purchaseNumber, setPurchaseNumber] = useState(reference ?? "");
  const [addedProducts, setAddedProducts] = useState<AddedProduct[]>([]);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [editSubmitAttempted, setEditSubmitAttempted] = useState(false);
  const [productPendingDeleteId, setProductPendingDeleteId] =
    useState<string | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteSuccessOpen, setDeleteSuccessOpen] = useState(false);
  const [deleteTrigger, setDeleteTrigger] =
    useState<HTMLButtonElement | null>(null);
  const detailTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sequenceRef = useRef(7);
  const productSequenceRef = useRef(1);

  const closeModal = useCallback(() => setModalOpen(false), []);

  const handleInvoiceChange = (file: File | null) => {
    if (!file) {
      setInvoice(null);
      setInvoiceError("");
      return;
    }
    const result = invoiceSchema.safeParse(file);
    if (!result.success) {
      setInvoice(null);
      setInvoiceError(result.error.issues[0]?.message ?? "");
      return;
    }
    setInvoice(file);
    setRemoveInvoice(false);
    setInvoiceError("");
  };

  const handleAddPurchase = async () => {
    setSupplierValidationVisible(true);
    if (!supplierId || isSubmitting) return;

    if (isEdit) {
      setEditSubmitAttempted(true);
      if (!editValidation.success) {
        setNewProductInteracted(true);
        const invoiceIssue = editValidation.error.issues.find(
          (issue) => issue.path[0] === "replacementInvoice",
        );
        setInvoiceError(invoiceIssue?.message ?? invoiceError);
        return;
      }

      if (initialData && editChanges.hasChanges) {
        setIsSubmitting(true);
        setRegisterError("");
        setEditRowErrors({});
        try {
          const patch = { ...editChanges.patch };
          if (invoice) {
            if (uploadedInvoice.current?.file !== invoice) {
              uploadedInvoice.current = { file: invoice, url: (await uploadPurchaseInvoice(invoice)).invoiceUrl };
            }
            patch.invoiceUrl = uploadedInvoice.current.url;
          }
          const updated = await updatePurchase(initialData.id, patch);
          setPurchaseNumber(updated.reference);
          setModalOpen(true);
        } catch (caught) {
          const failure = getFormError(caught, { variants: editChanges.variantIds });
          setRegisterError(failure.message);
          setEditRowErrors(failure.rows);
        } finally {
          setIsSubmitting(false);
        }
      }
      return;
    }
    if (activeTab === "new-product") {
      setNewProductInteracted(true);
      const validation = newProductSchema.safeParse({ ...newProduct, invoice });
      if (!validation.success) {
        setInvoiceError(getInvoiceIssue(validation.error.issues));
        return;
      }

      const variants = newProduct.variants.map((variant) => ({ ...variant }));
      const quantity = variants.reduce((sum, variant) => {
        const value = Number(variant.quantity);
        return Number.isFinite(value) && value >= 0 ? sum + value : sum;
      }, 0);
      const total = variants.reduce((sum, variant) => {
        const quantityValue = Number(variant.quantity);
        const costValue = Number(variant.unitCost);
        return Number.isFinite(quantityValue) &&
          quantityValue >= 0 &&
          Number.isFinite(costValue) &&
          costValue >= 0
          ? sum + quantityValue * costValue
          : sum;
      }, 0);
      const validCosts = variants
        .map((variant) => Number(variant.unitCost))
        .filter((cost) => Number.isFinite(cost) && cost >= 0);
      const localSequence = productSequenceRef.current++;

      setAddedProducts((current) => [
        ...current,
        {
          id: `qa-local-product-${localSequence}`,
          reference: `CP-${String(sequenceRef.current).padStart(4, "0")}`,
          name: newProduct.name.trim(),
          sku: `QA-LOCAL-${String(localSequence).padStart(4, "0")}`,
          invoiceFile: invoice,
          supplierId,
          purchaseDate,
          catalogContext: newProduct.catalogContext,
          variants,
          quantity,
          unitCost: validCosts[0] ?? 0,
          total,
          category: newProduct.category,
          brand: newProduct.brand.trim(),
          gender:
            newProduct.catalogContext === "b" || newProduct.gender === "" || newProduct.gender === "EMPTY"
              ? null
              : newProduct.gender,
        },
      ]);
      setInvoice(null);
      setInvoiceError("");
      setNewProduct(createInitialNewProductDraft());
      setNewProductInteracted(false);
      setRegisterError("");
      return;
    } else {
      setRestockInteracted(true);
      const validation = restockSchema.safeParse({ ...restock, invoice });
      if (!validation.success) {
        setInvoiceError(getInvoiceIssue(validation.error.issues));
        return;
      }
      const localSequence = productSequenceRef.current++;
      const quantity = restock.sizes.reduce(
        (sum, row) => sum + Number(row.quantity || 0),
        0,
      );
      setAddedProducts((current) => [
        ...current,
        {
          id: `qa-local-restock-${localSequence}`,
          reference: `CP-${String(sequenceRef.current).padStart(4, "0")}`,
          name: restock.search.trim(),
          sku: restock.sizes.find((row) => !row.isNew)?.sku ?? "NUEVA-VARIANTE",
          invoiceFile: invoice,
          supplierId,
          purchaseDate,
          catalogContext: restock.catalogContext,
          variants: restock.sizes.map((row) => ({ ...row })),
          quantity,
          unitCost: Number(restock.sizes[0]?.unitCost ?? 0),
          total: restock.sizes.reduce((sum, row) => {
            return sum + Number(row.quantity || 0) * Number(row.unitCost || 0);
          }, 0),
          inventoryProductId: restock.selectedProductId,
          restockRows: restock.sizes.map((row) => ({ ...row })),
        },
      ]);
      setInvoice(null);
      setInvoiceError("");
      setRestock(createInitialRestockDraft());
      setRestockInteracted(false);
      setRegisterError("");
      return;
    }

    // Número temporal para demostración de TASK 686.
    // Reemplazar por el número devuelto por Backend.
  };

  const handleRegisterPurchase = async () => {
    if (isSubmitting) return;
    if (addedProducts.length === 0) {
      setRegisterError("Añade al menos un producto antes de registrar la compra.");
      return;
    }

    setIsSubmitting(true);
    setRegisterError("");
    try {
      let lastReference = "";
      for (const product of addedProducts) {
        const restockPayload = product.inventoryProductId
          ? getRestockVariants(product.restockRows ?? [], product.catalogContext)
          : null;
        try {
          if (!product.invoiceFile) throw new Error("La factura es obligatoria.");
          const invoiceUrl = product.invoiceUrl ?? (await uploadPurchaseInvoice(product.invoiceFile)).invoiceUrl;
          setAddedProducts((current) => current.map((item) => item.id === product.id
            ? { ...item, invoiceUrl, rowErrors: undefined, error: undefined } : item));
          const common = {
            supplierId: product.supplierId,
            purchaseDate: product.purchaseDate,
            catalogContext: product.catalogContext,
            invoiceUrl,
          };
          const response = product.inventoryProductId && restockPayload
            ? await createRestockPurchase({ ...common, inventoryId: product.inventoryProductId, ...restockPayload.variants })
            : await createNewProductPurchase({
                ...common,
                productName: product.name,
                categoryId: Number(product.category),
                brand: product.brand ?? "",
                gender: product.gender ?? null,
                variants: product.variants.map((variant) => toPurchaseVariantRequest(variant, product.catalogContext)),
              });
          lastReference = response.reference;
          setAddedProducts((current) => current.filter((item) => item.id !== product.id));
        } catch (error) {
          const failure = getFormError(error, restockPayload
            ? { existingVariants: restockPayload.existingIds, newVariants: restockPayload.newIds }
            : { variants: product.variants.map(({ id }) => id) });
          setAddedProducts((current) => current.map((item) => item.id === product.id
            ? { ...item, rowErrors: failure.rows, error: failure.message } : item));
          setRegisterError(`${product.name}: ${failure.message}`);
          return;
        }
      }
      setPurchaseNumber(lastReference);
      setModalOpen(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const closeIncomeDetails = useCallback(() => {
    setSelectedProductId(null);
    window.requestAnimationFrame(() => detailTriggerRef.current?.focus());
  }, [setSelectedProductId]);

  const selectedProduct =
    addedProducts.find((product) => product.id === selectedProductId) ?? null;
  const productPendingDelete =
    addedProducts.find((product) => product.id === productPendingDeleteId) ?? null;

  const closeProductDeleteConfirmation = useCallback(() => {
    setDeleteConfirmOpen(false);
    setProductPendingDeleteId(null);
  }, [setDeleteConfirmOpen, setProductPendingDeleteId]);

  const confirmProductDelete = useCallback(() => {
    if (!productPendingDeleteId) return;
    setAddedProducts((current) =>
      current.filter((product) => product.id !== productPendingDeleteId),
    );
    setDeleteConfirmOpen(false);
    setProductPendingDeleteId(null);
    setDeleteSuccessOpen(true);
  }, [productPendingDeleteId, setAddedProducts, setDeleteConfirmOpen, setProductPendingDeleteId, setDeleteSuccessOpen]);

  const closeProductDeleteSuccess = useCallback(() => {
    setDeleteSuccessOpen(false);
    setDeleteTrigger(null);
  }, [setDeleteSuccessOpen, setDeleteTrigger]);

  const saveIncomeDetails = (variants: NewProductDraft["variants"], restockRows?: RestockSize[]) => {
    if (!selectedProductId) return;
    setAddedProducts((current) =>
      current.map((product) => {
        if (product.id !== selectedProductId) return product;
        const quantity = variants.reduce((sum, variant) => {
          const value = Number(variant.quantity);
          return Number.isFinite(value) && value >= 0 ? sum + value : sum;
        }, 0);
        const total = variants.reduce((sum, variant) => {
          const quantityValue = Number(variant.quantity);
          const costValue = Number(variant.unitCost);
          return Number.isFinite(quantityValue) &&
            quantityValue >= 0 &&
            Number.isFinite(costValue) &&
            costValue >= 0
            ? sum + quantityValue * costValue
            : sum;
        }, 0);
        const representativeCost = variants
          .map((variant) => Number(variant.unitCost))
          .find((cost) => Number.isFinite(cost) && cost >= 0);
        return {
          ...product,
          variants: variants.map((variant) => ({ ...variant })),
          restockRows,
          rowErrors: undefined,
          error: undefined,
          quantity,
          unitCost: representativeCost ?? 0,
          total,
        };
      }),
    );
    setRegisterError("");
    closeIncomeDetails();
  };

  const newProductValidation = newProductSchema.safeParse({
    ...newProduct,
    invoice,
  });
  const restockValidation = restockSchema.safeParse({ ...restock, invoice });
  const editValidation = editPurchaseSchema.safeParse({
    ...newProduct,
    date: purchaseDate,
    supplierId,
    originalVariants: originalEditData?.variants ?? [],
    replacementInvoice: invoice,
  });
  const currentEditSnapshot: PurchaseEditSnapshot = {
    date: purchaseDate,
    supplierId,
    productName: newProduct.name,
    brand: newProduct.brand,
    categoryId: newProduct.category,
    gender:
      newProduct.gender === "" || newProduct.gender === "EMPTY"
        ? null
        : newProduct.gender,
    variants: newProduct.variants,
    catalogContext: newProduct.catalogContext,
  };
  const editChanges = originalEditData
    ? getPurchaseChanges(originalEditData, currentEditSnapshot, invoice, removeInvoice)
    : { hasChanges: false, patch: {}, variantIds: [] };
  const clientErrors =
    (newProductInteracted || editSubmitAttempted) &&
    !(isEdit ? editValidation : newProductValidation).success
      ? mapNewProductErrors(
          (isEdit && !editValidation.success
            ? editValidation.error
            : !newProductValidation.success
              ? newProductValidation.error
              : { issues: [] }
          ).issues,
          newProduct,
        )
      : undefined;
  const newProductErrors = { ...clientErrors, variants: { ...editRowErrors, ...clientErrors?.variants } };
  const restockErrors =
    restockInteracted && !restockValidation.success
      ? mapRestockErrors(restockValidation.error.issues, restock)
      : undefined;
  const activeValidation =
    activeTab === "new-product" ? newProductValidation : restockValidation;
  const activeInteracted =
    activeTab === "new-product" ? newProductInteracted : restockInteracted;
  const displayedInvoiceError =
    invoiceError ||
    (activeInteracted && !activeValidation.success
      ? getInvoiceIssue(activeValidation.error.issues)
      : "");

  return (
    <div className="mx-auto w-full max-w-[1035px] min-w-0 text-[#202124]">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-[6px] border border-[#D9DAE0] bg-white px-5 py-5 sm:px-7">
        <h1 className="erp-page-title">
          {isEdit ? `Editar compra #${reference ?? purchaseNumber}` : "Nueva Compra"}
        </h1>
        <button
          type="button"
          onClick={() => router.push("/compras")}
          className="inline-flex h-11 items-center gap-2 rounded-[5px] border border-brand-primary bg-white px-5 font-semibold text-[#202124] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
        >
          <ChevronLeft aria-hidden="true" size={20} />
          Volver
        </button>
      </header>

      <div className="mt-4 grid gap-6 rounded-[6px] border border-[#D9DAE0] bg-white px-5 py-5 sm:px-7 sm:py-6 md:grid-cols-2 md:gap-10">
          <div>
            <label htmlFor="purchase-date" className="mb-2 block text-sm font-medium">
              Fecha de compra
            </label>
            <div className="relative">
              <CalendarDays
                aria-hidden="true"
                size={18}
                strokeWidth={1.8}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#4A4A4A]"
              />
              <input
                id="purchase-date"
                type="date"
                value={purchaseDate}
                onChange={(event) => setPurchaseDate(event.target.value)}
                className="h-11 w-full rounded-[5px] border border-[#878A92] bg-white pl-10 pr-3 text-sm outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary [&::-webkit-calendar-picker-indicator]:opacity-0"
              />
            </div>
          </div>
          <div>
            {isEdit && initialData ? (
              <>
                <p
                  id="purchase-supplier-product-label"
                  className="mb-2 block text-sm font-medium"
                >
                  Seleccionar proveedor / producto
                </p>
                <div className="w-full max-w-[360px]">
                   <select
                     id="purchase-supplier"
                     aria-labelledby="purchase-supplier-product-label"
                     aria-describedby={
                       suppliersError
                         ? "purchase-supplier-error"
                         : undefined
                     }
                     value={supplierId}
                     onChange={(event) => {
                       setSupplierId(event.target.value);
                       setSupplierValidationVisible(true);
                       setRegisterError("");
                     }}
                     disabled={suppliersLoading || Boolean(suppliersError)}
                     className="relative z-0 block h-11 w-full rounded-t-[5px] rounded-b-none border 
                     border-[#878A92] bg-white px-3 text-sm outline-none focus:z-10 focus:border-brand-primary 
                     focus:ring-1 focus:ring-brand-primary"
                   >
                     <option value="">
                       {suppliersLoading
                         ? "Cargando proveedores..."
                         : suppliers.length === 0
                           ? "No hay proveedores disponibles"
                           : "Selecciona un proveedor"}
                     </option>
                     {supplierId &&
                       !suppliers.some(
                         (supplier) => supplier.id === supplierId,
                       ) && (
                         <option value={supplierId}>
                           Proveedor actual
                         </option>
                       )}
                     {suppliers.map((supplier) => (
                       <option key={supplier.id} value={supplier.id}>
                         {supplier.provider}
                       </option>
                     ))}
                   </select>
                   {suppliersError && (
                     <p
                       id="purchase-supplier-error"
                       role="alert"
                       className="mt-2 text-xs text-red-600"
                     >
                       No se pudieron cargar los proveedores.
                     </p>
                   )}
                  <select
                    id="purchase-product"
                    aria-labelledby="purchase-supplier-product-label"
                    value={initialData.product.id}
                    onChange={() => undefined}
                    className="relative z-0 -mt-px block h-11 w-full rounded-t-none rounded-b-[5px] border border-[#878A92] bg-white px-3 text-sm outline-none focus:z-10 focus:border-[#1C21D1] focus:ring-1 focus:ring-[#1C21D1]"
                  >
                    <option value={initialData.product.id}>
                      {initialData.product.name}
                    </option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <label
                  htmlFor="purchase-supplier"
                  className="mb-2 block text-sm font-medium"
                >
                  Seleccionar proveedor
                </label>
                 <select
                   id="purchase-supplier"
                   aria-invalid={
                     supplierValidationVisible && !supplierId ? true : undefined
                   }
                   aria-describedby={
                     suppliersError || (supplierValidationVisible && !supplierId)
                       ? "purchase-supplier-error"
                       : undefined
                   }
                   value={supplierId}
                   onChange={(event) => {
                     setSupplierId(event.target.value);
                     setSupplierValidationVisible(true);
                     setRegisterError("");
                   }}
                   disabled={suppliersLoading || Boolean(suppliersError)}
                   className={`h-11 w-full max-w-[360px] rounded-[5px] border bg-white px-3 text-sm outline-none focus:ring-1 ${
                     supplierValidationVisible && !supplierId
                       ? "border-red-600 focus:border-red-600 focus:ring-red-600"
                       : "border-[#878A92] focus:border-brand-primary focus:ring-1 focus:ring-brand-primary"
                   }`}
                 >
                   <option value="">
                     {suppliersLoading
                       ? "Cargando proveedores..."
                       : suppliers.length === 0
                         ? "No hay proveedores disponibles"
                         : "Selecciona un proveedor"}
                   </option>
                   {supplierId &&
                     !suppliers.some(
                       (supplier) => supplier.id === supplierId,
                     ) && (
                       <option value={supplierId}>
                         Proveedor asociado al inventario
                       </option>
                     )}
                   {suppliers.map((supplier) => (
                     <option key={supplier.id} value={supplier.id}>
                       {supplier.provider}
                     </option>
                   ))}
                 </select>
                 <div className="min-h-6 pt-1">
                 {(suppliersError || (supplierValidationVisible && !supplierId)) && (
                   <p
                     id="purchase-supplier-error"
                     role="alert"
                     className="text-xs text-red-600"
                   >
                     {suppliersError
                       ? "No se pudieron cargar los proveedores."
                       : "Selecciona un proveedor."}
                   </p>
                 )}
                 </div>
              </>
            )}
          </div>
      </div>

      <div className="mt-4">
        {!isEdit && (
          <Tabs
            items={PURCHASE_TABS}
            value={activeTab}
            onValueChange={setActiveTab}
            ariaLabel="Tipo de compra"
            className="rounded-t-[6px]"
          />
        )}

        <div
          className={`${isEdit ? "" : "mt-2"} rounded-[6px] border border-[#B8CBEA] bg-white`}
        >
          <div
            role="tabpanel"
            aria-label={
              isEdit
                ? "Editar compra"
                : PURCHASE_TABS.find((tab) => tab.value === activeTab)?.label
            }
            className="px-5 pb-5 pt-6 sm:px-7 sm:pb-6 sm:pt-7"
          >
            {activeTab === "new-product" ? (
              <NewProductForm
                value={newProduct}
                categories={categories}
                categoriesLoading={categoriesLoading}
                categoriesError={categoriesError}
                onCategoriesChanged={refreshCategories}
                onChange={(value) => {
                  setNewProduct(value);
                  setNewProductInteracted(true);
                  if (isEdit) {
                    setRegisterError("");
                    setEditRowErrors({});
                  }
                }}
                lockCatalog={isEdit}
                allowVariantRemoval
                inventoryVariants={inventoryVariants}
                errors={newProductErrors}
              />
            ) : (
              <RestockProductForm
                value={restock}
                onSupplierChange={(selectedSupplierId) => {
                  setSupplierId(selectedSupplierId);
                  setSupplierValidationVisible(false);
                  setRegisterError("");
                }}
                onChange={(value) => {
                  setRestock(value);
                  setRestockInteracted(true);
                }}
                errors={restockErrors}
              />
            )}
          </div>

          {isEdit && registerError && (
            <div
              role="alert"
              aria-live="assertive"
              className="mx-5 mt-5 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-7"
            >
              {registerError}
            </div>
          )}

          <div
            className={`px-5 py-5 sm:px-7 sm:py-6 ${
              isEdit || activeTab === "new-product"
                ? "flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between"
                : ""
            }`}
          >
            <div>
              <FileUploadInput
                id={`purchase-invoice-${activeTab}`}
                label="Subir factura"
                file={invoice}
                onFileChange={handleInvoiceChange}
                disabled={isSubmitting}
                error={isEdit ? invoiceError : displayedInvoiceError}
                existingInvoice={isEdit && !removeInvoice ? initialData?.existingInvoice : null}
              />
              {isEdit && initialData?.existingInvoice && !invoice && (
                <button type="button" disabled={isSubmitting} onClick={() => setRemoveInvoice(!removeInvoice)} className="mt-2 text-xs font-semibold text-brand-primary underline">
                  {removeInvoice ? "Conservar factura vinculada" : "Desvincular factura"}
                </button>
              )}
            </div>

          <div
            className={`flex flex-col-reverse justify-end gap-3 sm:flex-row sm:gap-4 ${
              isEdit || activeTab === "new-product" ? "" : "mt-6"
            }`}
          >
            <button
              type="button"
              onClick={() => router.push("/compras")}
              className="h-11 rounded-[5px] border border-brand-primary bg-white px-7 font-semibold text-brand-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:min-w-32"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleAddPurchase}
              disabled={
                isEdit
                  ? isSubmitting || !editValidation.success || !editChanges.hasChanges
                  : isSubmitting || !supplierId || !activeValidation.success
              }
              className="h-11 rounded-[5px] bg-brand-primary px-7 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:min-w-40"
            >
              {isSubmitting
                ? isEdit
                  ? "Guardando..."
                  : "Añadiendo..."
                : isEdit
                  ? "Guardar cambios"
                  : "Añadir producto"}
            </button>
          </div>
        </div>
      </div>
      </div>

      {!isEdit && (
        <AddedProductsTable
          products={addedProducts}
          onOpen={(productId, trigger) => {
            detailTriggerRef.current = trigger;
            setSelectedProductId(productId);
          }}
          onRemove={(productId, trigger) => {
            setDeleteTrigger(trigger);
            setProductPendingDeleteId(productId);
            setDeleteConfirmOpen(true);
          }}
          onRegister={handleRegisterPurchase}
          registerDisabled={addedProducts.length === 0 || isSubmitting}
          registerError={registerError}
        />
      )}

      {!isEdit && selectedProduct && (
        <IncomeDetailsPanel
          key={selectedProduct.id}
          product={selectedProduct}
          onClose={closeIncomeDetails}
          onSave={saveIncomeDetails}
        />
      )}

      <PurchaseSuccessModal
        open={modalOpen}
        purchaseNumber={purchaseNumber}
        onAccept={() => {
          closeModal();
          router.push("/compras");
        }}
        onClose={isEdit ? () => { closeModal(); router.push("/compras"); } : closeModal}
        title={isEdit ? "¡Modificado con éxito!" : undefined}
        description={isEdit ? "Se ha creado correctamente." : undefined}
      />
      {!isEdit && (
        <>
          <DeletePurchaseConfirmModal
            open={deleteConfirmOpen}
            reference={productPendingDelete?.reference ?? ""}
            returnFocusTo={deleteTrigger}
            onCancel={closeProductDeleteConfirmation}
            onConfirm={confirmProductDelete}
          />
          <DeletePurchaseSuccessModal
            open={deleteSuccessOpen}
            onClose={closeProductDeleteSuccess}
          />
        </>
      )}
    </div>
  );
}
