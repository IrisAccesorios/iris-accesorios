"use client";

import {
  CirclePlus,
} from "lucide-react";

import {
  useRouter,
} from "next/navigation";

import { SearchBar } from "@/components/ui/SearchBar";
import { ProductFilter } from "./ProductFilter";

import type { ProductPublicationFilter } from "@/features/productos/hooks/useProductsCatalog";

interface ProductCategoryOption {
  label: string;
  value: string;
}

interface ProductsToolbarProps {
  search: string;
  categoryId: string;
  publication: ProductPublicationFilter;

  categories:
    ProductCategoryOption[];

  onSearchChange: (
    value: string,
  ) => void;

  onCategoryChange: (
    value: string,
  ) => void;

  onPublicationChange: (
    value: ProductPublicationFilter,
  ) => void;
}

const PUBLICATION_OPTIONS: Array<{
  label: string;
  value: Exclude<ProductPublicationFilter, "">;
}> = [
  {
    label: "Publicados",
    value: "PUBLISHED",
  },
  {
    label: "No publicados",
    value: "UNPUBLISHED",
  },
];

export function ProductsToolbar({
  search,
  categoryId,
  publication,
  categories,
  onSearchChange,
  onCategoryChange,
  onPublicationChange,
}: ProductsToolbarProps) {
  const router =
    useRouter();

  return (
    <div className="flex flex-col gap-4 border-b border-gray-200 px-4 py-4 lg:flex-row lg:items-center lg:justify-end lg:px-6">
      <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end lg:w-auto lg:flex-nowrap lg:items-center">
        <ProductFilter
          type="category"
          placeholder="Categoría"
          value={categoryId}
          options={categories}
          onChange={onCategoryChange}
        />

        <ProductFilter
          type="status"
          placeholder="Publicación"
          value={publication}
          options={PUBLICATION_OPTIONS}
          onChange={(value) =>
            onPublicationChange(value as ProductPublicationFilter)
          }
        />

        <button
          type="button"
          onClick={() =>
            router.push(
              "/productos/publicar",
            )
          }
          className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-brand-primary px-4 text-sm font-medium text-white transition-colors hover:bg-brand-primary-hover"
        >
          <CirclePlus
            size={16}
            aria-hidden="true"
          />

          Añadir producto
        </button>

        <div className="w-full sm:w-[220px]">
          <SearchBar
            value={search}
            onChange={
              onSearchChange
            }
            placeholder="Buscar productos"
          />
        </div>
      </div>
    </div>
  );
}
