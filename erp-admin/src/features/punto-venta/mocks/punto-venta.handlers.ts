import { http, HttpResponse } from "msw";

import type { RequestHandler } from "msw";

const mockVariantProduct = {
  id: "mock-product-variants-001",
  commercialName: "Camiseta Premium",
  name: "Camiseta Premium",
  price: 24.99,
  salePrice: 24.99,
  category: {
    id: "mock-category-001",
    name: "Camisas",
    slug: "camisas",
  },
  images: [],
  variantConfigs: [
    {
      id: "variant-black-s",
      sku: "CAM-PREM-BLK-S",
      name: "Negro / S",
      price: 24.99,
      stock: 8,
      attributes: {
        color: "Negro",
        size: "S",
      },
    },
    {
      id: "variant-black-m",
      sku: "CAM-PREM-BLK-M",
      name: "Negro / M",
      price: 24.99,
      stock: 10,
      attributes: {
        color: "Negro",
        size: "M",
      },
    },
    {
      id: "variant-black-l",
      sku: "CAM-PREM-BLK-L",
      name: "Negro / L",
      price: 24.99,
      stock: 6,
      attributes: {
        color: "Negro",
        size: "L",
      },
    },
    {
      id: "variant-white-s",
      sku: "CAM-PREM-WHT-S",
      name: "Blanco / S",
      price: 24.99,
      stock: 5,
      attributes: {
        color: "Blanco",
        size: "S",
      },
    },
    {
      id: "variant-white-m",
      sku: "CAM-PREM-WHT-M",
      name: "Blanco / M",
      price: 24.99,
      stock: 7,
      attributes: {
        color: "Blanco",
        size: "M",
      },
    },
    {
      id: "variant-white-l",
      sku: "CAM-PREM-WHT-L",
      name: "Blanco / L",
      price: 24.99,
      stock: 4,
      attributes: {
        color: "Blanco",
        size: "L",
      },
    },
  ],
};

export const puntoVentaHandlers: RequestHandler[] = [
  http.get("/api/punto-venta/products", () => {
    return HttpResponse.json<Record<string, unknown>>({
      success: true,
      data: [mockVariantProduct],
    });
  }) as RequestHandler,

  http.get("/api/punto-venta/products/:productId/variants", () => {
    return HttpResponse.json<Record<string, unknown>>({
      data: {
        productId: mockVariantProduct.id,
        commercialName: mockVariantProduct.commercialName,
        salePrice: mockVariantProduct.salePrice,
        effectivePrice: mockVariantProduct.salePrice,
        totalStock: 40,
        variants: mockVariantProduct.variantConfigs.map((variant) => ({
          ...variant,
          inventoryDetailId: variant.id,
          size: variant.attributes.size,
          color: variant.attributes.color,
          effectivePrice: variant.price,
          salePrice: variant.price,
          available: variant.stock > 0,
        })),
      },
    });
  }) as RequestHandler,

  http.get("/api/punto-venta/services", () => {
    return HttpResponse.json<Record<string, unknown>>({
      success: true,
      data: [
        {
          id: "mock-service-001",
          name: "M3 GTR",
          price: 25,
          description: "Servicio de prueba para el punto de venta.",
          position: 1,
          image: {
            publicUrl: null,
            widthPx: null,
            heightPx: null,
            alt: "M3 GTR",
          },
        },
      ],
    });
  }) as RequestHandler,

  http.post("/api/punto-venta/checkout", () => {
    return HttpResponse.json<Record<string, unknown>>(
      {
        data: {
          id: "mock-sale-001",
          saleNumber: "SALE-MOCK-001",
          totalAmount: 24.99,
          change: 0,
          status: "COMPLETED",
        },
      },
      { status: 201 },
    );
  }) as RequestHandler,
];
