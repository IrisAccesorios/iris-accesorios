"use client";

import { useRef, type ChangeEvent } from "react";
import Image from "next/image";
import Button from "@/components/ui/Button";

import type { LogoPlacement } from "@/features/contenido/types/logo.types";

export type LogoPlacementMetadata = {
  name: string | null;
  size: string;
  dimensions: string | null;
};

type LogoPlacementCardProps = {
  placement: LogoPlacement;
  title: string;
  description: string;
  imageSrc: string | null;
  metadata: LogoPlacementMetadata;
  fileState: "loading" | "saved" | "pending";
  onFileChange: (file: File) => void;
  error?: string | null;
  sourceDescription?: string;
  isLocalLogo?: boolean;
  disabled?: boolean;
};

const placementPresentation = {
  store_header: {
    context: "barra de navegación · fondo claro",
    background: "bg-[#F7F7F8]",
  },
  store_footer: {
    context: "fondo oscuro",
    background: "bg-[#111827]",
  },
  erp: {
    context: "barra lateral",
    background: "bg-white",
  },
};

export default function LogoPlacementCard({
  placement,
  title,
  description,
  imageSrc,
  metadata,
  fileState,
  onFileChange,
  error,
  sourceDescription,
  isLocalLogo = false,
  disabled = false,
}: LogoPlacementCardProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const presentation = placementPresentation[placement];
  const selectionDisabled = disabled || fileState === "loading";
  const imageClass = placement === "store_footer" && isLocalLogo ? "invert mix-blend-screen" : "";
  const inputId = `logo-${placement}-file`;
  const helpId = `logo-${placement}-help`;
  const errorId = `logo-${placement}-error`;
  const describedBy = error ? `${helpId} ${errorId}` : helpId;

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    // Restablecer también los archivos inválidos permite volver a elegir el mismo.
    event.currentTarget.value = "";
    if (file && !selectionDisabled) onFileChange(file);
  };

  return (
    <article
      aria-labelledby={`logo-${placement}-title`}
      aria-busy={fileState === "loading"}
      className="flex min-w-0 flex-col gap-6 rounded-lg border border-[#D9DCE3] bg-white p-5 sm:flex-row sm:items-center sm:gap-8 sm:p-6 xl:gap-10"
    >
      <div className={`flex h-48 w-full shrink-0 items-center justify-center overflow-hidden rounded-lg sm:h-52 sm:w-56 xl:w-64 ${presentation.background}`}>
        <div className="relative h-24 w-4/5">
          {imageSrc ? (
            <Image
              src={imageSrc}
              alt={`Vista previa: ${title}`}
              fill
              unoptimized
              className={`object-contain ${imageClass}`}
            />
          ) : (
            <span className={`flex h-full items-center justify-center text-center text-sm ${placement === "store_footer" ? "text-white" : "text-[#667085]"}`}>
              Sin imagen disponible
            </span>
          )}
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <h3 id={`logo-${placement}-title`} className="text-lg font-semibold leading-relaxed text-brand-text-oscuro">
          {title}{" "}
          <span className="font-normal text-[#5B5B5B]">({presentation.context})</span>
        </h3>
        <p className="mt-4 text-sm leading-relaxed text-brand-text-oscuro sm:text-base">
          {description}
        </p>
        <p className="mt-3 break-words text-sm text-[#4A4A4A] sm:text-base">
          {metadata.name ?? "Nombre de archivo no disponible"}
          {metadata.dimensions && <> · {metadata.dimensions}</>}
          {metadata.size && <> · {metadata.size}</>}
        </p>
        <p id={helpId} className="mt-3 text-sm leading-relaxed text-[#4A4A4A]">
          PNG/SVG · máx. 1 MB · fondo transparente recomendado
        </p>
        <p className="mt-2 text-xs text-[#667085]" role="status">
          {fileState === "loading" && "Cargando logo…"}
          {fileState === "pending" && "Archivo seleccionado, pendiente de guardar."}
          {fileState === "saved" && sourceDescription}
        </p>
        {error && (
          <p id={errorId} role="alert" className="mt-3 rounded border border-[#F0B4B4] bg-[#FFF1F1] px-3 py-2 text-sm text-[#B42318]">
            {error}
          </p>
        )}
        <Button
          onClick={() => fileInputRef.current?.click()}
          disabled={selectionDisabled}
          aria-label={`Cambiar ${title.toLowerCase()}`}
          aria-controls={inputId}
          aria-describedby={describedBy}
          className="mt-5 w-full bg-brand-primary text-brand-text-claro hover:bg-brand-primary-hover disabled:opacity-50 sm:w-auto"
        >
          Cambiar logo
        </Button>
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept="image/png,image/svg+xml"
          disabled={selectionDisabled}
          onChange={handleFileChange}
          aria-label={`Seleccionar archivo: ${title}`}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className="hidden"
        />
      </div>
    </article>
  );
}
