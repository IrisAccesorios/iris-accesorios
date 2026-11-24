
import type {
  PuntoVentaProduct,
  PuntoVentaProductCategory,
  PuntoVentaProductVariant,
  PuntoVentaService,
  PosCheckoutRequest,
  PosCheckoutResult,
} from "../types/punto-venta.types";

const PRODUCTS_ENDPOINT = "/api/punto-venta/products?limit=100";
const SERVICES_ENDPOINT = "/api/punto-venta/services";
const CHECKOUT_ENDPOINT = "/api/punto-venta/checkout";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getRecord(payload: unknown): Record<string, unknown> {
  return isRecord(payload) ? payload : {};
}

function getString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : null;
}

function getNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);

    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

function getProductCollection(payload: unknown): readonly unknown[] {
  const root = getRecord(payload);

  if (Array.isArray(root.data)) {
    return root.data;
  }

  const data = getRecord(root.data);

  if (Array.isArray(data.items)) {
    return data.items;
  }

  if (Array.isArray(data.data)) {
    return data.data;
  }

  if (Array.isArray(root.items)) {
    return root.items;
  }

  return [];
}

function getResponseData(payload: unknown): Record<string, unknown> {
  const rootData = getRecord(getRecord(payload).data);
  const nestedData = getRecord(rootData.data);

  return Object.keys(nestedData).length > 0 ? nestedData : rootData;
}

function getErrorMessage(payload: unknown, fallback: string): string {
  const root = getRecord(payload);
  const error = getRecord(root.error);
  const message = root.message ?? error.message;

  if (Array.isArray(message)) {
    return message.filter((item): item is string => typeof item === "string").join(" ") || fallback;
  }

  return getString(message) ?? fallback;
}

export class PuntoVentaRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) {
    super(message);
    this.name = "PuntoVentaRequestError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    method: init?.method ?? "GET",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });

  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const body = getRecord(payload);
    const code = getString(getRecord(body.error).code) ?? getString(body.code);
    throw new PuntoVentaRequestError(
      getErrorMessage(payload, "No se pudo completar la operación de Punto de Venta."),
      response.status,
      code,
    );
  }

  if (
    isRecord(payload) &&
    payload.success === false
  ) {
    throw new Error(
      "No se pudo obtener la información de Punto de Venta.",
    );
  }

  return payload as T;
}

export function normalizeProduct(
  payload: unknown,
): PuntoVentaProduct {
  const value = getRecord(payload);

  const inventory = getRecord(value.inventory);

  const rawCategory = getRecord(value.category);
  const inventoryCategory = getRecord(inventory.category);

  const categorySource =
    Object.keys(rawCategory).length > 0
      ? rawCategory
      : inventoryCategory;

  const category: PuntoVentaProductCategory | null =
    Object.keys(categorySource).length > 0
      ? {
          id: String(categorySource.id ?? ""),
          name:
            getString(categorySource.name) ??
            getString(categorySource.nombre) ??
            "",
          slug:
            getString(categorySource.slug) ??
            "",
        }
      : null;

  const variantConfigs = Array.isArray(value.variants)
    ? value.variants
    : Array.isArray(value.variantConfigs)
      ? value.variantConfigs
      : [];

  const variants = variantConfigs.map((variant) =>
    normalizeProductVariant({
      ...getRecord(variant),
      productId: String(value.id ?? ""),
      price:
        getNumber(value.effectivePrice) ??
        getNumber(value.salePrice) ??
        0,
    }),
  );

  const firstSku = variantConfigs
    .map((variant) => getRecord(variant))
    .map((variant) => getString(variant.sku))
    .find((sku): sku is string => sku !== null);

  const images = Array.isArray(value.images)
    ? value.images
    : [];

  const firstImage =
    images.length > 0
      ? getRecord(images[0])
      : {};

  const variantStock = variantConfigs.reduce(
    (total, variant) => {
      const stock = getNumber(
        getRecord(variant).stock,
      );

      return total + (stock ?? 0);
    },
    0,
  );

  const stock =
    getNumber(value.stock) ??
    getNumber(value.stockTotal) ??
    getNumber(inventory.totalStock) ??
    getNumber(inventory.availableStock) ??
    getNumber(inventory.stock) ??
    variantStock;

  const price =
    getNumber(value.effectivePrice) ??
    getNumber(value.salePrice) ??
    getNumber(value.price) ??
    0;

  const name =
    getString(value.commercialName) ??
    getString(value.name) ??
    getString(inventory.productName) ??
    "Producto";

  const imageUrl =
    getString(value.imageUrl) ??
    getString(firstImage.imageUrl) ??
    getString(firstImage.url);

  const normalizedStock = Math.max(
    0,
    stock ?? 0,
  );

  return {
    id: String(value.id ?? ""),
    name,
    sku: firstSku ?? "",
    price,
    stock: normalizedStock,
    imageUrl,
    available: normalizedStock > 0,
    category,
    variants,
  };
}

