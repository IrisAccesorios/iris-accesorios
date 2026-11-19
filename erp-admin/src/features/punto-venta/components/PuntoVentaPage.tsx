"use client";

import { useMemo, useState } from "react";
import { usePurchaseCategories } from "@/features/categorias/hooks/usePurchaseCategories";

import {
  CurrentSale,
  ProductVariantModal,
  PuntoVentaHeader,
  PuntoVentaSearch,
  PuntoVentaTabs,
  ServiceSaleForm,
} from ".";
import { usePuntoVentaProducts } from "../hooks/usePuntoVentaProducts";
import { usePuntoVenta } from "../hooks/usePuntoVenta";
import { checkoutPuntoVenta } from "../services/punto-venta.service";
import type {
  CartLine,
  PaymentMethod,
  PuntoVentaProduct,
} from "../types/punto-venta.types";

type PuntoVentaTab = "PRODUCTS" | "SERVICES";

export default function PuntoVentaPage() {
  const {
    search,
    setSearch,
    services,
    cart,
    setCart,
    paymentMethod,
    setPaymentMethod,
    discount,
    setDiscount,
    loading: servicesLoading,
    error: servicesError,
    loadPuntoVentaData,
  } = usePuntoVenta();

  const {
    products,
    loading: productsLoading,
    error: productsError,
    retry: retryProducts,
  } = usePuntoVentaProducts();

  const [activeTab, setActiveTab] =
    useState<PuntoVentaTab>("PRODUCTS");

  const { categories, error: categoriesError } = usePurchaseCategories();
  const [selectedCategoryId, setSelectedCategoryId] = useState("");

  const [mobileCartOpen, setMobileCartOpen] =
    useState(false);

  const [selectedProduct, setSelectedProduct] =
    useState<PuntoVentaProduct | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutSuccess, setCheckoutSuccess] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    const normalizedSearch = search
      .trim()
      .toLowerCase();

    return products.filter((product) => {
      const searchMatch =
        !normalizedSearch ||
        product.name
          .toLowerCase()
          .includes(normalizedSearch) ||
        product.sku
          .toLowerCase()
          .includes(normalizedSearch);

      const categoryMatch =
        selectedCategoryId === "" || product.category?.id === selectedCategoryId;

      return searchMatch && categoryMatch;
    });
  }, [products, search, selectedCategoryId]);

  const checkoutTotal = useMemo(() => {
    const subtotal = cart.reduce((sum, line) => sum + line.subtotal, 0);
    const discountPercentage =
      discount?.type === "PERCENTAGE" ? discount.value : 0;

    return Math.max(0, subtotal * (1 - discountPercentage / 100));
  }, [cart, discount]);

  const handleTabChange = (
    tab: PuntoVentaTab,
  ) => {
    setActiveTab(tab);
    setSearch("");

    if (tab === "PRODUCTS") {
      setSelectedCategoryId("");
    }
  };

  const handleAddToCart = (line: CartLine) => {
    setCart((currentCart) => {
      if (line.type === "SERVICE") {
        return [...currentCart, line];
      }

      const existingIndex = currentCart.findIndex(
        (currentLine) =>
          currentLine.type === "PRODUCT" &&
          currentLine.variantId === line.variantId &&
          currentLine.itemId === line.itemId,
      );

      if (existingIndex === -1) {
        return [...currentCart, line];
      }

      return currentCart.map((currentLine, index) => {
        if (index !== existingIndex) {
          return currentLine;
        }

        const maxStock =
          currentLine.stock ?? line.stock;

        const nextQuantity = Math.min(
          currentLine.quantity + line.quantity,
          maxStock ?? Number.MAX_SAFE_INTEGER,
        );

        return {
          ...currentLine,
          quantity: nextQuantity,
          subtotal:
            nextQuantity * currentLine.unitPrice,
        };
      });
    });

    setSelectedProduct(null);
  };

  const handleQuantityChange = (
    lineId: string,
    quantity: number,
  ) => {
    setCart((currentCart) =>
      currentCart.map((line) => {
        if (line.id !== lineId) {
          return line;
        }

        if (line.type !== "PRODUCT") {
          return line;
        }

        const safeQuantity = Math.max(
          1,
          Math.min(
            quantity,
            line.stock ?? quantity,
          ),
        );

        return {
          ...line,
          quantity: safeQuantity,
          subtotal:
            safeQuantity * line.unitPrice,
        };
      }),
    );
  };

  const handleRemoveFromCart = (lineId: string) => {
    setCart((currentCart) =>
      currentCart.filter(
        (line) => line.id !== lineId,
      ),
    );
  };

  const handlePaymentMethodChange = (method: PaymentMethod) => {
    setPaymentMethod(method);
    setCheckoutError(null);
  };

  const handleCheckout = async () => {
    if (!paymentMethod || cart.length === 0 || checkoutLoading) {
      return;
    }

    setCheckoutLoading(true);
    setCheckoutError(null);
    setCheckoutSuccess(null);

    try {
      const result = await checkoutPuntoVenta({
        paymentMethod,
        ...(discount?.type === "PERCENTAGE" && discount.value > 0
          ? { discountPercentage: discount.value }
          : {}),
        ...(paymentMethod === "CASH"
          ? { amountReceived: Number(checkoutTotal.toFixed(2)) }
          : {}),
        items: cart.map((line) =>
          line.type === "PRODUCT"
            ? {
                itemType: "PRODUCT" as const,
                productId: line.itemId,
                ...(line.variantId ? { variantId: line.variantId } : {}),
                quantity: line.quantity,
              }
            : {
                itemType: "SERVICE" as const,
                serviceId: line.itemId,
                unitPrice: line.unitPrice,
                quantity: line.quantity,
                ...(line.notes ? { notes: line.notes } : {}),
              },
        ),
      });

      setCart([]);
      setPaymentMethod(null);
      setDiscount(null);
      setMobileCartOpen(false);
      setCheckoutSuccess(
        `Venta ${result.saleNumber || result.id} registrada correctamente.${
          result.change > 0 ? ` Cambio: $${result.change.toFixed(2)}.` : ""
        }`,
      );
      await Promise.all([retryProducts(), loadPuntoVentaData()]);
    } catch (error) {
      setCheckoutError(
        error instanceof Error
          ? error.message
          : "No se pudo procesar la venta.",
      );
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleCancelSale = () => {
    setCart([]);
    setPaymentMethod(null);
    setDiscount(null);
    setCheckoutError(null);
    setMobileCartOpen(false);
  };

  return (
    <main className="mx-auto w-full max-w-[1440px]">
      <PuntoVentaHeader cartCount={cart.length} />

      {checkoutSuccess && (
        <div role="status" className="mb-5 flex items-start justify-between gap-4 rounded-xl border border-[#ABEFC6] bg-[#ECFDF3] p-4 text-sm text-[#067647]">
          <span>{checkoutSuccess}</span>
          <button type="button" onClick={() => setCheckoutSuccess(null)} aria-label="Cerrar mensaje">×</button>
        </div>
      )}

      <PuntoVentaTabs
        activeTab={activeTab}
        onChange={handleTabChange}
      />

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="min-w-0">
          {activeTab === "PRODUCTS" ? (
            <>
              <PuntoVentaSearch
                value={search}
                onChange={setSearch}
                categories={categories}
                categoryId={selectedCategoryId}
                onCategoryChange={setSelectedCategoryId}
              />
              {categoriesError && (
                <p role="status" className="mt-2 text-sm text-[#667085]">
                  No se pudieron cargar las categorías. Puedes seguir buscando por nombre o SKU.
                </p>
              )}

              <div className="mt-5 flex items-center justify-end">
                {productsLoading && (
                  <span className="text-sm text-[#667085]">
                    Cargando...
                  </span>
                )}
              </div>

              {productsError ? (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-5 text-sm text-[#B42318]">
                  <p className="font-semibold">
                    No fue posible cargar el catálogo.
                  </p>

                  <p className="mt-1">
                    Verifica la conexión e intenta nuevamente.
                  </p>

                  <button
                    type="button"
                    onClick={() => void retryProducts()}
                    className="mt-4 rounded-lg bg-brand-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-primary-hover"
                  >
                    Reintentar
                  </button>
                </div>
              ) : productsLoading ? (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {Array.from({ length: 6 }).map(
                    (_, index) => (
                      <article
                        key={index}
                        className="animate-pulse overflow-hidden rounded-xl border border-[#E4E7EC] bg-white"
                      >
                        <div className="aspect-[4/3] bg-[#F2F4F7]" />

                        <div className="p-4">
                          <div className="h-4 w-3/4 rounded bg-[#E4E7EC]" />
                          <div className="mt-2 h-3 w-1/2 rounded bg-[#E4E7EC]" />

                          <div className="mt-4 flex justify-between">
                            <div className="h-5 w-20 rounded bg-[#E4E7EC]" />
                            <div className="h-3 w-16 rounded bg-[#E4E7EC]" />
                          </div>
                        </div>
                      </article>
                    ),
                  )}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D0D5DD] bg-white p-10 text-center">
                  <p className="font-semibold text-[#344054]">
                    No hay resultados
                  </p>

                  <p className="mt-1 text-sm text-[#667085]">
                    {search.trim()
                      ? "Prueba con otra búsqueda."
                      : "No hay productos disponibles en el catálogo."}
                  </p>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredProducts.map((product) => {
                    const hasVariants =
                      product.variants.length > 0;

                    return (
                      <article
                        key={product.id}
                        className={`overflow-hidden rounded-xl border border-[#E4E7EC] bg-white transition-shadow ${
                          hasVariants
                            ? "cursor-pointer hover:shadow-md"
                            : "hover:shadow-sm"
                        }`}
                        onClick={() => {
                          if (hasVariants) {
                            setSelectedProduct(product);
                          } else if (product.available) {
                            handleAddToCart({
                              id: `${product.id}-simple`,
                              itemId: product.id,
                              variantId: null,
                              type: "PRODUCT",
                              name: product.name,
                              quantity: 1,
                              unitPrice: product.price,
                              subtotal: product.price,
                              stock: product.stock,
                              attributes: {},
                            });
                          }
                        }}
                      >
                        <div className="flex aspect-[4/3] items-center justify-center overflow-hidden bg-[#F2F4F7]">
                          {product.imageUrl ? (
                            <img
                              src={product.imageUrl}
                              alt={product.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="text-4xl">
                              🛒
                            </span>
                          )}
                        </div>

                        <div className="p-4">
                          <p className="truncate font-semibold text-[#344054]">
                            {product.name}
                          </p>

                          <p className="mt-1 text-xs text-[#667085]">
                            SKU: {product.sku || "Sin SKU"}
                          </p>

                          <div className="mt-3 flex items-center justify-between gap-3">
                            <span className="font-bold text-[#2F2F2F]">
                              ${product.price.toFixed(2)}
                            </span>

                            <span
                              className={
                                product.available
                                  ? "text-xs font-medium text-[#027A48]"
                                  : "text-xs font-medium text-[#B42318]"
                              }
                            >
                              {product.available
                                ? "Disponible"
                                : "Agotado"}
                            </span>
                          </div>

                          <p className="mt-1 text-xs text-[#667085]">
                            Stock: {product.stock}
                          </p>

                          {hasVariants && (
                            <p className="mt-3 text-xs font-medium text-brand-primary">
                              Seleccionar variante
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <ServiceSaleForm
              services={services}
              loading={servicesLoading}
              error={servicesError}
              onRetry={() => void loadPuntoVentaData()}
              onServicesChanged={loadPuntoVentaData}
              onAddToCart={handleAddToCart}
            />
          )}
        </section>

        <CurrentSale
          cart={cart}
          mobileOpen={mobileCartOpen}
          onCloseMobile={() => setMobileCartOpen(false)}
          onQuantityChange={handleQuantityChange}
          onRemove={handleRemoveFromCart}
          paymentMethod={paymentMethod}
          onPaymentMethodChange={handlePaymentMethodChange}
          checkoutError={checkoutError}
          checkoutLoading={checkoutLoading}
          onCheckout={() => void handleCheckout()}
          discountPercentage={discount?.type === "PERCENTAGE" ? discount.value : 0}
          onDiscountChange={(percentage) =>
            setDiscount(
              percentage > 0
                ? { type: "PERCENTAGE", value: percentage }
                : null,
            )
          }
          onCancel={handleCancelSale}
        />
      </div>

      {!mobileCartOpen && (
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="fixed bottom-5 right-5 z-20 rounded-full bg-brand-primary px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-brand-primary-hover lg:hidden"
        >
          Ver venta ({cart.length})
        </button>
      )}

      {selectedProduct && (
        <ProductVariantModal
          product={selectedProduct}
          open={selectedProduct !== null}
          onClose={() => setSelectedProduct(null)}
          onAddToCart={handleAddToCart}
        />
      )}
    </main>
  );
}


