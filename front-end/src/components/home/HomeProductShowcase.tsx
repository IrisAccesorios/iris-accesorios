"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import ProductCarousel from "@/components/products/ProductCarousel";
import ProductSection from "@/components/products/ProductSection";
import { shouldDisableCmsImageOptimization } from "@/lib/cms-image";
import {
  getHomeBestSellers,
  getHomeNewArrivals,
  getHomeOffers,
} from "@/services/home/home-showcase.service";
import type { HomeShowcaseProduct } from "@/types/home/home-showcase.types";
import type { Product } from "@/types/products/product.types";

type ShowcaseStatus =
  | "loading"
  | "ready"
  | "error";

type ShowcaseSectionProps = {
  title: string;
  sectionLabel: string;
  errorMessage: string;
  badgeLabel?: string;
  loadProducts: (
    limit?: number,
    signal?: AbortSignal,
  ) => Promise<HomeShowcaseProduct[]>;
};

function mapShowcaseProduct(
  product: HomeShowcaseProduct,
): Product {
  const hasDiscount =
    product.discountPercentage !== null &&
    product.discountPercentage > 0 &&
    product.originalPrice !== null &&
    product.originalPrice > product.price;

  return {
    id: product.id,
    nombre: product.name,
    commercialName: product.name,
    descripcion: "",
    precio: product.price,
    effectivePrice: product.price.toFixed(2),
    salePrice:
      product.originalPrice !== null
        ? product.originalPrice.toFixed(2)
        : undefined,
    discount: hasDiscount
      ? {
          percentage:
            product.discountPercentage ?? 0,
          isActive: true,
        }
      : null,
    stock: 1,
    availability: "IN_STOCK",
    imagenUrl: product.mainImageUrl ?? "",
    primaryImage: product.mainImageUrl,
    createdAt: "",
    category: null,
  };
}

function ShowcaseSection({
  title,
  sectionLabel,
  errorMessage,
  badgeLabel,
  loadProducts,
}: ShowcaseSectionProps) {
  const [status, setStatus] =
    useState<ShowcaseStatus>("loading");

  const [products, setProducts] =
    useState<Product[]>([]);

  const [retryCount, setRetryCount] =
    useState(0);

  useEffect(() => {
    const controller =
      new AbortController();

    async function load() {
      setStatus("loading");
      setProducts([]);

      try {
        const response =
          await loadProducts(
            6,
            controller.signal,
          );

        setProducts(
          response.map(
            mapShowcaseProduct,
          ),
        );

        setStatus("ready");
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setStatus("error");
      }
    }

    void load();

    return () =>
      controller.abort();
  }, [loadProducts, retryCount]);

  if (status === "ready" && products.length === 0) {
    return null;
  }

  return (
    <ProductSection
      title={title}
    >
      <ProductCarousel
        sectionLabel={sectionLabel}
        products={products}
        badgeLabel={badgeLabel}
        isLoading={status === "loading"}
        hasError={status === "error"}
        errorMessage={errorMessage}
        onRetry={() =>
          setRetryCount(
            (current) => current + 1,
          )
        }
      />
    </ProductSection>
  );
}

const offerGridPositions = [
  "lg:col-start-1 lg:row-start-1 lg:row-span-2",
  "lg:col-start-2 lg:col-span-2 lg:row-start-1",
  "lg:col-start-2 lg:row-start-2",
  "lg:col-start-3 lg:row-start-2",
  "lg:col-start-4 lg:row-start-1 lg:row-span-2",
] as const;

function getOfferGridLayout(
  productCount: number,
): string {
  if (productCount === 1) {
    return "mx-auto max-w-[380px] grid-cols-1 auto-rows-[280px] sm:auto-rows-[320px]";
  }

  if (productCount === 2) {
    return "grid-cols-1 auto-rows-[260px] sm:grid-cols-2 sm:auto-rows-[300px]";
  }

  if (productCount === 3) {
    return "grid-cols-1 auto-rows-[250px] sm:grid-cols-2 lg:grid-cols-3 lg:auto-rows-[300px]";
  }

  if (productCount === 4) {
    return "grid-cols-1 auto-rows-[240px] sm:grid-cols-2 sm:auto-rows-[270px] lg:grid-cols-4 lg:auto-rows-[300px]";
  }

  return "grid-cols-2 lg:h-[390px] lg:grid-cols-4 lg:grid-rows-2";
}

