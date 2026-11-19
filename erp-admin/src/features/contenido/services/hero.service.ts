import { MAX_PROXY_UPLOAD_BYTES } from "@/lib/upload-limits";
import { ensureOk, normalizeBackendImageUrl } from "./content-http";
﻿import { unwrapApiSuccess } from "@/lib/api-response";
import type {
  CreateHeroBannerData,
  HeroBanner,
  ReorderHeroBannersData,
  UpdateHeroBannerData,
} from "@/features/contenido/types/hero.types";

const HERO_API_URL = "/api/content/home/hero-banners";



function normalizeHeroBanner(banner: HeroBanner): HeroBanner {
  return {
    ...banner,
    desktopImageUrl: normalizeBackendImageUrl(banner.desktopImageUrl ?? banner.image?.publicUrl ?? ""),
    mobileImageUrl: normalizeBackendImageUrl(banner.mobileImageUrl ?? ""),
    mobileImage: banner.mobileImage
      ? { ...banner.mobileImage, publicUrl: normalizeBackendImageUrl(banner.mobileImage.publicUrl) }
      : null,
    image: banner.image
      ? {
          ...banner.image,
          publicUrl: normalizeBackendImageUrl(banner.image.publicUrl),
        }
      : null,
  };
}





export async function listHeroBanners(
  signal?: AbortSignal,
): Promise<HeroBanner[]> {
  const response = await fetch(HERO_API_URL, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  await ensureOk(response);

  const body = await response.json();
  const data = unwrapApiSuccess<HeroBanner[]>(body);

  return data.map(normalizeHeroBanner);
}

export async function getHeroBannerById(
  id: string,
  signal?: AbortSignal,
): Promise<HeroBanner> {
  const response = await fetch(
    `${HERO_API_URL}/${encodeURIComponent(id)}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  await ensureOk(response);

  const body = await response.json();
  const data = unwrapApiSuccess<HeroBanner>(body);

  return normalizeHeroBanner(data);
}

export async function createHeroBanner(
  data: CreateHeroBannerData,
  file: File,
  mobileFile: File,
): Promise<HeroBanner> {
  if ((file?.size ?? 0) + (mobileFile?.size ?? 0) > MAX_PROXY_UPLOAD_BYTES) {
    throw new Error("Las dos imágenes del banner no pueden superar 4 MiB en total.");
  }

  const formData = new FormData();

  formData.append("file", file);
  formData.append("mobileFile", mobileFile);

  if (data.imageAssetId) {
    formData.append("imageAssetId", data.imageAssetId);
  }

  if (data.link !== undefined) {
    formData.append("link", data.link);
  }

  if (data.position !== undefined) {
    formData.append("position", String(data.position));
  }

  if (data.isActive !== undefined) {
    formData.append("isActive", String(data.isActive));
  }

  const response = await fetch(HERO_API_URL, {
    method: "POST",
    body: formData,
  });

  await ensureOk(response);

  const body = await response.json();
  const result = unwrapApiSuccess<HeroBanner>(body);

  return normalizeHeroBanner(result);
}

export async function updateHeroBanner(
  id: string,
  data: UpdateHeroBannerData,
  file?: File,
  mobileFile?: File,
): Promise<HeroBanner> {
  if ((file?.size ?? 0) + (mobileFile?.size ?? 0) > MAX_PROXY_UPLOAD_BYTES) {
    throw new Error("Las dos imágenes del banner no pueden superar 4 MiB en total.");
  }

  const formData = new FormData();

  if (file) {
    formData.append("file", file);
  }

  if (mobileFile) {
    formData.append("mobileFile", mobileFile);
  }

  if (data.imageAssetId) {
    formData.append("imageAssetId", data.imageAssetId);
  }

  if (data.link !== undefined) {
    formData.append("link", data.link);
  }

  if (data.position !== undefined) {
    formData.append("position", String(data.position));
  }

  if (data.isActive !== undefined) {
    formData.append("isActive", String(data.isActive));
  }

  const response = await fetch(
    `${HERO_API_URL}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: formData,
    },
  );

  await ensureOk(response);

  const body = await response.json();
  const result = unwrapApiSuccess<HeroBanner>(body);

  return normalizeHeroBanner(result);
}

export async function deleteHeroBanner(
  id: string,
): Promise<HeroBanner> {
  const response = await fetch(
    `${HERO_API_URL}/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );

  await ensureOk(response);

  const body = await response.json();
  return unwrapApiSuccess<HeroBanner>(body);
}

export async function reorderHeroBanners(
  data: ReorderHeroBannersData,
): Promise<HeroBanner[]> {
  const response = await fetch(`${HERO_API_URL}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  await ensureOk(response);

  const body = await response.json();
  const result = unwrapApiSuccess<HeroBanner[]>(body);

  return result.map(normalizeHeroBanner);
}