"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import {
  getHistoricalLegalDocument,
  type HistoricalLegalDocument,
} from "../services/legal-history.service";

export default function HistoricalLegalDocumentModal({
  versionId,
  onClose,
}: {
  versionId: string;
  onClose: () => void;
}) {
  const [document, setDocument] = useState<HistoricalLegalDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getHistoricalLegalDocument(versionId, controller.signal).then((result) => {
      if (!controller.signal.aborted) setDocument(result);
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) {
        setError(requestError instanceof Error ? requestError.message : "No se pudo cargar el documento.");
      }
    });
    return () => controller.abort();
  }, [versionId, attempt]);

  return (
    <Modal isOpen onClose={onClose} title={document?.title || "Documento aceptado"} size="2xl">
      {error ? (
        <div className="space-y-3">
          <p role="alert">{error}</p>
          <button type="button" className="text-brand-primary underline" onClick={() => {
            setError(null);
            setAttempt((value) => value + 1);
          }}>Reintentar</button>
        </div>
      ) : document ? (
        <article className="space-y-5 break-words text-sm leading-relaxed text-gray-700">
          <p className="break-all text-xs text-gray-500">Versión {document.versionId}</p>
          {[...document.sections].sort((a, b) => a.order - b.order).map((section, index) => (
            <section key={index} className="space-y-3">
              <h3 className="font-semibold text-gray-950">{section.heading}</h3>
              {section.blocks.map((block, blockIndex) => {
                if (block.type === "PARAGRAPH") return <p key={blockIndex} className="whitespace-pre-wrap">{block.text}</p>;
                const List = block.type === "NUMBERED_LIST" ? "ol" : "ul";
                return (
                  <List key={blockIndex} className={`space-y-1 pl-5 ${block.type === "NUMBERED_LIST" ? "list-decimal" : "list-disc"}`}>
                    {block.items.map((item, itemIndex) => <li key={itemIndex} className="whitespace-pre-wrap">{item}</li>)}
                  </List>
                );
              })}
            </section>
          ))}
        </article>
      ) : <p role="status">Cargando documento aceptado…</p>}
    </Modal>
  );
}
