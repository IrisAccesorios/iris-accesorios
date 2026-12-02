"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import ProductCard from "@/components/products/ProductCard";
import type { Product } from "@/types/products/product.types";

type ProductCarouselProps = {
  products: Product[];
  sectionLabel: string;
  badgeLabel?: string;
  isLoading?: boolean;
  hasError?: boolean;
  emptyMessage?: string;
  errorMessage?: string;
  onRetry?: () => void;
};

const skeletonItems = ["first", "second", "third"];

export default function ProductCarousel({
  products,
  sectionLabel,
  badgeLabel,
  isLoading = false,
  hasError = false,
  emptyMessage = "No hay productos para mostrar.",
  errorMessage = "No pudimos cargar estos productos.",
  onRetry,
}: ProductCarouselProps) {
  const scrollContainerRef =
    useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const element = scrollContainerRef.current;
    if (!element) return;

    const updateScrollControls = () => {
      const remaining = element.scrollWidth - element.clientWidth - element.scrollLeft;
      // Las medidas del contenedor se redondean, pero scrollLeft puede ser fraccionario.
      setCanScrollLeft(element.scrollLeft > 1);
      setCanScrollRight(remaining > 1);
    };

    const observer = new ResizeObserver(updateScrollControls);
    observer.observe(element);
    for (const card of element.children) observer.observe(card);
    element.addEventListener("scroll", updateScrollControls, { passive: true });

    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", updateScrollControls);
    };
  }, [hasError, isLoading, products]);

  const scrollByCard = (direction: -1 | 1) => {
    const element =
      scrollContainerRef.current;

    if (!element) {
      return;
    }

    element.scrollBy({
      left:
        direction *
        Math.max(
          element.clientWidth * 0.9,
          260,
        ),
      behavior: "smooth",
    });
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={`Cargando ${sectionLabel}`}
        className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
      >
        <span className="sr-only">
          Cargando productos...
        </span>

        {skeletonItems.map((item) => (
          <div
            key={item}
            aria-hidden="true"
            className="h-[286px] animate-pulse rounded-lg border border-brand-border bg-brand-surface p-3 shadow-sm"
          >
            <div className="h-48 rounded-lg bg-brand-surface-muted" />
            <div className="mx-auto mt-3 h-3 w-2/3 rounded bg-brand-surface-muted" />
            <div className="mx-auto mt-2 h-3 w-1/3 rounded bg-brand-surface-muted" />
          </div>
        ))}
      </div>
    );
  }

  if (hasError) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-brand-border bg-brand-surface px-5 py-6 text-center shadow-sm"
      >
        <p className="text-sm font-medium text-brand-text-muted">
          {errorMessage}
        </p>

        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 inline-flex h-9 items-center justify-center rounded-md border border-brand-primary px-4 text-sm font-semibold text-brand-primary transition hover:bg-brand-action-secondary-hover"
          >
            Reintentar
          </button>
        ) : null}
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className="rounded-lg border border-brand-border bg-brand-surface px-5 py-6 text-center shadow-sm">
        <p className="text-sm font-medium text-brand-text-muted">
          {emptyMessage}
        </p>
      </div>
    );
  }

  return (
    <div className="relative">
      {canScrollLeft ? (
        <button
          type="button"
          aria-label={`Ver productos anteriores de ${sectionLabel}`}
          onClick={() => scrollByCard(-1)}
          className="absolute left-0 top-1/2 z-10 hidden h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-brand-border bg-brand-surface text-brand-text-oscuro shadow-sm transition hover:bg-brand-surface-muted lg:flex"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}

      <div
        ref={scrollContainerRef}
        className="flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-smooth pb-3 [scrollbar-width:none] lg:gap-10 [&::-webkit-scrollbar]:hidden"
      >
        {products.map((product) => (
          <div
            key={product.id}
            className="min-w-0 flex-[0_0_min(72vw,14.5rem)] snap-start max-lg:only:mx-auto max-lg:only:snap-center sm:flex-[0_0_14.5rem] lg:flex-[0_0_14rem] xl:flex-[0_0_14.5rem]"
          >
            <ProductCard
              product={product}
              variant="home"
              badgeLabel={badgeLabel}
            />
          </div>
        ))}
      </div>

      {canScrollRight ? (
        <button
          type="button"
          aria-label={`Ver más productos de ${sectionLabel}`}
          onClick={() => scrollByCard(1)}
          className="absolute right-0 top-1/2 z-10 hidden h-8 w-8 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-brand-border bg-brand-surface text-brand-text-oscuro shadow-sm transition hover:bg-brand-surface-muted lg:flex"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
