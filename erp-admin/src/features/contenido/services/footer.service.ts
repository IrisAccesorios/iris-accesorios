import type {
  FooterAdminData,
  UpdateFooterPayload,
} from "@/features/contenido/types/footer.types";

const FOOTER_API_URL = "/api/content/home/footer";

/**
 * Consulta la configuración actual del Footer.
 */
export async function getFooter(): Promise<FooterAdminData> {
  const response = await fetch(FOOTER_API_URL, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result?.error?.message ||
        "No se pudo consultar la configuración del Footer",
    );
  }

  return result.data;
}

/**
 * Actualiza parcialmente la configuración del Footer.
 *
 * Solo se envían los campos que realmente cambiaron.
 */
export async function updateFooter(
  payload: UpdateFooterPayload,
): Promise<FooterAdminData> {
  const response = await fetch(FOOTER_API_URL, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json();

  if (!response.ok || !result.success) {
    throw new Error(
      result?.error?.message ||
        "No se pudo actualizar la configuración del Footer",
    );
  }

  return result.data;
}