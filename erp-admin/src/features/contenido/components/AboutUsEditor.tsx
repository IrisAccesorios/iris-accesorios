"use client";

import { MAX_PROXY_UPLOAD_BYTES } from "@/lib/upload-limits";
import Link from "next/link";
import { AboutSectionCard } from "./AboutSectionCard";
import { AboutUsPreview } from "./AboutUsPreview";
import { getCompletionMessage, isSectionComplete, type AboutSection, type SectionImage } from "./about-us-editor.presentation";
import { useUnsavedChangesWarning } from "@/features/contenido/hooks/useUnsavedChangesWarning";
import {
  type AboutUsDraftBlock,
  type AboutUsMedia,
  type SectionId,
  loadAboutUsDraft,
  publishAboutUsDraft,
  saveAboutUsBlock,
} from "../services/about-us-api";
import {
  createPublicationGate,
  PublicationFlowError,
  runAboutUsPublication,
} from "../services/about-us-publication";
import { ChevronRight, CircleAlert } from "lucide-react";
import {
  type ChangeEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const MAX_IMAGE_SIZE = MAX_PROXY_UPLOAD_BYTES;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

const SECTION_DETAILS = [
  {
    id: "history",
    title: "Nuestra historia",
    description: "Cómo empezó Iris Accesorios y qué lo hace distinto.",
  },
  {
    id: "mission",
    title: "Misión",
    description: "Qué hace Iris Accesorios hoy por sus clientes.",
  },
  {
    id: "vision",
    title: "Visión",
    description: "Hacia dónde va la marca en los próximos años.",
  },
] as const;

function toSectionImage(image: AboutUsMedia | null): SectionImage | null {
  return image ? {
    src: image.publicUrl,
    name: image.alt,
    width: image.widthPx,
    height: image.heightPx,
    alt: image.alt,
  } : null;
}

function sectionsFromDraft(blocks: Record<SectionId, AboutUsDraftBlock>): AboutSection[] {
  return SECTION_DETAILS.map((detail) => ({
    ...detail,
    text: blocks[detail.id].text,
    image: toSectionImage(blocks[detail.id].image),
    imageFile: null,
    imageError: null,
  }));
}

function isSectionDirty(section: AboutSection, saved: AboutUsDraftBlock): boolean {
  return section.text !== saved.text || section.imageFile !== null;
}

interface ImageFileValidationResult {
  valid: boolean;
  message?: string;
}

function validateImageFile(file: File): ImageFileValidationResult {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return {
      valid: false,
      message: "Selecciona una imagen JPG, PNG o WebP.",
    };
  }

  if (file.size > MAX_IMAGE_SIZE) {
    return {
      valid: false,
      message: "La imagen no puede superar los 4 MiB.",
    };
  }

  return { valid: true };
}

function readImageDimensions(
  source: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();

    image.onload = () => {
      resolve({
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    };
    image.onerror = () => reject(new Error("No se pudo leer la imagen."));
    image.src = source;
  });
}