function OffersSection() {
  const [status, setStatus] =
    useState<ShowcaseStatus>("loading");
  const [products, setProducts] =
    useState<HomeShowcaseProduct[]>([]);
  const [retryCount, setRetryCount] =
    useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadOffers() {
      setStatus("loading");

      try {
        const response = await getHomeOffers(
          5,
          controller.signal,
        );

        setProducts(response.slice(0, 5));
        setStatus("ready");
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setStatus("error");
      }
    }

    void loadOffers();

    return () => controller.abort();
  }, [retryCount]);

  if (
    status === "ready" &&
    products.length === 0
  ) {
    return null;
  }

  return (
    <ProductSection
      title="¡Ofertas por tiempo limitado!"
      viewAllHref="/productos?hasDiscount=true"
    >
      {status === "loading" ? (
        <div
          role="status"
          aria-label="Cargando ofertas"
          className="grid grid-cols-2 gap-4 lg:h-[390px] lg:grid-cols-4 lg:grid-rows-2"
        >
          <span className="sr-only">
            Cargando ofertas...
          </span>
          {offerGridPositions.map(
            (position, index) => (
              <div
                key={position}
                aria-hidden="true"
                className={`min-h-44 animate-pulse bg-brand-surface-muted ${position} ${index === 1 ? "col-span-2" : ""}`}
              />
            ),
          )}
        </div>
      ) : null}

      {status === "error" ? (
        <div
          role="alert"
          className="border border-brand-border bg-brand-surface px-5 py-6 text-center"
        >
          <p className="text-sm font-medium text-brand-text-muted">
            No fue posible cargar las ofertas.
          </p>
          <button
            type="button"
            onClick={() =>
              setRetryCount(
                (current) => current + 1,
              )
            }
            className="mt-4 inline-flex h-9 items-center justify-center rounded-md border border-brand-primary px-4 text-sm font-semibold text-brand-primary transition hover:bg-brand-action-secondary-hover"
          >
            Reintentar
          </button>
        </div>
      ) : null}

      {status === "ready" &&
      products.length > 0 ? (
        <div
          aria-label="Ofertas por tiempo limitado"
          className={`grid gap-4 ${getOfferGridLayout(products.length)}`}
        >
          {products.map((product, index) => {
            const useMosaicLayout =
              products.length === 5;
            const position = useMosaicLayout
              ? offerGridPositions[index]
              : "";
            const discount = Math.max(
              0,
              Math.round(
                product.discountPercentage ?? 0,
              ),
            );

            return (
              <Link
                key={product.id}
                href={`/producto/${product.id}`}
                aria-label={`Ver ${product.name}, ${discount}% de descuento`}
                className={`group relative min-h-44 overflow-hidden bg-brand-surface-muted ${position} ${
                  useMosaicLayout && index === 1
                    ? "col-span-2"
                    : ""
                }`}
              >
                {product.mainImageUrl ? (
                  <Image
                    src={product.mainImageUrl}
                    alt={product.name}
                    fill
                    sizes="(max-width: 1024px) 50vw, 28vw"
                    unoptimized={shouldDisableCmsImageOptimization(
                      product.mainImageUrl,
                    )}
                    className="object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-brand-text-muted">
                    Imagen no disponible
                  </span>
                )}

                {discount > 0 ? (
                  <span className="absolute left-2 top-2 z-10 bg-brand-danger px-2 py-1 text-xs font-semibold text-brand-text-claro">
                    -{discount}%
                  </span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ) : null}
    </ProductSection>
  );
}

export default function HomeProductShowcase() {
  return (
    <>
      <ShowcaseSection
        title="Los más vendidos"
        sectionLabel="Los más vendidos"
        badgeLabel="MÁS VENDIDO"
        loadProducts={getHomeBestSellers}
        errorMessage="No fue posible cargar los productos más vendidos."
      />

      <ShowcaseSection
        title="Nuestras Novedades"
        sectionLabel="Nuestras Novedades"
        badgeLabel="NUEVO"
        loadProducts={getHomeNewArrivals}
        errorMessage="No fue posible cargar las novedades."
      />

      <OffersSection />
    </>
  );
}
