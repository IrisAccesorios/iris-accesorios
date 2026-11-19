"use client";

import Image from "next/image";
import { Plus } from "lucide-react";
import type { ChangeEvent } from "react";
import type { SectionId } from "../services/about-us-api";
import { hasContent, isSectionComplete, type AboutSection } from "./about-us-editor.presentation";

const MAX_TEXT_LENGTH = 10000;

interface AboutSectionCardProps {
  section: AboutSection;
  index: number;
  saveError?: string;
  onTextChange: (sectionId: SectionId, text: string) => void;
  onImageChange: (
    sectionId: SectionId,
    event: ChangeEvent<HTMLInputElement>,
  ) => Promise<void>;
}

export function AboutSectionCard({
  section,
  index,
  saveError,
  onTextChange,
  onImageChange,
}: AboutSectionCardProps) {
  const complete = isSectionComplete(section);
  const hasValidText = hasContent(section.text);
  const inputId = `${section.id}-image`;
  const textareaId = `${section.id}-text`;
  const errorId = `${inputId}-error`;
  const textErrorId = `${textareaId}-error`;

  return (
    <section
      aria-labelledby={`${section.id}-title`}
      className={`grid min-h-[300px] gap-8 rounded-2xl border bg-brand-text-claro p-5 transition-colors lg:grid-cols-[minmax(0,1fr)_352px] lg:gap-[60px] lg:py-7 lg:pl-7 lg:pr-10 ${
        complete ? "border-[#E4E7EC]" : "border-[#E9A79A]"
      }`}
    >
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-primary text-sm font-semibold text-brand-text-claro"
          >
            {index + 1}
          </span>
          <h2 id={`${section.id}-title`} className="text-lg font-bold text-brand-text-oscuro">
            {section.title}
          </h2>
          <span
            className={`rounded-full px-3 py-1 text-xs font-semibold ${
              complete
                ? "bg-[#EAF7EE] text-[#1E7F46]"
                : "bg-[#F2F4F7] text-brand-text-oscuro"
            }`}
          >
            {complete ? "Completo" : "Incompleto"}
          </span>
        </div>

        <p className="mt-3 text-sm text-brand-text-oscuro/70">
          {section.description}
        </p>

        <div className="mt-6">
          <label id={`${textareaId}-label`} htmlFor={textareaId} className="mb-2 block text-sm text-brand-text-oscuro/70">
            Texto
          </label>
          <div className="relative">
            <textarea
              id={textareaId}
              value={section.text}
              maxLength={MAX_TEXT_LENGTH}
              rows={3}
              aria-labelledby={`${section.id}-title ${textareaId}-label`}
              aria-invalid={!hasValidText}
              aria-describedby={!hasValidText ? textErrorId : undefined}
              onChange={(event) => onTextChange(section.id, event.target.value)}
              className={`h-[90px] min-h-[90px] w-full resize-none rounded-xl border bg-brand-text-claro px-4 py-3 pb-7 text-sm leading-5 text-brand-text-oscuro outline-none transition focus:ring-2 ${
                hasValidText
                  ? "border-[#DDE2EA] focus:border-brand-primary focus:ring-brand-primary/20"
                  : "border-[#E8563F] focus:border-[#C0402A] focus:ring-[#E8563F]/20"
              }`}
            />
            <span className="pointer-events-none absolute bottom-2 right-4 text-xs text-brand-text-oscuro/50">
              {section.text.length} / {MAX_TEXT_LENGTH}
            </span>
          </div>
          {!hasValidText && (
            <p id={textErrorId} className="mt-2 text-xs font-medium text-[#C0402A]">
              Escribe contenido; los espacios en blanco no cuentan.
            </p>
          )}
        </div>
      </div>

      <div className="rounded-xl focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-primary">
        <div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold">
          <span className="text-brand-text-oscuro/70">Imagen del bloque</span>
          <span className="text-[#C0402A]">Obligatoria</span>
        </div>

        {section.image ? (
          <div>
            <div className="relative h-[164px] overflow-hidden rounded-xl bg-brand-secondary">
              <Image
                src={section.image.src}
                alt={section.image.alt || `Imagen de ${section.title}`}
                fill
                unoptimized
                sizes="(min-width: 1024px) 420px, 100vw"
                className="object-cover"
              />
            </div>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <p
                title={section.image.name}
                className="min-w-0 flex-1 break-words text-xs leading-5 text-brand-text-oscuro/60"
              >
                {section.image.name} · {section.image.width ?? "?"} × {section.image.height ?? "?"} px
              </p>
              <label
                htmlFor={inputId}
                className="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-brand-primary bg-brand-text-claro px-3 text-xs font-semibold text-brand-primary transition-colors hover:bg-brand-secondary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-primary"
              >
                Cambiar imagen
              </label>
            </div>
          </div>
        ) : (
          <label
            htmlFor={inputId}
            className="flex h-[164px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#E9A79A] bg-[#FEF8F7] px-6 text-center text-[#C0402A] transition-colors hover:bg-[#FFF3F0] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#E8563F]"
          >
            <span className="grid size-12 place-items-center rounded-full bg-[#FDECE8]">
              <Plus aria-hidden="true" className="size-6" />
            </span>
            <span className="mt-3 text-sm font-semibold">Agregar imagen</span>
            <span className="mt-1 text-xs">JPG, PNG o WebP, máx. 4 MiB</span>
          </label>
        )}

        <input
          id={inputId}
          type="file"
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          aria-label={`${section.image ? "Cambiar" : "Agregar"} imagen de ${section.title}`}
          aria-describedby={section.imageError || !section.image ? errorId : undefined}
          aria-invalid={Boolean(section.imageError) || !section.image}
          onChange={(event) => void onImageChange(section.id, event)}
          className="sr-only"
        />

        {section.imageError ? (
          <p id={errorId} role="alert" className="mt-3 text-xs font-medium text-[#C0402A]">
            {section.imageError}
          </p>
        ) : !section.image ? (
          <p id={errorId} className="mt-3 text-xs text-[#C0402A]">
            Agrega una imagen antes de publicar este bloque.
          </p>
        ) : null}
      </div>
      {saveError ? (
        <div className="flex flex-wrap items-center lg:col-span-2">
        {saveError && <p role="alert" className="mr-auto text-xs font-medium text-[#C0402A]">{saveError}</p>}
        </div>
      ) : null}
    </section>
  );
}
