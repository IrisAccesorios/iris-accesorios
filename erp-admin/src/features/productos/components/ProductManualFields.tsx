"use client";

import { formatCurrency } from "@/utils/formatCurrency";

import {
  forwardRef,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Check,
  ChevronDown,
} from "lucide-react";

import {
  Controller,
} from "react-hook-form";

import {
  PRODUCT_DISCOUNT_OPTIONS,
  PRODUCT_PUBLICATION_OPTIONS,
} from "@/features/productos/constants/product-form.constants";

import {
  ProductImagesField,
} from "./ProductImagesField";

import {
  ProductTagsInput,
} from "./ProductTagsInput";

import type {
  Control,
  FieldErrors,
  UseFormRegister,
  UseFormSetValue,
  UseFormWatch,
} from "react-hook-form";

import type {
  ProductFormInput,
} from "@/features/productos/schemas/product.schema";

import {
  calculateProductPreviewPrice,
} from "@/features/productos/utils/calculateProductPreviewPrice";

import type {
  ProductImagePreview,
} from "@/features/productos/types/product-image-form.types";
import type { ProductFormMode } from "@/features/productos/types/product-form.types";

interface ProductManualFieldsProps {
  mode: ProductFormMode;

  register:
    UseFormRegister<ProductFormInput>;

  control:
    Control<ProductFormInput>;

  errors:
    FieldErrors<ProductFormInput>;

  watch:
    UseFormWatch<ProductFormInput>;

  setValue:
    UseFormSetValue<ProductFormInput>;

  images:
    ProductImagePreview[];

  imageError:
    string | null;

  onFilesSelected: (
    files: File[],
  ) => void;

  onRemoveImage: (
    id: string,
  ) => void;
}

const inputClass =
  "h-11 w-full rounded-md border border-gray-300 bg-white px-3 text-sm text-gray-700 outline-none transition-colors placeholder:text-gray-400 focus:border-brand-primary focus:ring-1 focus:ring-brand-primary";

interface PublicationStatusSelectProps {
  id: string;
  name: string;
  value: string;
  mode: ProductFormMode;
  invalid: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
}

const PublicationStatusSelect = forwardRef<
  HTMLButtonElement,
  PublicationStatusSelectProps
