"use client";

import Image from "next/image";
import { ArrowLeft, ChevronRight, CircleAlert, ImageOff, Search, ShoppingCart, UserRound } from "lucide-react";
import { useRef } from "react";
import { usePreviewDialog } from "../hooks/usePreviewDialog";
import { getCompletionMessage, hasContent, type AboutSection } from "./about-us-editor.presentation";

interface AboutUsPreviewProps {
  sections: AboutSection[];
  isComplete: boolean;
  onBack: () => void;
  onPublish: () => void;
  publishing: boolean;
  notice: { kind: "success" | "error"; text: string } | null;
}

export function AboutUsPreview({
  sections,
  isComplete,
  onBack,
  onPublish,
  publishing,
  notice,
}: AboutUsPreviewProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  usePreviewDialog(dialogRef, onBack);
  const history = sections.find((section) => section.id === "history");
  const mission = sections.find((section) => section.id === "mission");
  const vision = sections.find((section) => section.id === "vision");

  if (!history || !mission || !vision) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-title"
      tabIndex={-1}
      className="fixed inset-0 z-[100] overflow-y-auto bg-white text-[#12121A]"
    >
      <header className="border-b border-[#F0F0F2] bg-white">
        <div className="mx-auto flex h-24 w-full max-w-[1280px] items-center gap-8 px-6 lg:gap-14">
          <p className="shrink-0 font-serif text-[34px] leading-none text-[#292929]">
            Iris Accesorios
          </p>

          <div className="hidden shrink-0 items-center gap-8 text-lg font-semibold md:flex">
            <span>Categorías</span>
            <ChevronRight aria-hidden="true" className="size-5 rotate-90" />
          </div>

          <div className="ml-auto hidden h-11 w-full max-w-[440px] items-center gap-3 rounded-md border-2 border-brand-primary px-4 text-brand-primary md:flex">
            <Search aria-hidden="true" className="size-5" />
            <span className="text-sm font-medium">Buscar Productos</span>
          </div>

          <div className="ml-auto flex items-center gap-7 text-brand-primary md:ml-0">
            <ShoppingCart aria-hidden="true" className="size-7" />
            <span className="grid size-11 place-items-center rounded-full bg-[#DCEBFF] text-[#111827]">
              <UserRound aria-hidden="true" className="size-6" />
            </span>
            <ChevronRight aria-hidden="true" className="hidden size-4 rotate-90 sm:block" />
          </div>
        </div>
      </header>

      <main
        className="mx-auto w-full max-w-[1340px] px-6 pb-16 lg:px-10"
        aria-labelledby="preview-title"
      >
        <div className="flex flex-wrap items-center justify-end gap-5 pt-9">
          <button
            type="button"
            onClick={onBack}
            disabled={publishing}
            className="inline-flex h-11 items-center gap-2 px-2 text-sm font-semibold text-brand-primary hover:text-brand-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            Volver al editor
          </button>

          <button
            type="button"
            onClick={onPublish}
            disabled={!isComplete || publishing}
            className="h-11 shrink-0 rounded-md bg-brand-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:bg-[#C9CFE4] disabled:hover:bg-[#C9CFE4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            {publishing ? "Publicando…" : "Publicar cambios"}
          </button>
        </div>

        {!isComplete && (
          <section
            role="status"
            className="ml-auto mt-4 flex max-w-[650px] items-start gap-3 rounded-xl border border-[#FFD042] bg-[#FFF9E7] px-5 py-3 text-[#8A6416]"
          >
            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="text-sm font-semibold">
                Esta vista previa todavía no se puede publicar
              </p>
              <p className="mt-0.5 text-xs">{getCompletionMessage(sections)}</p>
            </div>
          </section>
        )}

        {notice && (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            className={`ml-auto mt-4 max-w-[650px] rounded-xl border px-5 py-3 text-sm ${notice.kind === "error" ? "border-[#E9A79A] bg-[#FEF8F7] text-[#A23B2A]" : "border-[#A3D9B2] bg-[#EAF7EE] text-[#1E7F46]"}`}
          >
            {notice.text}
          </p>
        )}

        <div className="mt-7 grid gap-12 lg:grid-cols-[minmax(480px,600px)_minmax(0,1fr)] lg:items-start lg:gap-16">
          <div className="grid grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] items-start gap-5">
            <div className="space-y-5">
              <PreviewImage section={history} className="h-[360px]" />
              <PreviewImage section={vision} className="h-[360px]" />
            </div>
            <PreviewImage section={mission} className="mt-[116px] h-[430px]" />
          </div>

          <section className="pt-2 lg:pt-0" aria-labelledby="preview-title">
            <p className="text-base font-medium uppercase tracking-[0.35em] text-[#DC2A2A]">
              Un poco de
            </p>
            <h1
              id="preview-title"
              data-preview-title
              tabIndex={-1}
              className="mt-4 font-[var(--font-title)] text-4xl font-semibold uppercase tracking-[0.12em] text-[#11111A] lg:text-[44px] lg:leading-tight"
            >
              Sobre nosotros
            </h1>

            <div className="mt-10 space-y-5">
              {sections.map((section) =>
                hasContent(section.text) ? (
                  <p
                    key={section.id}
                    className="whitespace-pre-wrap text-base leading-7 text-brand-text-oscuro/70 lg:text-[17px] lg:leading-8"
                  >
                    {section.text}
                  </p>
                ) : (
                  <div
                    key={section.id}
                    className="rounded-xl border border-[#E9A79A] bg-[#FEF8F7] px-4 py-3 text-sm text-[#A23B2A]"
                  >
                    <span className="font-semibold">{section.title}:</span> texto
                    pendiente. Completa este bloque en el editor.
                  </div>
                ),
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

interface PreviewImageProps {
  section: AboutSection;
  className: string;
}

function PreviewImage({ section, className }: PreviewImageProps) {
  return section.image ? (
    <div className={`relative overflow-hidden rounded-lg bg-[#F2F4F7] ${className}`}>
      <Image
        src={section.image.src}
        alt=""
        fill
        unoptimized
        loading="eager"
        sizes="(min-width: 1024px) 320px, 50vw"
        className="object-cover"
      />
    </div>
  ) : (
    <div
      className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-[#D7B36A] bg-[#FFF9E7] px-5 text-center text-[#8A6416] ${className}`}
    >
      <ImageOff aria-hidden="true" className="size-8" />
      <p className="mt-3 text-sm font-semibold">Imagen pendiente</p>
      <p className="mt-1 text-xs">{section.title}</p>
    </div>
  );
}
