"use client";

import { useState } from "react";
import HistoricalLegalDocumentModal from "@/features/contenido/components/HistoricalLegalDocumentModal";

export interface LegalAcceptanceRecord {
  id?: string;
  documentType?: "TERMS" | "PRIVACY";
  type?: "TERMS" | "PRIVACY";
  versionId: string;
  acceptedAt?: string | null;
  isCurrent?: boolean;
  publishedAt?: string | null;
  historicalContentAvailable?: boolean;
}

const dateFormatter = new Intl.DateTimeFormat("es-SV", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/El_Salvador",
});

function formatDate(value?: string | null) {
  if (!value) return "Fecha no disponible";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Fecha no disponible" : dateFormatter.format(date);
}

export default function LegalAcceptanceHistory({
  records,
}: {
  records?: readonly LegalAcceptanceRecord[];
}) {
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null);
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-gray-950">Aceptaciones legales</h2>
      {records?.length ? (
        <ul className="mt-3 divide-y divide-gray-200 text-sm">
          {records.map((record) => {
            const type = record.documentType ?? record.type;
            return (
              <li key={record.id ?? `${type}:${record.versionId}`} className="space-y-1 py-3">
                <p className="font-medium">{type === "TERMS" ? "Términos y condiciones" : "Política de privacidad"}</p>
                <p className="break-all text-gray-600">Versión {record.versionId}</p>
                {record.publishedAt && <p className="text-gray-600">Publicado el {formatDate(record.publishedAt)}</p>}
                <p className="text-gray-600">Aceptado el {formatDate(record.acceptedAt)}</p>
                {record.historicalContentAvailable === false ? (
                  <p className="text-gray-500">Documento histórico no disponible</p>
                ) : (
                  <button
                    type="button"
                    className="min-h-10 text-brand-primary underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                    onClick={() => setSelectedVersion(record.versionId)}
                    aria-label={`Ver documento aceptado: ${type === "TERMS" ? "Términos y condiciones" : "Política de privacidad"}`}
                  >
                    Ver documento aceptado
                  </button>
                )}
                {typeof record.isCurrent === "boolean" && (
                  <p className="text-gray-600">{record.isCurrent ? "Versión vigente" : "Versión anterior"}</p>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-gray-600">
          {records ? "No hay aceptaciones registradas." : "El historial de aceptaciones no está disponible."}
        </p>
      )}
      {selectedVersion && (
        <HistoricalLegalDocumentModal key={selectedVersion} versionId={selectedVersion} onClose={() => setSelectedVersion(null)} />
      )}
    </section>
  );
}
