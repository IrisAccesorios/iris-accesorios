import { unwrapApiSuccess } from "@/lib/api-response";
import { ensureOk } from "./content-http";
import {
  isLogoPlacement,
  LOGO_PLACEMENTS,
  type ContentLogo,
  type LogoPlacement,
  type LogoPlacementConfig,
} from "@/features/contenido/types/logo.types";

const LOGO_API_URL = "/api/content/home/logo";

export class LogoApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = "LogoApiError";
  }
}

async function ensureLogoResponse(response: Response): Promise<void> {
  try {
    await ensureOk(response);
  } catch (error) {
    throw new LogoApiError(
      error instanceof Error ? error.message : "No fue posible consultar los logos.",
      response.status,
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function getLogo(signal?: AbortSignal): Promise<ContentLogo> {
  const response = await fetch(LOGO_API_URL, { method: "GET", cache: "no-store", signal });
  await ensureLogoResponse(response);
  return unwrapApiSuccess<ContentLogo>(await response.json());
}

export async function listLogoPlacements(signal?: AbortSignal): Promise<LogoPlacementConfig[]> {
  const response = await fetch(`${LOGO_API_URL}/placements`, { method: "GET", cache: "no-store", signal });
  await ensureLogoResponse(response);
  const data = unwrapApiSuccess<unknown>(await response.json());
  if (!Array.isArray(data)) throw new Error("La configuración de logos recibida no es válida.");

  const seen = new Set<LogoPlacement>();
  const placements = data.map((entry): LogoPlacementConfig => {
    if (
      !isRecord(entry) || !isLogoPlacement(entry.placement) ||
      typeof entry.configured !== "boolean" || seen.has(entry.placement) ||
      !(entry.fallbackFrom === null || entry.fallbackFrom === "local" || isLogoPlacement(entry.fallbackFrom)) ||
      (entry.logo != null && !isRecord(entry.logo))
    ) {
      throw new Error("La configuración de logos recibida no es válida.");
    }
    seen.add(entry.placement);
    if (isRecord(entry.logo) && entry.logo.image != null && !isRecord(entry.logo.image)) {
      throw new Error("Los datos de la imagen del logo no son válidos.");
    }
    return {
      placement: entry.placement,
      configured: entry.configured,
      fallbackFrom: entry.fallbackFrom,
      logo: entry.logo ? entry.logo as unknown as ContentLogo : null,
    };
  });
  if (!LOGO_PLACEMENTS.every((placement) => seen.has(placement))) {
    throw new Error("La configuración recibida no contiene las tres ubicaciones de logos.");
  }
  return placements;
}

export async function replaceLogo(placement: LogoPlacement, file: File): Promise<ContentLogo> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await fetch(`${LOGO_API_URL}/${placement}`, { method: "PATCH", body: formData });
  await ensureLogoResponse(response);
  return unwrapApiSuccess<ContentLogo>(await response.json());
}