>(function PublicationStatusSelect(
  {
    id,
    name,
    value,
    mode,
    invalid,
    onChange,
    onBlur,
  },
  forwardedRef,
) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const getOptionLabel = (
    option: (typeof PRODUCT_PUBLICATION_OPTIONS)[number],
  ) =>
    mode === "edit"
      ? option.value === "ACTIVE"
        ? "Publicar en e-commerce"
        : "Deshabilitar del e-commerce"
      : option.label;

  const selectedOption = PRODUCT_PUBLICATION_OPTIONS.find(
    (option) => option.value === value,
  );

  useEffect(() => {
    if (!open) return;

    const closeOnOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
        onBlur();
      }
    };

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        onBlur();
      }
    };

    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [onBlur, open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={forwardedRef}
        id={id}
        name={name}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-listbox`}
        aria-invalid={invalid || undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`flex h-11 w-full items-center justify-between rounded-md border bg-white px-3 text-left text-sm text-gray-700 outline-none transition-colors ${
          open
            ? "border-brand-primary ring-1 ring-brand-primary"
            : "border-gray-300"
        }`}
      >
        <span>
          {selectedOption
            ? getOptionLabel(selectedOption)
            : "Estado de publicación"}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          id={`${id}-listbox`}
          role="listbox"
          aria-label="Estado de publicación"
          className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-md border border-gray-300 bg-white shadow-lg"
        >
          {PRODUCT_PUBLICATION_OPTIONS.map((option) => {
            const isSelected = option.value === value;

            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  onBlur();
                }}
                className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-sm transition-colors ${
                  isSelected
                    ? "bg-brand-primary text-brand-text-claro"
                    : "text-brand-text-oscuro hover:bg-brand-secondary"
                }`}
              >
                {getOptionLabel(option)}
                {isSelected && <Check aria-hidden="true" className="size-4" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

export function ProductManualFields({
  mode,
  register,
  control,
  errors,
  watch,
  setValue,
  images,
  imageError,
  onFilesSelected,
  onRemoveImage,
}: ProductManualFieldsProps) {
  const applyDiscount =
    watch(
      "applyDiscount",
    );

  const salePrice =
    watch(
      "salePrice",
    );

  const discount =
    watch(
      "discount",
    );

  const previewPrice =
    useMemo(
      () =>
        calculateProductPreviewPrice(
          salePrice,
          discount,
          applyDiscount,
        ),
      [
        salePrice,
        discount,
        applyDiscount,
      ],
    );

  return (
    <section className="min-w-0 border-t border-gray-300 p-6 lg:border-l lg:border-t-0">
      <h2 className="text-lg font-semibold text-gray-900">
        Ingreso manual
      </h2>

      <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="min-w-0">
          <label className="mb-2 block text-sm font-medium text-gray-900">
            Nombre
          </label>

          <input
            {...register(
              "commercialName",
            )}
            placeholder="Nombre Comercial"
            className={
              inputClass
            }
          />

          {errors.commercialName && (
            <p className="mt-1 text-xs text-red-500">
              {
                errors
                  .commercialName
                  .message
              }
            </p>
          )}
        </div>

        <div className="min-w-0">
          <label className="mb-2 block text-sm font-medium text-gray-900">
            Precio de venta
          </label>

          <input
            {...register(
              "salePrice",
            )}
            type="text"
            inputMode="decimal"
            placeholder="$ 00.00"
            onInput={(
              event,
            ) => {
              const input =
                event.currentTarget;

              input.value =
                input.value
                  .replace(
                    /[^0-9.]/g,
                    "",
                  )
                  .replace(
                    /(\..*)\./g,
                    "$1",
                  );
            }}
            className={
              inputClass
            }
          />

          {errors.salePrice && (
            <p className="mt-1 text-xs text-red-500">
              {
                errors
                  .salePrice
                  .message
              }
            </p>
          )}
        </div>
      </div>

      <div className="mt-7">
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-gray-900">
          <input
            type="checkbox"
            checked={
              applyDiscount
            }
            onChange={(
              event,
            ) => {
              const checked =
                event
                  .target
                  .checked;

              setValue(
                "applyDiscount",
                checked,
                {
                  shouldDirty:
                    true,

                  shouldValidate:
                    true,
                },
              );

              if (
                !checked
              ) {
                setValue(
                  "discount",
                  "",
                  {
                    shouldDirty:
                      true,

                    shouldValidate:
                      true,
                  },
                );

                setValue(
                  "discountStartsAt",
                  "",
                  {
                    shouldDirty:
                      true,

                    shouldValidate:
                      true,
                  },
                );

                setValue(
                  "discountEndsAt",
                  "",
                  {
                    shouldDirty:
                      true,

                    shouldValidate:
                      true,
                  },
                );
              }
            }}
            className="h-5 w-5 accent-brand-primary"
          />

          Aplicar descuento
        </label>
      </div>

      <div className="mt-4 space-y-6">
        <div className="w-full max-w-[220px]">
          <label className="mb-2 block text-sm font-medium text-gray-900">
            Descuento
          </label>

          <select
            {...register(
              "discount",
            )}
            disabled={
              !applyDiscount
            }
            className={`${inputClass} disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400`}
          >
            {PRODUCT_DISCOUNT_OPTIONS.map(
              (option) => (
                <option
                  key={
                    option.value
                  }
                  value={
                    option.value
                  }
                >
                  {
                    option.label
                  }
                </option>
              ),
            )}
          </select>

          {errors.discount && (
            <p className="mt-1 text-xs text-red-500">
              {
                errors
                  .discount
                  .message
              }
            </p>
          )}
        </div>

        <div>
          <p className="mb-3 text-sm font-medium text-gray-900">
            Duración de descuento
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="w-full max-w-[220px]">
              <label className="mb-2 block text-sm font-medium text-gray-900">
                Fecha de inicio
              </label>

              <input
                {...register(
                  "discountStartsAt",
                )}
                type="date"
                disabled={
                  !applyDiscount
                }
                className={`${inputClass} disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400`}
              />

              {errors.discountStartsAt && (
                <p className="mt-1 text-xs text-red-500">
                  {
                    errors
                      .discountStartsAt
                      .message
                  }
                </p>
              )}
            </div>

            <div className="w-full max-w-[220px]">
              <label className="mb-2 block text-sm font-medium text-gray-900">
                Fecha de fin
              </label>

              <input
                {...register(
                  "discountEndsAt",
                )}
                type="date"
                disabled={
                  !applyDiscount
                }
                className={`${inputClass} disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400`}
              />

              {errors.discountEndsAt && (
                <p className="mt-1 text-xs text-red-500">
                  {
                    errors
                      .discountEndsAt
                      .message
                  }
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-7">
        <label className="mb-2 block text-sm font-medium text-gray-900">
          Descripción comercial
        </label>

        <textarea
          {...register(
            "description",
          )}
          rows={4}
          placeholder="Descripción del producto"
          className="w-full resize-none rounded-md border border-gray-300 bg-white px-3 py-3 text-sm text-gray-700 outline-none placeholder:text-gray-400 focus:border-brand-primary focus:ring-1 focus:ring-brand-primary disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
        />

        {errors.description && (
          <p className="mt-1 text-xs text-red-500">
            {
              errors
                .description
                .message
            }
          </p>
        )}
      </div>

      <div className="mt-7">
        <Controller
          name="tags"
          control={
            control
          }
          render={({
            field,
          }) => (
            <ProductTagsInput
              value={
                field.value
              }
              onChange={
                field.onChange
              }
              error={
                errors.tags
                  ?.message
              }
            />
          )}
        />
      </div>

      {applyDiscount &&
        previewPrice !==
          null && (
          <div className="mt-4 rounded-md bg-[#F2F5FC] px-4 py-3 text-sm">
            <span className="text-gray-500">
              Precio de vista previa:
            </span>

            <span className="ml-2 font-semibold text-brand-primary">
              {formatCurrency(previewPrice)}
            </span>
          </div>
        )}

      <div className="mt-7">
        <ProductImagesField
          images={
            images
          }
          onFilesSelected={
            onFilesSelected
          }
          onRemoveImage={
            onRemoveImage
          }
          error={
            imageError ??
            errors
              .imageUrls
              ?.message
          }
        />
      </div>

      <div className="mt-7 w-full max-w-[300px]">
        <label
          htmlFor="publication-status"
          className="sr-only"
        >
          Estado de publicación
        </label>

        <Controller
          name="status"
          control={control}
          render={({ field }) => (
            <PublicationStatusSelect
              ref={field.ref}
              id="publication-status"
              name={field.name}
              value={field.value}
              mode={mode}
              invalid={Boolean(errors.status)}
              onChange={field.onChange}
              onBlur={field.onBlur}
            />
          )}
        />

        {errors.status && (
          <p className="mt-1 text-xs text-red-500">
            {
              errors
                .status
                .message
            }
          </p>
        )}
      </div>
    </section>
  );
}
