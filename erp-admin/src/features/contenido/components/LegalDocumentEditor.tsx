"use client";

import { ArrowDown, ArrowUp, Info, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from "react";
import { useUnsavedChangesWarning } from "@/features/contenido/hooks/useUnsavedChangesWarning";
import {
  createBlock,
  createSection,
  hasUnsavedChanges,
  moveSection,
  toLegalDocument,
  validateLegalDocument,
  type EditableLegalDocument,
  type EditableSection,
  type LegalBlock,
} from "../model/legal-document";
import { LegalBlockEditor } from "./LegalBlockEditor";
import { fieldClass, focusClass, iconButton, toolbarButton } from "./legal-document-editor.styles";
import LegalDocumentPreview from "./LegalDocumentPreview";
import { loadTermsDraft, saveTermsDraft, publishTermsDraft, validateTermsDocument, type TermsAdminDocument } from "../services/terms-api";
import { createTermsPublicationGate, runTermsPublication, TermsPublicationError } from "../services/terms-publication";
import {
  loadPrivacyDraft,
  publishPrivacyDraft,
  savePrivacyDraft,
  validatePrivacyDocument,
} from "../services/privacy-api";

interface LegalDocumentEditorProps {
  documentName: string;
  variant?: "terms" | "privacy";
  enablePreview?: boolean;
  connectTerms?: boolean;
  connectPrivacy?: boolean;
}

const actionButton = `inline-flex min-h-12 items-center justify-center rounded px-5 text-base font-medium transition sm:text-lg ${focusClass}`;

function createInitialDraft(): EditableLegalDocument {
  return {
    title: "",
    sections: [{
      id: "initial-section",
      title: "",
      blocks: [{ id: "initial-block", content: { type: "paragraph", text: "" } }],
    }],
  };
}

const initialDraft = createInitialDraft();

export default function LegalDocumentEditor({
  documentName,
  variant = "terms",
  enablePreview = false,
  connectTerms = false,
  connectPrivacy = false,
}: LegalDocumentEditorProps) {
  const router = useRouter();
  const connected = connectTerms || connectPrivacy;
  const loadDraft = connectPrivacy ? loadPrivacyDraft : loadTermsDraft;
  const saveDraft = connectPrivacy ? savePrivacyDraft : saveTermsDraft;
  const publishDraft = connectPrivacy ? publishPrivacyDraft : publishTermsDraft;
  const validateConnectedDocument = connectPrivacy
    ? validatePrivacyDocument
    : validateTermsDocument;
  const [document, setDocument] = useState(createInitialDraft);
  const [loadedDraft, setLoadedDraft] = useState(createInitialDraft);
  const [loadedTerms, setLoadedTerms] = useState<TermsAdminDocument | null>(null);
  const [loading, setLoading] = useState(connected);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const publicationGate = useRef(createTermsPublicationGate());
  const [showPreview, setShowPreview] = useState(false);
  const [selectedSectionId, setSelectedSectionId] = useState("initial-section");
  const [feedback, setFeedback] = useState("");
  const [feedbackError, setFeedbackError] = useState(false);
  const [showExitConfirmation, setShowExitConfirmation] = useState(false);
  const errors = connected ? validateConnectedDocument(document) : validateLegalDocument(document);
  const canPublish = !errors.title && !errors.document && Object.keys(errors.sections).length === 0 &&
    (!connected || loadedTerms !== null) && !busy;
  const hasChanges = hasUnsavedChanges(document, connected ? loadedDraft : initialDraft);
  useUnsavedChangesWarning(hasChanges);

  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    void loadDraft(fetch, controller.signal).then((loaded) => {
      if (controller.signal.aborted) return;
      setLoadedTerms(loaded);
      setLoadedDraft(loaded.draft);
      setDocument(loaded.draft);
      setSelectedSectionId(loaded.draft.sections[0]?.id ?? "");
      setLoadError("");
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : `No se pudo cargar ${documentName}.`);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [connected, documentName, loadDraft]);
  const selectedSection = document.sections.find((section) => section.id === selectedSectionId)
    ?? document.sections.at(-1);

  function updateDocument(update: (current: EditableLegalDocument) => EditableLegalDocument) {
    if (busyRef.current) return;
    setDocument(update);
    setFeedback("");
    setFeedbackError(false);
  }

  function updateSection(sectionId: string, update: (section: EditableSection) => EditableSection) {
    updateDocument((current) => ({
      ...current,
      sections: current.sections.map((section) => section.id === sectionId ? update(section) : section),
    }));
  }

  function changeBlock(sectionId: string, blockId: string, content: LegalBlock) {
    updateSection(sectionId, (section) => ({
      ...section,
      blocks: section.blocks.map((block) => block.id === blockId ? { ...block, content } : block),
    }));
  }

  function addSection() {
    const section = createSection();
    updateDocument((current) => ({ ...current, sections: [...current.sections, section] }));
    setSelectedSectionId(section.id);
  }

  function addBlock() {
    if (!selectedSection) return;
    const block = createBlock();
    updateSection(selectedSection.id, (section) => ({ ...section, blocks: [...section.blocks, block] }));
  }

  function cancelChanges() {
    if (busyRef.current) return;

    if (hasChanges) {
      setShowExitConfirmation(true);
      return;
    }

    router.push("/contenido");
  }

  function confirmExitWithoutSaving() {
    setShowExitConfirmation(false);
    router.push("/contenido");
  }

  function handlePublish() {
    if (!canPublish || busyRef.current) return;
    if (!connected) {
      setFeedback("La integración para guardar y publicar está pendiente.");
      return;
    }
    void publicationGate.current(async () => {
      busyRef.current = true;
      setBusy(true);
      setFeedback("");
      setFeedbackError(false);
      try {
        const message = await runTermsPublication(document, saveDraft, publishDraft, (saved) => {
          setLoadedTerms(saved);
          setLoadedDraft(saved.draft);
          setDocument(saved.draft);
          setSelectedSectionId(saved.draft.sections[0]?.id ?? "");
        });
        try {
          const published = await loadDraft();
          setLoadedTerms(published);
          setLoadedDraft(published.draft);
          setDocument(published.draft);
          setSelectedSectionId(published.draft.sections[0]?.id ?? "");
          setFeedback(published.publishedAt
            ? `${message}. Fecha de publicación: ${new Intl.DateTimeFormat("es-SV", { dateStyle: "medium", timeStyle: "short" }).format(new Date(published.publishedAt))}`
            : `${message}. El servidor no devolvió una fecha de publicación.`);
        } catch {
          setFeedback(`${message}. No se pudo consultar la fecha de publicación; vuelve a cargar el documento.`);
        }
      } catch (error) {
        setFeedbackError(true);
        if (error instanceof TermsPublicationError) {
          setFeedback(error.stage === "save"
            ? `No se guardó el borrador y no se publicó. ${error.message} Puedes reintentar sin perder lo escrito.`
            : error.stage === "publish"
              ? `El borrador se guardó, pero la publicación no quedó confirmada. ${error.message} Puedes reintentar.`
              : "Completa los campos obligatorios antes de publicar.");
        } else {
          setFeedback("No se pudo completar la publicación. Puedes reintentar sin perder lo escrito.");
        }
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    });
  }

  function handlePreview() {
    if (busyRef.current) return;
    if (!enablePreview) {
      setFeedback("La vista previa aún no está disponible.");
      return;
    }
    setFeedback("");
    setShowPreview(true);
  }

  function returnToEditor() {
    setShowPreview(false);
    requestAnimationFrame(() => window.document.getElementById("legal-preview-button")?.focus());
  }

  if (loading || loadError) {
    return (
      <main className="mr-auto w-full max-w-[1044px] pb-12 sm:pt-10" aria-labelledby="legal-editor-title">
        <h1 id="legal-editor-title" className="text-2xl font-bold text-[#111827]">Editar sección: {documentName}</h1>
        {loading ? <p role="status" className="mt-5">Cargando borrador…</p> : (
          <div className="mt-5 rounded-lg border border-[#E9A79A] bg-[#FEF8F7] p-5">
            <p role="alert">{loadError}</p>
            <button type="button" className={`${actionButton} mt-4 border border-brand-primary text-brand-primary`} onClick={() => {
              setLoading(true);
              setLoadError("");
              void loadDraft().then((loaded) => {
                setLoadedTerms(loaded); setLoadedDraft(loaded.draft); setDocument(loaded.draft);
                setSelectedSectionId(loaded.draft.sections[0]?.id ?? "");
              }).catch((error: unknown) => setLoadError(error instanceof Error ? error.message : `No se pudo cargar ${documentName}.`))
                .finally(() => setLoading(false));
            }}>Reintentar</button>
          </div>
        )}
      </main>
    );
  }

  if (showPreview && enablePreview) {
    return (
      <LegalDocumentPreview
        document={toLegalDocument(document)}
        fallbackTitle={documentName}
        variant={variant}
        hasChanges={hasChanges}
        onBack={returnToEditor}
      />
    );
  }

  return (
    <main className="mr-auto w-full max-w-[1044px] pb-12 sm:pt-10" aria-labelledby="legal-editor-title">
      <h1
        id="legal-editor-title"
        className="erp-page-title"
      >
        Editar sección: {documentName}
      </h1>

      <div className={`mb-4 flex items-end justify-between gap-4 ${variant === "terms" ? "mt-6" : "mt-9"}`}>
        <h2 id="legal-description-label" className="text-xl font-semibold text-[#111827] sm:text-[28px]">
          Descripción
        </h2>
        <button
          type="button"
          id="legal-preview-button"
          className={`${actionButton} w-36 bg-brand-primary text-white hover:bg-brand-primary-hover sm:w-[228px]`}
          onClick={handlePreview}
            disabled={busy}
        >
          Vista previa
        </button>
      </div>

      <section
        aria-labelledby="legal-description-label"
        aria-busy={busy}
        inert={busy}
        className={`flex flex-col rounded-lg border-2 border-[#D9D9D9] bg-white p-4 sm:p-5 ${
          variant === "terms"
            ? "min-h-[500px] text-lg leading-[1.3] sm:text-2xl"
            : "min-h-[344px] text-base leading-[1.35] sm:text-lg"
        }`}
      >
        <div className="flex-1">
          <DocumentTextField
            aria-label="Título del documento (opcional)"
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "legal-document-title-error" : undefined}
            className={`${fieldClass} mb-2 font-medium`}
            value={document.title}
            placeholder="Título del documento (opcional)"
            onChange={(event) => updateDocument((current) => ({ ...current, title: event.target.value }))}
          />
          {errors.title && <FieldError id="legal-document-title-error">{errors.title}</FieldError>}

          <div className="space-y-4">
            {document.sections.map((section, sectionIndex) => {
              const sectionErrors = errors?.sections[section.id];
              const titleId = `section-${section.id}-title`;
              const headingId = `section-${section.id}-heading`;
              return (
                <section
                  key={section.id}
                  aria-labelledby={headingId}
                  onFocusCapture={() => setSelectedSectionId(section.id)}
                >
                  <h3 id={headingId} className="sr-only">
                    Sección {sectionIndex + 1}{section.title ? `: ${section.title}` : ""}
                  </h3>
                  <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
                    <div className="flex min-w-0 flex-1 items-start gap-1">
                      <label htmlFor={titleId} className="shrink-0 py-0.5 font-medium text-[#606060]">
                        Sección {sectionIndex + 1}:
                      </label>
                      <DocumentTextField
                        id={titleId}
                        aria-label={`Título de sección ${sectionIndex + 1}`}
                        className={fieldClass}
                        value={section.title}
                        aria-invalid={Boolean(sectionErrors?.title)}
                        aria-describedby={sectionErrors?.title ? `${titleId}-error` : undefined}
                        onChange={(event) => updateSection(section.id, (current) => ({ ...current, title: event.target.value }))}
                        placeholder="Título de sección"
                      />
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        className={iconButton}
                        disabled={sectionIndex === 0}
                        aria-label={`Subir sección ${sectionIndex + 1}`}
                        title="Subir sección"
                        onClick={() => updateDocument((current) => ({ ...current, sections: moveSection(current.sections, sectionIndex, sectionIndex - 1) }))}
                      >
                        <ArrowUp size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={iconButton}
                        disabled={sectionIndex === document.sections.length - 1}
                        aria-label={`Bajar sección ${sectionIndex + 1}`}
                        title="Bajar sección"
                        onClick={() => updateDocument((current) => ({ ...current, sections: moveSection(current.sections, sectionIndex, sectionIndex + 1) }))}
                      >
                        <ArrowDown size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={iconButton}
                        aria-label={`Eliminar sección ${sectionIndex + 1}`}
                        title="Eliminar sección"
                        onClick={() => updateDocument((current) => ({ ...current, sections: current.sections.filter((item) => item.id !== section.id) }))}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {sectionErrors?.title && <FieldError id={`${titleId}-error`}>{sectionErrors.title}</FieldError>}

                  <div className="space-y-2">
                    {section.blocks.map((block, blockIndex) => {
                      const error = sectionErrors?.blockErrors[block.id];
                      const blockId = `block-${block.id}`;
                      const blockLabel = `bloque ${blockIndex + 1} de sección ${sectionIndex + 1}`;
                      return (
                        <LegalBlockEditor
                          key={block.id}
                          block={block}
                          blockLabel={blockLabel}
                          error={error}
                          TextField={DocumentTextField}
                          onChange={(content) => changeBlock(section.id, block.id, content)}
                          onRemove={() => updateSection(section.id, (current) => ({ ...current, blocks: current.blocks.filter((item) => item.id !== block.id) }))}
                        >
                          {error && <FieldError id={`${blockId}-error`}>{error}</FieldError>}
                        </LegalBlockEditor>
                      );
                    })}
                    {sectionErrors?.blocks && <FieldError>{sectionErrors.blocks}</FieldError>}
                  </div>
                </section>
              );
            })}
          </div>
          {errors?.document && <FieldError>{errors.document}</FieldError>}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 pt-2" role="group" aria-label="Agregar secciones y bloques">
          <button type="button" className={toolbarButton} onClick={addSection}>
            <Plus size={14} aria-hidden="true" /> Agregar sección
          </button>
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <select
              aria-label="Sección para agregar bloques"
              className={`h-8 max-w-44 rounded border-0 bg-transparent px-1 text-xs text-[#727272] disabled:opacity-40 ${focusClass}`}
              disabled={!selectedSection}
              value={selectedSection?.id ?? ""}
              onChange={(event) => setSelectedSectionId(event.target.value)}
            >
              {!selectedSection && <option value="">Sin secciones</option>}
              {document.sections.map((section, index) => (
                <option key={section.id} value={section.id}>
                  Sección {index + 1}{section.title ? `: ${section.title}` : ""}
                </option>
              ))}
            </select>
            <button type="button" className={toolbarButton} disabled={!selectedSection} onClick={addBlock}>
              <Plus size={14} aria-hidden="true" /> Agregar bloque
            </button>
          </div>
        </div>
      </section>

      <footer className={`flex flex-wrap items-center gap-3 ${variant === "terms" ? "mt-10 sm:mt-20" : "mt-8"}`}>
        {hasChanges && (
          <p role="status" className="text-sm text-[#606060]">
            Cambios sin guardar
          </p>
        )}
        <div className="ml-auto flex flex-wrap justify-end gap-3 sm:gap-8">
          <button
            type="button"
            className={`${actionButton} min-w-[124px] border border-brand-primary bg-white text-brand-primary hover:bg-brand-secondary`}
            onClick={cancelChanges}
            disabled={busy}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={`${actionButton} min-w-[196px] bg-brand-primary text-white hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-40`}
            disabled={!canPublish}
            onClick={handlePublish}
          >
            {busy ? "Guardando y publicando…" : "Guardar y publicar"}
          </button>
        </div>
      </footer>
      {connected && loadedTerms?.publishedAt && (
        <p className="mt-3 text-right text-sm text-[#606060]">
          Última publicación: <time dateTime={loadedTerms.publishedAt}>{new Intl.DateTimeFormat("es-SV", { dateStyle: "medium", timeStyle: "short" }).format(new Date(loadedTerms.publishedAt))}</time>
        </p>
      )}
      <p role={feedbackError ? "alert" : "status"} aria-live="polite" className="mt-3 text-right text-sm text-[#606060]">{feedback}</p>

      {showExitConfirmation ? (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-black/45 px-4 py-8"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowExitConfirmation(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="discard-changes-title"
            aria-describedby="discard-changes-description"
            className="w-full max-w-[770px] rounded-md bg-white px-6 py-8 text-center shadow-2xl sm:px-12 sm:py-10"
          >
            <div className="mx-auto grid size-14 place-items-center rounded-full border-[3px] border-brand-primary text-brand-primary">
              <Info className="size-7" aria-hidden="true" />
            </div>

            <h2
              id="discard-changes-title"
              className="mt-5 text-2xl font-bold text-brand-text-oscuro sm:text-[32px]"
            >
              ¿Salir sin guardar los cambios?
            </h2>

            <p
              id="discard-changes-description"
              className="mx-auto mt-3 max-w-[560px] text-base leading-7 text-brand-text-oscuro/75 sm:text-2xl sm:leading-8"
            >
              Los cambios realizados en este documento se perderán y no podrán recuperarse.
            </p>

            <div className="mx-auto mt-9 flex max-w-[460px] flex-col gap-4 sm:flex-row sm:justify-center sm:gap-10">
              <button
                type="button"
                onClick={confirmExitWithoutSaving}
                className={`${actionButton} border-2 border-brand-primary bg-white text-brand-primary hover:bg-brand-secondary sm:min-w-[200px]`}
              >
                Salir
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setShowExitConfirmation(false)}
                className={`${actionButton} bg-brand-primary text-white hover:bg-brand-primary-hover sm:min-w-[200px]`}
              >
                Seguir editando
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </main>
  );
}

function FieldError({ id, children }: { id?: string; children: string }) {
  return <p id={id} role="alert" className="mt-1 px-1 text-sm leading-5 text-[#C0402A]">{children}</p>;
}

function DocumentTextField({ value, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const resize = () => {
      field.style.height = "auto";
      field.style.height = `${field.scrollHeight}px`;
    };
    resize();
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== width) {
        width = field.clientWidth;
        resize();
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [value]);

  return <textarea {...props} ref={fieldRef} rows={1} value={value} />;
}
