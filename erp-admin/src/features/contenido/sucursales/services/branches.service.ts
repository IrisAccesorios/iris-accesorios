
import type {
  Branch,
  BranchFormValues,
} from "../types/branches.types";

const BRANCHES_API_URL = "/api/admin/branches";

interface ApiRecord {
  [key: string]: unknown;
}

function isRecord(value: unknown): value is ApiRecord {
  return typeof value === "object" && value !== null;
}

function unwrapData(value: unknown): unknown {
  return isRecord(value) && "data" in value ? value.data : value;
}

async function readResponse(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function getErrorMessage(body: unknown, status: number): string {
  if (isRecord(body) && isRecord(body.error) && typeof body.error.message === "string") {
    return body.error.message;
  }

  if (isRecord(body) && typeof body.message === "string") {
    return body.message;
  }

  if (isRecord(body) && typeof body.error === "string") {
    return body.error;
  }

  return `No fue posible completar la operación con la sucursal (HTTP ${status}).`;
}

function isBranch(value: unknown): value is Branch {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.code === "string" &&
    typeof value.name === "string" &&
    typeof value.isActive === "boolean" &&
    typeof value.allowsPickup === "boolean"
  );
}

async function requestBranch(
  url: string,
  method: "GET" | "POST" | "PATCH",
  payload?: BranchFormValues,
): Promise<Branch> {
  const response = await fetch(url, {
    method,
    headers: payload
      ? { "Content-Type": "application/json" }
      : undefined,
    body: payload
  ? JSON.stringify({
      name: payload.name.trim(),
      departmentId: Number(payload.departmentId),
      districtId: Number(payload.districtId),
      address: payload.address.trim(),
      phone: payload.phone.trim() || null,
      allowsPickup: payload.allowsPickup,
      ...(method === "POST" ? { code: payload.code.trim(), isActive: true } : {}),
    })
  : undefined,
    cache: "no-store",
  });

  const body = await readResponse(response);

  if (!response.ok) {
    throw new Error(getErrorMessage(body, response.status));
  }

  const data = unwrapData(body);

  if (!isBranch(data)) {
    throw new Error(
      "La respuesta de la sucursal no tiene el formato esperado.",
    );
  }

  return data;
}

export async function listBranches(): Promise<Branch[]> {
  const response = await fetch(BRANCHES_API_URL, {
    method: "GET",
    cache: "no-store",
  });

  const body = await readResponse(response);

  if (!response.ok) {
    throw new Error(getErrorMessage(body, response.status));
  }

  const data = unwrapData(body);

  if (!Array.isArray(data) || !data.every(isBranch)) {
    throw new Error(
      "La respuesta de sucursales no tiene el formato esperado.",
    );
  }

  return data;
}

export function getBranch(id: string): Promise<Branch> {
  return requestBranch(
    `${BRANCHES_API_URL}/${encodeURIComponent(id)}`,
    "GET",
  );
}

export function createBranch(
  values: BranchFormValues,
): Promise<Branch> {
  return requestBranch(BRANCHES_API_URL, "POST", values);
}

export function updateBranch(
  id: string,
  values: BranchFormValues,
): Promise<Branch> {
  return requestBranch(
    `${BRANCHES_API_URL}/${encodeURIComponent(id)}`,
    "PATCH",
    values,
  );
}


export type BranchStatusUpdate = Partial<
  Pick<Branch, "allowsPickup" | "isActive">
>;

export async function updateBranchStatus(
  id: string,
  changes: BranchStatusUpdate,
): Promise<Branch> {
  const response = await fetch(
    `${BRANCHES_API_URL}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
      cache: "no-store",
    },
  );

  const body = await readResponse(response);

  if (!response.ok) {
    throw new Error(getErrorMessage(body, response.status));
  }

  const data = unwrapData(body);

  if (!isBranch(data)) {
    throw new Error(
      "La respuesta de actualización de la sucursal no tiene el formato esperado.",
    );
  }

  return data;
}
