"use client";

import { useEffect, useMemo, useState } from "react";
import { ApiRequestError } from "@/lib/api-client";
import LegalAcceptanceFields from "./LegalAcceptanceFields";
import {
  getLegalAcceptanceStatus,
  LEGAL_ACCEPTANCE_REQUIRED_EVENT,
  submitLegalAcceptances,
  type PendingLegalDocument,
  type AcceptedLegalVersions,
} from "./legal-acceptance";
import type { LegalReturn } from "./legal-navigation";
import { useLegalAcceptances } from "./useLegalAcceptances";

type LegalNavigation = {
  origin?: LegalReturn;
  onOpenDocument?: (accepted: AcceptedLegalVersions) => void;
  initialAccepted?: AcceptedLegalVersions;
};

export default function LegalReacceptance(navigation: LegalNavigation) {
  const [documents, setDocuments] = useState<PendingLegalDocument[]>([]);
  const [revision, setRevision] = useState(0);
  const [loadedRevision, setLoadedRevision] = useState<number | null>(null);
  const [statusError, setStatusError] = useState(false);

  function refresh() {
    setRevision((value) => value + 1);
  }

  useEffect(() => {
    window.addEventListener(LEGAL_ACCEPTANCE_REQUIRED_EVENT, refresh);
    return () => window.removeEventListener(LEGAL_ACCEPTANCE_REQUIRED_EVENT, refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    getLegalAcceptanceStatus(controller.signal).then((status) => {
      if (controller.signal.aborted) return;
      setDocuments(status.requiresAcceptance ? status.documents : []);
      setStatusError(false);
      setLoadedRevision(revision);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setStatusError(true);
      setLoadedRevision(revision);
    });

    return () => controller.abort();
  }, [revision]);

  if (loadedRevision !== revision) return null;

  if (statusError) {
    return (
      <p role="status" className="mx-auto my-4 max-w-3xl px-4 text-sm">
        No se pudo consultar el estado de tus aceptaciones legales.{" "}
        <button type="button" onClick={refresh} className="text-brand-primary underline">Reintentar</button>
      </p>
    );
  }

  const pending = documents.filter(({ accepted }) => !accepted);
  if (pending.length === 0) return null;

  return (
    <PendingAcceptances
      key={revision}
      pending={pending}
      previouslyAccepted={documents.filter(({ accepted }) => accepted)}
      onRefresh={refresh}
      {...navigation}
    />
  );
}

function PendingAcceptances({
  pending,
  previouslyAccepted,
  onRefresh,
  origin,
  onOpenDocument,
  initialAccepted,
}: LegalNavigation & {
  pending: PendingLegalDocument[];
  previouslyAccepted: PendingLegalDocument[];
  onRefresh: () => void;
}) {
  const types = useMemo(() => pending.map(({ type }) => type), [pending]);
  const legal = useLegalAcceptances(types, true, initialAccepted);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const versionsChanged = legal.documents.some(({ type, document }) =>
    pending.find((item) => item.type === type)?.currentVersionId !== document.versionId,
  );

  async function confirm() {
    if (!legal.ready || versionsChanged || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitLegalAcceptances([
        ...previouslyAccepted.map(({ type, currentVersionId }) => ({ type, versionId: currentVersionId, accepted: true as const })),
        ...legal.acceptances,
      ]);
      onRefresh();
    } catch (requestError) {
      if (requestError instanceof ApiRequestError && requestError.code === "LEGAL_DOCUMENT_VERSION_CHANGED") {
        onRefresh();
        return;
      }
      if (requestError instanceof ApiRequestError && requestError.code === "LEGAL_ACCEPTANCE_REQUIRED") {
        setError("No se pudo guardar la aceptación de los documentos pendientes en este momento.");
        return;
      }
      setError("No se pudo registrar la aceptación. Intenta nuevamente.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="legal-reacceptance-title" className="mx-auto my-4 max-w-3xl space-y-3 rounded-lg border border-brand-border bg-brand-surface p-4">
      <h2 id="legal-reacceptance-title" className="font-semibold">Actualización de documentos legales</h2>
      <p className="text-sm">Revisa y acepta los documentos pendientes para poder finalizar tus compras.</p>
      <LegalAcceptanceFields
        legal={legal}
        disabled={submitting || versionsChanged}
        origin={origin}
        onOpenDocument={() => onOpenDocument?.(legal.accepted)}
      />
      {versionsChanged && (
        <p role="status" className="text-sm">
          Los documentos cambiaron.{" "}
          <button type="button" onClick={onRefresh} className="text-brand-primary underline">Cargar versiones vigentes</button>
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button
        type="button"
        disabled={!legal.ready || versionsChanged || submitting}
        onClick={() => void confirm()}
        className="rounded-md bg-brand-primary px-4 py-2 text-sm text-brand-text-claro hover:bg-brand-primary-hover disabled:opacity-50"
      >
        {submitting ? "Guardando…" : "Confirmar aceptación"}
      </button>
    </section>
  );
}
