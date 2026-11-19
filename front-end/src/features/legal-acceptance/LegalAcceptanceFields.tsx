"use client";

import Link from "next/link";
import { LEGAL_DOCUMENTS } from "./legal-acceptance";
import type { useLegalAcceptances } from "./useLegalAcceptances";

export default function LegalAcceptanceFields({
  legal,
  disabled = false,
}: {
  legal: ReturnType<typeof useLegalAcceptances>;
  disabled?: boolean;
}) {
  if (legal.loading) return <p role="status" className="text-sm">Cargando documentos legales…</p>;

  if (legal.error) {
    return (
      <div className="space-y-2 text-sm">
        <p role="alert">No se pudieron cargar los documentos legales.</p>
        <button type="button" onClick={legal.reload} className="text-brand-primary underline">
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <fieldset disabled={disabled} aria-label="Aceptaciones legales" className="space-y-3 text-sm">
      {legal.documents.map(({ type, document }) => {
        const { href, label } = LEGAL_DOCUMENTS[type];
        const prefix = type === "TERMS" ? "Acepto los" : "Acepto la";

        return (
          <div key={type} className="flex items-start gap-2">
            <input
              type="checkbox"
              aria-label={`${prefix} ${label}`}
              checked={legal.accepted[type] === document.versionId}
              onChange={(event) => legal.change(type, document.versionId, event.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-brand-primary"
            />
            <span>
              {prefix}{" "}
              <Link
                href={href}
                target="_blank"
                rel="noopener"
                className="text-brand-primary underline"
              >
                {label}
                <span className="sr-only"> (abre en otra pestaña)</span>
              </Link>
            </span>
          </div>
        );
      })}
    </fieldset>
  );
}
