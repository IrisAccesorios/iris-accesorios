import { apiRequest } from "@/lib/api-client";
import { readAccessToken } from "@/lib/auth-session";
import { getPublicPrivacy, getPublicTerms } from "@/services/content/public-content.service";

export const LEGAL_DOCUMENTS = {
  TERMS: { label: "Términos y condiciones", href: "/terminos-condiciones", load: getPublicTerms },
  PRIVACY: { label: "Política de privacidad", href: "/politicas-privacidad", load: getPublicPrivacy },
};

export type LegalDocumentType = keyof typeof LEGAL_DOCUMENTS;
export type AcceptedLegalVersions = Partial<Record<LegalDocumentType, string>>;
export const LEGAL_DOCUMENT_TYPES: readonly LegalDocumentType[] = ["TERMS", "PRIVACY"];
export const LEGAL_ACCEPTANCE_REQUIRED_EVENT = "legal-acceptance-required";

export type LegalAcceptance = {
  type: LegalDocumentType;
  versionId: string;
  accepted: true;
};

export type PendingLegalDocument = {
  type: LegalDocumentType;
  currentVersionId: string;
  accepted: boolean;
};

function getLegalAuthHeaders(): HeadersInit {
  const accessToken = readAccessToken();
  if (!accessToken) throw new Error("Inicia sesión para consultar tus aceptaciones.");
  return { Authorization: `Bearer ${accessToken}` };
}

export async function getLegalAcceptanceStatus(signal?: AbortSignal) {
  const response = await apiRequest<{
    success: true;
    data: { requiresAcceptance: boolean; documents: PendingLegalDocument[] };
  }>("/ecommerce/auth/legal-acceptances", {
    headers: getLegalAuthHeaders(),
    cache: "no-store",
    signal,
  });

  return response.data;
}

export function submitLegalAcceptances(legalAcceptances: LegalAcceptance[]) {
  return apiRequest<{ success: true }, { legalAcceptances: LegalAcceptance[] }>(
    "/ecommerce/auth/legal-acceptances",
    { method: "POST", headers: getLegalAuthHeaders(), body: { legalAcceptances } },
  );
}
