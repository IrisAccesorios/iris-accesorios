"use client";

import { useEffect, useState } from "react";

import LegalDocumentRenderer from "@/components/content/LegalDocumentRenderer";
import PublicContentState from "@/components/content/PublicContentState";
import { getPublicPrivacy } from "@/services/content/public-content.service";
import type { PublicLegalDocument } from "@/types/content/public-content.types";
import LegalDocumentBack from "@/features/legal-acceptance/LegalDocumentBack";

type ContentStatus = "loading" | "ready" | "empty" | "error";

export default function PrivacyPolicyPage() {
  const [status, setStatus] =
    useState<ContentStatus>("loading");
  const [document, setDocument] =
    useState<PublicLegalDocument | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPrivacy() {
      setStatus("loading");
      setDocument(null);

      try {
        const publishedDocument = await getPublicPrivacy(
          controller.signal,
        );

        if (
          !publishedDocument ||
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

    void loadPrivacy();

    return () => controller.abort();
  }, [retryCount]);

  return (
    <>
      <PublicContentState
        status={status}
        emptyMessage="La Política de privacidad aún no ha sido publicada."
        errorMessage="No fue posible cargar la Política de privacidad en este momento."
        onRetry={() => setRetryCount((current) => current + 1)}
      >
        {document && (
          <LegalDocumentRenderer
            title="Políticas de privacidad"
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