export default function AboutUsEditor() {
  const [sections, setSections] = useState<AboutSection[]>([]);
  const [savedBlocks, setSavedBlocks] = useState<Record<SectionId, AboutUsDraftBlock> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveErrors, setSaveErrors] = useState<Partial<Record<SectionId, string>>>({});
  const [showPreview, setShowPreview] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publicationNotice, setPublicationNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const objectUrls = useRef(new Set<string>());
  const savingRef = useRef(new Set<SectionId>());
  const publishingRef = useRef(false);
  const publicationGate = useRef(createPublicationGate());

  const reloadDraft = async (signal?: AbortSignal): Promise<void> => {
    setLoading(true);
    setLoadError(null);
    try {
      const blocks = await loadAboutUsDraft(fetch, signal);
      if (signal?.aborted) return;
      setSavedBlocks(blocks);
      setSections(sectionsFromDraft(blocks));
    } catch (error) {
      if (signal?.aborted) return;
      setLoadError(error instanceof Error ? error.message : "No se pudo cargar Sobre nosotros.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void reloadDraft(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const urls = objectUrls.current;

    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const loadedImages = useMemo(
    () => sections.filter((section) => section.image !== null).length,
    [sections],
  );
  const hasUnsavedChanges = savedBlocks !== null && sections.some(
    (section) => isSectionDirty(section, savedBlocks[section.id]),
  );
  useUnsavedChangesWarning(hasUnsavedChanges);
  const isFormComplete = sections.every(isSectionComplete);

  const updateText = (sectionId: SectionId, text: string): void => {
    setSections((currentSections) =>
      currentSections.map((section) =>
        section.id === sectionId ? { ...section, text } : section,
      ),
    );
    setSaveErrors((current) => ({ ...current, [sectionId]: undefined }));
  };

  const setImageError = (sectionId: SectionId, message: string): void => {
    setSections((currentSections) =>
      currentSections.map((section) =>
        section.id === sectionId
          ? { ...section, imageError: message }
          : section,
      ),
    );
  };

  const selectImage = async (
    sectionId: SectionId,
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    const validation = validateImageFile(file);

    if (!validation.valid) {
      setImageError(sectionId, validation.message ?? "La imagen no es válida.");
      return;
    }

    const previewUrl = URL.createObjectURL(file);

    try {
      const dimensions = await readImageDimensions(previewUrl);

      objectUrls.current.add(previewUrl);
      setSections((currentSections) =>
        currentSections.map((section) =>
          section.id === sectionId
            ? {
                ...section,
                image: {
                  src: previewUrl,
                  name: file.name,
                  ...dimensions,
                  alt: file.name,
                },
                imageFile: file,
                imageError: null,
              }
            : section,
        ),
      );
      setSaveErrors((current) => ({ ...current, [sectionId]: undefined }));
    } catch {
      URL.revokeObjectURL(previewUrl);
      setImageError(sectionId, "No pudimos abrir esa imagen. Elige otro archivo JPG, PNG o WebP.");
    }
  };

  const saveSection = async (sectionId: SectionId): Promise<boolean> => {
    const section = sections.find((item) => item.id === sectionId);
    const saved = savedBlocks?.[sectionId];
    if (!section || !saved || !isSectionDirty(section, saved) || savingRef.current.has(sectionId)) return false;

    savingRef.current.add(sectionId);
    setSaveErrors((current) => ({ ...current, [sectionId]: undefined }));
    try {
      const updated = await saveAboutUsBlock(sectionId, {
        text: section.text !== saved.text ? section.text : undefined,
        image: section.imageFile ?? undefined,
      });
      setSavedBlocks((current) => current ? { ...current, [sectionId]: updated } : current);
      setSections((current) => current.map((item) => {
        if (item.id !== sectionId) return item;
        // Edits made while the request was in flight remain in the editor.
        const sameFile = item.imageFile === section.imageFile;
        return {
          ...item,
          text: item.text === section.text ? updated.text : item.text,
          image: sameFile ? toSectionImage(updated.image) : item.image,
          imageFile: sameFile ? null : item.imageFile,
        };
      }));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo guardar este bloque. Intenta de nuevo.";
      setSaveErrors((current) => ({ ...current, [sectionId]: message }));
      return false;
    } finally {
      savingRef.current.delete(sectionId);
    }
  };

  const closePreview = (): void => {
    if (publishingRef.current) return;
    setShowPreview(false);
    requestAnimationFrame(() => previewButtonRef.current?.focus());
  };

  const handlePublish = (): void => {
    if (!isFormComplete || !savedBlocks || savingRef.current.size > 0) return;
    void publicationGate.current(async () => {
      publishingRef.current = true;
      setPublishing(true);
      setPublicationNotice(null);
      let confirmedMessage = "";
      try {
        await runAboutUsPublication(
          sections.map((section) => ({
            id: section.id,
            text: section.text,
            hasImage: section.image !== null,
            dirty: isSectionDirty(section, savedBlocks[section.id]),
          })),
          saveSection,
          async () => { confirmedMessage = await publishAboutUsDraft(); },
        );
        try {
          const refreshed = await loadAboutUsDraft();
          setSavedBlocks(refreshed);
          setSections(sectionsFromDraft(refreshed));
          setPublicationNotice({ kind: "success", text: confirmedMessage });
        } catch {
          setPublicationNotice({
            kind: "success",
            text: `${confirmedMessage}. No se pudo actualizar el editor; vuelve a cargar la página para ver el estado publicado.`,
          });
        }
      } catch (error) {
        if (error instanceof PublicationFlowError) {
          const detail = error.stage === "validation"
            ? getCompletionMessage(sections)
            : error.stage === "save"
              ? `No se pudo guardar ${SECTION_DETAILS.find((item) => item.id === error.failedBlock)?.title ?? "un bloque"}. ${error.savedCount > 0 ? "Los bloques anteriores sí quedaron guardados. " : ""}Corrige el problema e intenta de nuevo; no se publicó nada.`
              : `${error.savedCount > 0 ? "El borrador se guardó, pero la publicación no quedó confirmada. " : "La publicación no quedó confirmada. "}${error.message} Puedes reintentar sin perder el borrador.`;
          setPublicationNotice({ kind: "error", text: detail });
        } else {
          setPublicationNotice({ kind: "error", text: "No se pudo completar la publicación. Intenta de nuevo." });
        }
      } finally {
        publishingRef.current = false;
        setPublishing(false);
      }
    });
  };

  if (loading || loadError) {
    return (
      <main className="mr-auto w-full max-w-[1044px] pt-10" aria-labelledby="about-editor-title">
        <h1 id="about-editor-title" className="erp-page-title">Sobre nosotros</h1>
        {loading ? <p role="status" className="mt-5 text-sm">Cargando borrador…</p> : (
          <div className="mt-5 rounded-xl border border-[#E9A79A] bg-[#FEF8F7] p-5 text-sm text-[#A23B2A]">
            <p role="alert">{loadError}</p>
            <button type="button" onClick={() => void reloadDraft()} className="mt-4 rounded-lg border border-brand-primary px-4 py-2 font-semibold text-brand-primary">Reintentar</button>
          </div>
        )}
      </main>
    );
  }

  if (showPreview) {
    return (
      <AboutUsPreview
        sections={sections}
        isComplete={isFormComplete}
        onBack={closePreview}
        onPublish={handlePublish}
        publishing={publishing}
        notice={publicationNotice}
      />
    );
  }

  return (
    <main className="mr-auto w-full max-w-[1044px]" aria-labelledby="about-editor-title">
      <form noValidate>
        <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between sm:pt-10">
          <div>
            <nav
              aria-label="Migas de pan"
              className="mb-5 text-sm text-brand-text-oscuro/70 sm:hidden"
            >
              <Link href="/contenido" className="hover:text-brand-primary">
                Contenido
              </Link>
              <ChevronRight
                aria-hidden="true"
                className="mx-2 inline size-4 align-[-3px]"
              />
              <span aria-current="page">Editar sección</span>
            </nav>

            <h1
              id="about-editor-title"
              className="text-2xl font-bold text-brand-text-oscuro sm:text-[32px]"
            >
              Sobre nosotros
            </h1>
            <p className="mt-1 text-sm text-brand-text-oscuro/70 sm:text-base">
              Tres bloques: nuestra historia, misión y visión. Cada bloque lleva su
              propia imagen.
            </p>
          </div>

          <button
            ref={previewButtonRef}
            type="button"
            onClick={() => { setPublicationNotice(null); setShowPreview(true); }}
            className="h-11 shrink-0 rounded-lg border border-brand-primary bg-brand-text-claro px-4 text-sm font-semibold text-brand-primary transition-colors hover:bg-brand-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            Vista previa
          </button>
        </header>

        <section
          aria-label="Estado de las imágenes"
          className="mt-6 flex min-h-[65px] flex-col gap-3 rounded-xl border border-[#FFD042] bg-[#FFF9E7] px-5 py-2.5 text-[#8A6416] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">Las 3 imágenes son obligatorias para publicar</p>
              <p className="mt-0.5 text-xs sm:text-sm">
                Completa los tres bloques y usa Vista previa para revisar y publicar los cambios.
              </p>
            </div>
          </div>
          <p className="shrink-0 pl-8 text-sm font-medium sm:pl-0">
            {loadedImages} de 3 cargadas
          </p>
        </section>

        <div className="mt-7 space-y-7">
          {sections.map((section, index) => (
            <AboutSectionCard
              key={section.id}
              section={section}
              index={index}
              saveError={saveErrors[section.id]}
              onTextChange={updateText}
              onImageChange={selectImage}
            />
          ))}
        </div>

      </form>
    </main>
  );
}
