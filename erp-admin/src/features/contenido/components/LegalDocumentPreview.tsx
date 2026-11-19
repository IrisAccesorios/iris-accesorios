import type { LegalDocument } from "../model/legal-document";
import { useRef, useState } from "react";
import { usePreviewDialog } from "../hooks/usePreviewDialog";

interface LegalDocumentPreviewProps {
  document: LegalDocument;
  fallbackTitle: string;
  variant: "terms" | "privacy";
  hasChanges: boolean;
  onBack: () => void;
}

export default function LegalDocumentPreview({
  document,
  fallbackTitle,
  variant,
  hasChanges,
  onBack,
}: LegalDocumentPreviewProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  usePreviewDialog(dialogRef, onBack);
  const [hasAccepted, setHasAccepted] = useState(false);
  const [feedback, setFeedback] = useState("");

  function returnToEditor() {
    setHasAccepted(false);
    setFeedback("");
    onBack();
  }

  const isPrivacy = variant === "privacy";
  const titleId = isPrivacy ? "privacy-preview-title" : "terms-preview-title";

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="fixed inset-x-0 bottom-0 top-16 z-20 overflow-y-auto bg-white sm:top-20"
    >
      <div
        className={[
          "mx-auto w-full px-4 pb-10 pt-10 sm:px-8 sm:pt-16",
          isPrivacy
            ? "max-w-[1544px] lg:max-w-[1250px] lg:pl-0 lg:pr-8 lg:pt-[88px]"
            : "max-w-[1544px] lg:pt-28",
        ].join(" ")}
      >
        <div className="mb-6 flex flex-wrap items-center justify-end gap-4 sm:gap-8">
          {hasChanges && (
            <p role="status" className="mr-auto text-sm text-[#606060]">
              Cambios sin guardar
            </p>
          )}
          <button
            type="button"
            onClick={returnToEditor}
            className="inline-flex min-h-12 min-w-32 items-center justify-center rounded bg-brand-primary px-6 text-base font-medium text-white transition hover:bg-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:text-lg"
          >
            Volver
          </button>
        </div>

        <main
          aria-labelledby={titleId}
          className={[
            "flex min-h-[460px] flex-col bg-[#F7F7F8] text-[#171717] sm:min-h-[650px]",
            isPrivacy
              ? "px-5 py-8 sm:px-10 sm:py-10 lg:min-h-[max(760px,calc(100vh-346px))] lg:px-[68px] lg:pb-16 lg:pt-7"
              : "px-5 py-10 sm:px-10 sm:py-14 lg:min-h-[760px] lg:px-14 lg:pb-[46px] lg:pt-[72px]",
          ].join(" ")}
        >
          <h1
            id={titleId}
            data-preview-title
            tabIndex={-1}
            className={[
              "break-words leading-tight",
              isPrivacy
                ? "text-[28px] font-semibold sm:text-[30px] lg:text-[32px]"
                : "text-2xl font-semibold uppercase sm:text-[32px] lg:text-[40px]",
            ].join(" ")}
          >
            {document.title || fallbackTitle}
          </h1>

          <div
            className={[
              "flex-1 break-words",
              isPrivacy
                ? "mt-12 space-y-6 text-base leading-relaxed sm:mt-16 sm:text-lg lg:mt-[148px] lg:space-y-8 lg:text-2xl lg:leading-[1.6]"
                : "mt-10 space-y-7 text-base leading-relaxed sm:mt-16 sm:text-xl lg:mt-20 lg:text-[28px] lg:leading-[1.6]",
            ].join(" ")}
          >
            {document.sections.length === 0 && (
              <p className="italic text-[#686868]">Borrador sin secciones.</p>
            )}
            {document.sections.map((section, sectionIndex) => (
              <section key={sectionIndex} aria-label={`Sección ${sectionIndex + 1}`}>
                <h2 className="font-medium">
                  {sectionIndex + 1}. {section.title || <span className="italic text-[#686868]">Sección sin título</span>}
                </h2>
                <div className="mt-2 space-y-3">
                  {section.blocks.length === 0 && (
                    <p className="italic text-[#686868]">Sección sin contenido.</p>
                  )}
                  {section.blocks.map((block, blockIndex) => {
                    if (block.type === "paragraph") {
                      return (
                        <p key={blockIndex} className="whitespace-pre-wrap">
                          {block.text || <span className="italic text-[#686868]">Párrafo vacío.</span>}
                        </p>
                      );
                    }

                    const List = block.type === "bulletList" ? "ul" : "ol";
                    return (
                      <List
                        key={blockIndex}
                        className={`space-y-2 pl-9 marker:text-[#171717] ${
                          block.type === "bulletList" ? "list-disc" : "list-decimal"
                        }`}
                      >
                        {block.items.length === 0 && (
                          <li className="italic text-[#686868]">Lista vacía.</li>
                        )}
                        {block.items.map((item, itemIndex) => (
                          <li key={itemIndex} className="whitespace-pre-wrap pl-1">
                            {item || <span className="italic text-[#686868]">Elemento vacío.</span>}
                          </li>
                        ))}
                      </List>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          {!isPrivacy && <footer className="mt-12 pt-8 lg:mt-auto lg:pt-16">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
              <label
                htmlFor="terms-acceptance"
                className="flex cursor-pointer items-center gap-4 text-sm leading-6 text-[#252525]"
              >
                <input
                  id="terms-acceptance"
                  type="checkbox"
                  checked={hasAccepted}
                  onChange={(event) => {
                    setHasAccepted(event.target.checked);
                    setFeedback("");
                  }}
                  className="size-7 shrink-0 rounded-md border border-[#777777] accent-brand-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
                />
                <span>
                  He leído y acepto los Términos y Condiciones y la Política de Privacidad.
                </span>
              </label>

              <div className="flex shrink-0 items-center justify-end gap-3 sm:gap-8 lg:mr-16">
                <button
                  type="button"
                  onClick={returnToEditor}
                  className="inline-flex min-h-12 min-w-24 items-center justify-center rounded px-3 text-base font-medium text-brand-primary transition hover:bg-brand-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:text-lg"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!hasAccepted}
                  onClick={() => setFeedback("El registro de la aceptación todavía no está integrado.")}
                  className="inline-flex min-h-12 min-w-[184px] items-center justify-center rounded bg-brand-primary px-5 text-base font-medium text-white transition hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-[#C8C8EC] disabled:hover:bg-[#C8C8EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary sm:min-w-[210px] sm:text-lg"
                >
                  Aceptar
                </button>
              </div>
            </div>
            <p role="status" aria-live="polite" className="mt-2 text-right text-sm text-[#606060]">
              {feedback}
            </p>
          </footer>}
        </main>
      </div>
    </div>
  );
}
