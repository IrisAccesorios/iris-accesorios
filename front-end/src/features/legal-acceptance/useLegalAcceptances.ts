"use client";

import { useEffect, useState } from "react";
import type { PublicLegalDocument } from "@/types/content/public-content.types";
import {
  LEGAL_DOCUMENTS,
  type AcceptedLegalVersions,
  type LegalAcceptance,
  type LegalDocumentType,
} from "./legal-acceptance";

type DocumentEntry = {
  type: LegalDocumentType;
  document: PublicLegalDocument & { versionId: string };
};

export function useLegalAcceptances(
  types: readonly LegalDocumentType[],
  enabled: boolean,
  initialAccepted?: AcceptedLegalVersions,
) {
  const [documents, setDocuments] = useState<DocumentEntry[]>([]);
  const [accepted, setAccepted] = useState<AcceptedLegalVersions>(initialAccepted ?? {});
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; error: boolean } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();

    async function load() {
      try {
        const entries = await Promise.all(types.map(async (type) => {
          const document = await LEGAL_DOCUMENTS[type].load(controller.signal, true);
          if (!document?.versionId) throw new Error("Documento sin versión publicada");
          return { type, document: { ...document, versionId: document.versionId } };
        }));
        if (controller.signal.aborted) return;
        setDocuments(entries);
        setResult({ attempt, error: false });
      } catch {
        if (controller.signal.aborted) return;
        setDocuments([]);
        setResult({ attempt, error: true });
      }
    }

    void load();
    return () => controller.abort();
  }, [attempt, enabled, types]);

  const loading = enabled && result?.attempt !== attempt;
  const error = !loading && result?.error === true;
  const acceptances: LegalAcceptance[] = documents
    .filter(({ type, document }) => accepted[type] === document.versionId)
    .map(({ type, document }) => ({ type, versionId: document.versionId, accepted: true }));

  return {
    documents,
    accepted,
    acceptances,
    ready: enabled && !loading && !error && acceptances.length === types.length,
    loading,
    error,
    change(type: LegalDocumentType, versionId: string, checked: boolean) {
      setAccepted((previous) => ({ ...previous, [type]: checked ? versionId : undefined }));
    },
    reload() {
      setAttempt((previous) => previous + 1);
    },
  };
}
