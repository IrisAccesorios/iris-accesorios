import { normalizeBackendImageUrl } from "./content-http";
﻿import type {
  ContentService,
  CreateServiceData,
  ReorderServicesData,
  UpdateServiceData,
} from "@/features/contenido/types/service.types";

const SERVICES_API_URL = "/api/content/home/services";

function mapService(service: ContentService): ContentService {
  const rawUrl = service.image?.publicUrl ?? service.imageUrl;
  const imageUrl = rawUrl ? normalizeBackendImageUrl(rawUrl) : null;

  return {
    ...service,
    imageUrl,
  };
}

async function parseResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      body?.error?.message ??
      body?.message ??
      "No se pudo completar la operación.";

    throw new Error(message);
  }

  const data = body?.success === true && "data" in body ? body.data : body;

  return data as T;
}

export async function listServices(): Promise<ContentService[]> {
  const response = await fetch(SERVICES_API_URL, {
    method: "GET",
    cache: "no-store",
  });

  const data = await parseResponse<ContentService[]>(response);

  return data.map(mapService);
}

export async function createService(
  data: CreateServiceData,
  file?: File,
): Promise<ContentService> {
  const formData = new FormData();

  formData.append("title", data.title);
  formData.append("description", data.description);

  if (data.position !== undefined) {
    formData.append("position", String(data.position));
  }

  if (data.status) {
    formData.append("status", data.status);
  }

  if (file) {
    formData.append("image", file);
  }

  const response = await fetch(SERVICES_API_URL, {
    method: "POST",
    body: formData,
  });

  const result = await parseResponse<ContentService>(response);

  return mapService(result);
}

export async function updateService(
  id: string,
  data: UpdateServiceData,
  file?: File,
): Promise<ContentService> {
  const formData = new FormData();

  if (data.title !== undefined) {
    formData.append("title", data.title);
  }

  if (data.description !== undefined) {
    formData.append("description", data.description);
  }

  if (data.position !== undefined) {
    formData.append("position", String(data.position));
  }

  if (data.status !== undefined) {
    formData.append("status", data.status);
  }

  if (data.removeImage !== undefined) {
    formData.append("removeImage", String(data.removeImage));
  }

  if (file) {
    formData.append("image", file);
  }

  const response = await fetch(
    `${SERVICES_API_URL}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: formData,
    },
  );

  const result = await parseResponse<ContentService>(response);

  return mapService(result);
}

export async function deleteService(id: string): Promise<void> {
  const response = await fetch(
    `${SERVICES_API_URL}/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );

  await parseResponse<unknown>(response);
}

export async function reorderServices(
  data: ReorderServicesData,
): Promise<ContentService[]> {
  const response = await fetch(`${SERVICES_API_URL}/reorder`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  const result = await parseResponse<ContentService[]>(response);

  return result.map(mapService);
}
