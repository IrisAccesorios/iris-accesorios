"use client";

import { useEffect, useState } from "react";

import LegalDocumentRenderer from "@/components/content/LegalDocumentRenderer";
import PublicContentState from "@/components/content/PublicContentState";
import { getPublicTerms } from "@/services/content/public-content.service";
import type { PublicLegalDocument } from "@/types/content/public-content.types";
import LegalDocumentBack from "@/features/legal-acceptance/LegalDocumentBack";

type ContentStatus = "loading" | "ready" | "empty" | "error";

export default function TermsAndConditionsPage() {
  const [status, setStatus] =
    useState<ContentStatus>("loading");
  const [document, setDocument] =
    useState<PublicLegalDocument | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadTerms() {
      setStatus("loading");
      setDocument(null);

      try {
        const publishedDocument = await getPublicTerms(
          controller.signal,
        );

        if (
          !publishedDocument ||
          !publishedDocument.title.trim() ||
          publishedDocument.sections.length === 0
        ) {
          setStatus("empty");
          return;
        }

        setDocument(publishedDocument);
        setStatus("ready");
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setStatus("error");
      }
    }

    void loadTerms();

    return () => controller.abort();
  }, [retryCount]);

  return (
    <>
      <PublicContentState
        status={status}
        emptyMessage="Los Términos y condiciones aún no han sido publicados."
        errorMessage="No fue posible cargar los Términos y condiciones en este momento."
        onRetry={() => setRetryCount((current) => current + 1)}
      >
        {document && (
          <LegalDocumentRenderer
            title={document.title}
            sections={document.sections}
            publishedAt={document.publishedAt}
            footer={<LegalDocumentBack />}
          />
        )}
      </PublicContentState>
      {!document && <div className="mx-auto max-w-[900px] px-4 pb-8"><LegalDocumentBack /></div>}
    </>
  );
}
