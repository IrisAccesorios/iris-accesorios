import type { BranchLocationOption } from "../types/branches.types";

type ApiRecord = Record<string, unknown>;

function isRecord(value: unknown): value is ApiRecord {
  return typeof value === "object" && value !== null;
}

function unwrapData(value: unknown): unknown {
  return isRecord(value) && "data" in value ? value.data : value;
}

function mapLocations(value: unknown): BranchLocationOption[] {
  const data = unwrapData(value);

  if (!Array.isArray(data)) {
    throw new Error("La respuesta de ubicaciones no tiene el formato esperado.");
  }

  return data.map((item) => {
    if (!isRecord(item)) {
      throw new Error("Se recibió una ubicación inválida.");
    }

    const id = Number(item.id);
    const name = item.name ?? item.nombre;

    if (!Number.isInteger(id) || id <= 0 || typeof name !== "string") {
      throw new Error("Los datos de una ubicación son inválidos.");
    }

    return {
      id,
      name,
      ...(typeof item.code === "string" ? { code: item.code } : {}),
    };
  });
}

async function getLocations(url: string): Promise<BranchLocationOption[]> {
  const response = await fetch(url, {
    method: "GET",
    cache: "no-store",
  });

  let body: unknown;

  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const message =
      isRecord(body) && typeof body.message === "string"
        ? body.message
        : "No se pudieron consultar las ubicaciones.";

    throw new Error(message);
  }

  return mapLocations(body);
}

export function listDepartments(): Promise<BranchLocationOption[]> {
  return getLocations("/api/locations/departments");
}

export function listDistricts(
  departmentId: number,
): Promise<BranchLocationOption[]> {
  if (!Number.isInteger(departmentId) || departmentId <= 0) {
    return Promise.reject(new Error("El departamento seleccionado no es válido."));
  }

  return getLocations(
    `/api/locations/departments/${departmentId}/districts`,
  );
}