export function normalizeProductVariant(
  payload: unknown,
): PuntoVentaProductVariant {
  const value = getRecord(payload);

  const rawAttributes = value.attributes;
  const attributes: Record<string, string> = {};

  if (isRecord(rawAttributes)) {
    for (const [key, attributeValue] of Object.entries(
      rawAttributes,
    )) {
      attributes[key] = String(attributeValue);
    }
  }

  const color = getString(value.color);
  const size = getString(value.size);

  return {
    id: String(
      value.inventoryDetailId ??
        value.id ??
        "",
    ),
    productId: String(
      value.productId ?? "",
    ),
    sku: String(
      value.sku ?? "",
    ),
    name:
      getString(value.name) ??
      [color, size]
        .filter(Boolean)
        .join(" / "),
    price: Number(
      value.price ?? 0,
    ),
    stock: Number(
      value.stock ?? 0,
    ),
    attributes: {
      ...attributes,
      ...(color ? { color } : {}),
      ...(size ? { size } : {}),
    },
  };
}

export function normalizeService(
  payload: unknown,
): PuntoVentaService {
  const value = getRecord(payload);
  const image = getRecord(value.image);

  return {
    id: String(value.id ?? ""),
    title:
      getString(value.name) ??
      getString(value.title) ??
      "",
    description: getString(value.description) ?? "",
    position: getNumber(value.position) ?? 0,
    imageUrl: getString(image.publicUrl),
    status: getString(value.status) === "INACTIVE" ? "INACTIVE" : "ACTIVE",
  };
}

export async function getPuntoVentaProducts(): Promise<
  readonly PuntoVentaProduct[]
> {
  const payload = await request<unknown>(
    PRODUCTS_ENDPOINT,
  );

  return getProductCollection(payload).map(
    normalizeProduct,
  );
}

export async function getPuntoVentaProductVariants(
  productId: string,
): Promise<readonly PuntoVentaProductVariant[]> {
  const payload = await request<unknown>(
    `/api/punto-venta/products/${encodeURIComponent(productId)}/variants`,
  );
  const data = getRecord(getRecord(payload).data);
  const price =
    getNumber(data.effectivePrice) ?? getNumber(data.salePrice) ?? 0;
  const variants = Array.isArray(data.variants) ? data.variants : [];

  return variants.map((variant) =>
    normalizeProductVariant({
      ...getRecord(variant),
      productId,
      price:
        getNumber(getRecord(variant).effectivePrice) ??
        getNumber(getRecord(variant).salePrice) ??
        price,
    }),
  );
}

export async function getPuntoVentaServices(): Promise<
  readonly PuntoVentaService[]
> {
  const payload = await request<unknown>(
    SERVICES_ENDPOINT,
  );

  return getProductCollection(payload).map(normalizeService);
}

export async function createPuntoVentaService(input: {
  readonly name: string;
  readonly description?: string;
}): Promise<PuntoVentaService> {
  const payload = await request<unknown>(SERVICES_ENDPOINT, {
    method: "POST",
    body: JSON.stringify({ ...input, status: "ACTIVE" }),
  });

  return normalizeService(getResponseData(payload));
}

export async function updatePuntoVentaService(
  serviceId: string,
  input: { readonly name: string; readonly description?: string },
): Promise<PuntoVentaService> {
  const payload = await request<unknown>(
    `${SERVICES_ENDPOINT}/${encodeURIComponent(serviceId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );

  return normalizeService(getResponseData(payload));
}

export async function deletePuntoVentaService(serviceId: string): Promise<void> {
  await request<unknown>(
    `${SERVICES_ENDPOINT}/${encodeURIComponent(serviceId)}`,
    { method: "DELETE" },
  );
}

export async function checkoutPuntoVenta(
  checkout: PosCheckoutRequest,
  { idempotencyKey = crypto.randomUUID(), signal }: { idempotencyKey?: string; signal?: AbortSignal } = {},
): Promise<PosCheckoutResult> {
  const payload = await request<unknown>(CHECKOUT_ENDPOINT, {
    method: "POST",
    signal,
    headers: {
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(checkout),
  });

  const data = getResponseData(payload);
  const id = getString(data.id);
  const totalAmount = getNumber(data.totalAmount);
  const amountReceived = getNumber(data.amountReceived);
  const change = getNumber(data.change);
  const status = getString(data.status);

  if (checkout.paymentMethod === "CASH" && (
    !id || status !== "COMPLETED" || totalAmount === null || totalAmount < 0 ||
    amountReceived === null || amountReceived <= 0 || change === null || change < 0
  )) {
    throw new Error("El servidor no confirmó el resultado de la venta.");
  }

  return {
    id: id ?? String(data.id ?? ""),
    saleNumber: String(data.saleNumber ?? ""),
    totalAmount: totalAmount ?? 0,
    amountReceived,
    change: change ?? 0,
    status: status ?? "COMPLETED",
  };
}
