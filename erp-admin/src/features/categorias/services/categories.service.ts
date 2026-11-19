import { readJson } from "@/lib/http/read-json";

export interface PurchaseCategory {
  id: number;
  name: string;
  description: string | null;
}

type BackendCategory = {
  id: number;
  nombre: string;
  descripcion: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unwrapData(value: unknown): unknown {
  return isRecord(value) && "data" in value ? value.data : value;
}

function isBackendCategory(value: unknown): value is BackendCategory {
  return (
    isRecord(value) &&
    Number.isInteger(value.id) &&
    Number(value.id) > 0 &&
    typeof value.nombre === "string" &&
    (value.descripcion === null || typeof value.descripcion === "string")
  );
}



function getErrorMessage(body: unknown): string {
  if (isRecord(body) && typeof body.message === "string") {
    return body.message;
  }

  return "No fue posible completar la operación con la categoría.";
}

function mapCategory(value: BackendCategory): PurchaseCategory {
  return {
    id: value.id,
    name: value.nombre,
    description: value.descripcion,
  };
}

export async function getPurchaseCategories(
  signal?: AbortSignal,
): Promise<PurchaseCategory[]> {
  const response = await fetch("/api/categories", {
    method: "GET",
    cache: "no-store",
    signal,
  });
  const body = await readJson(response);

  if (!response.ok) {
    throw new Error(getErrorMessage(body));
  }

  const data = unwrapData(body);

  if (!Array.isArray(data) || !data.every(isBackendCategory)) {
    throw new Error("La respuesta de categorías no tiene el formato esperado.");
  }

  return data.map(mapCategory);
}

async function categoryMutation(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  payload?: { nombre: string },
): Promise<PurchaseCategory | null> {
  const response = await fetch(url, {
    method,
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const body = await readJson(response);

  if (!response.ok) {
    if (response.status === 409 && method === "DELETE") {
      throw new Error(
        "No puedes eliminar esta categoría porque tiene productos o inventarios asociados.",
      );
    }

    throw new Error(getErrorMessage(body));
  }

  if (method === "DELETE") return null;

  const data = unwrapData(body);
  if (!isBackendCategory(data)) {
    throw new Error("La respuesta de la categoría no tiene el formato esperado.");
  }

  return mapCategory(data);
}

export function createPurchaseCategory(nombre: string) {
  return categoryMutation("/api/categories", "POST", { nombre });
}

export function updatePurchaseCategory(id: number, nombre: string) {
  return categoryMutation(`/api/categories/${id}`, "PATCH", { nombre });
}

export function deletePurchaseCategory(id: number) {
  return categoryMutation(`/api/categories/${id}`, "DELETE");
}
