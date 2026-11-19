"use client";

import { useOwnedObjectUrls } from "@/hooks/useOwnedObjectUrls";

import { ChangeEvent, useEffect, useState } from "react";
import NextImage from "next/image";
import { useRouter } from "next/navigation";
import {
  createHeroBanner,
  deleteHeroBanner,
  listHeroBanners,
  updateHeroBanner,
} from "@/features/contenido/services/hero.service";
import type { HeroBanner } from "@/features/contenido/types/hero.types";

type BannerImage = {
  id: string;
  name: string;
  src: string;
  width: number;
  height: number;
  size: string;
  href: string;
  file?: File;
  savedHref?: string;
  mobile?: { file?: File; name: string; src: string; width: number; height: number };
  isNew?: boolean;
};

type BannerErrors = {
  file?: string;
  dimensions?: string;
  mobile?: string;
  href?: string;
};

const MAX_IMAGES = 3;
const MAX_FILE_SIZE = 2 * 1024 * 1024;
const RECOMMENDED_WIDTH = 1440;
const RECOMMENDED_HEIGHT = 600;

const getFileExtension = (fileName: string) =>
  fileName.split(".").pop()?.toLowerCase() ?? "";

const isAllowedFileType = (file: File) => {
  const allowedTypes = ["image/jpeg", "image/png"];
  const allowedExtensions = ["jpg", "jpeg", "png"];

  const extension = getFileExtension(file.name);

  return (
    allowedTypes.includes(file.type) &&
    allowedExtensions.includes(extension)
  );
};

const formatFileSize = (bytes: number) => {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  return `${Math.max(Math.round(bytes / 1024), 1)} KB`;
};

const validateLink = (href: string) => {
  const value = href.trim();

  if (!value) {
    return undefined;
  }

  if (value.length > 2048) return "El enlace no puede superar los 2048 caracteres.";
  if (value.includes("..") || /[\\\s]/.test(value)) return "Ingresa un enlace interno válido o una dirección HTTPS.";

  if (/^\/[a-zA-Z0-9_\-\/~.%?&=#+@]*$/.test(value) && !value.startsWith("//")) {
    return undefined;
  }

  try {
    const url = new URL(value);

    if (value.toLowerCase().startsWith("https://") && url.protocol === "https:" && url.hostname) {
      return undefined;
    }
  } catch {
    // La URL no es válida.
  }

  return "Ingresa un enlace interno válido o una dirección HTTPS.";
};

const validateFile = (file: File): string | undefined => {
  if (file.size === 0) return "El archivo está vacío.";

  if (!isAllowedFileType(file)) {
    return "Solo se permiten imágenes JPG o PNG.";
  }

  if (file.size > MAX_FILE_SIZE) {
    return "La imagen no puede superar los 2 MB.";
  }

  return undefined;
};

const getImageDimensions = (
  file: File,
  createTemporaryObjectURL: (blob: Blob) => string,
  releaseObjectURL: (url: string) => void,
): Promise<{ width: number; height: number }> => {
  return new Promise((resolve, reject) => {
    const objectUrl = createTemporaryObjectURL(file);
    try {
      const image = new Image();

      image.onload = () => {
        const dimensions = {
          width: image.naturalWidth,
          height: image.naturalHeight,
        };

        releaseObjectURL(objectUrl);
        resolve(dimensions);
      };

      image.onerror = () => {
        releaseObjectURL(objectUrl);
        reject(new Error("No fue posible leer las dimensiones de la imagen."));
      };

      image.src = objectUrl;
    } catch (error) {
      releaseObjectURL(objectUrl);
      reject(error);
    }
  });
};

const mapHeroBannerToImage = (banner: HeroBanner): BannerImage => ({
  id: banner.id,
  name: banner.image?.originalName ?? "banner.jpg",
  src: banner.desktopImageUrl || banner.image?.publicUrl || "",
  mobile: banner.mobileImage ? {
    name: banner.mobileImage.originalName,
    src: banner.mobileImage.publicUrl,
    width: banner.mobileImage.widthPx ?? 0,
    height: banner.mobileImage.heightPx ?? 0,
  } : undefined,
  width: banner.image?.widthPx ?? 0,
  height: banner.image?.heightPx ?? 0,
  size: "",
  href: banner.link ?? "",
  savedHref: banner.link ?? "",
});

export default function HeroBannerPage() {
  const router = useRouter();
  const [images, setImages] = useState<BannerImage[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [saved, setSaved] = useState(false);
  const [errors, setErrors] = useState<Record<string, BannerErrors>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [readingImage, setReadingImage] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);

  const { createObjectURL, createTemporaryObjectURL, releaseObjectURL } =
    useOwnedObjectUrls(images.flatMap((image) => [image.src, image.mobile?.src]));

  const activeImage = images[activeIndex] ?? images[0];

  useEffect(() => {
    let cancelled = false;

    const loadBanners = async () => {
      try {
        setLoading(true);
        setLoadError(null);

        const banners = await listHeroBanners();

        if (cancelled) {
          return;
        }

        const mapped = [...banners]
          .sort((a, b) => a.position - b.position)
          .map(mapHeroBannerToImage);

        setImages(mapped);
        setActiveIndex(0);
      } catch (error) {
        if (cancelled) {
          return;
        }

        setLoadError(
          error instanceof Error
            ? error.message
            : "No fue posible cargar los banners.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadBanners();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (activeIndex >= images.length) {
      setActiveIndex(Math.max(images.length - 1, 0));
    }
  }, [activeIndex, images.length]);

  const goToPrevious = () => {
    if (images.length === 0) {
      return;
    }

    setActiveIndex((current) =>
      current === 0 ? images.length - 1 : current - 1,
    );
  };

  const goToNext = () => {
    if (images.length === 0) {
      return;
    }

    setActiveIndex((current) =>
      current === images.length - 1 ? 0 : current + 1,
    );
  };

  const updateLink = (id: string, href: string) => {
    const hrefError = validateLink(href);

    setImages((current) =>
      current.map((image) =>
        image.id === id ? { ...image, href } : image,
      ),
    );

    setErrors((current) => ({
      ...current,
      [id]: {
        ...current[id],
        href: hrefError,
      },
    }));
  };

  const validateDimensions = (
    id: string,
    width: number,
    height: number,
  ) => {
    if (
      width !== RECOMMENDED_WIDTH ||
      height !== RECOMMENDED_HEIGHT
    ) {
      setErrors((current) => ({
        ...current,
        [id]: {
          ...current[id],
          dimensions: `Dimensiones actuales: ${width} × ${height} px. Recomendado: ${RECOMMENDED_WIDTH} × ${RECOMMENDED_HEIGHT} px.`,
        },
      }));

      return;
    }

    setErrors((current) => {
      const next = { ...current };

      if (next[id]) {
        const remaining = { ...next[id] };
        delete remaining.dimensions;

        if (Object.keys(remaining).length === 0) {
          delete next[id];
        } else {
          next[id] = remaining;
        }
      }

      return next;
    });
  };

  const handleAddBanner = () => {
    if (images.length >= MAX_IMAGES || loading || saving) return;
    const draft: BannerImage = {
      id: `new-${crypto.randomUUID()}`,
      name: "",
      src: "",
      width: 0,
      height: 0,
      size: "",
      href: "",
      isNew: true,
    };
    setImages((current) => [...current, draft]);
    setActiveIndex(images.length);
  };

  const handleChangeImage = async (
    event: ChangeEvent<HTMLInputElement>,
    id: string,
    variant: "desktop" | "mobile" = "desktop",
  ) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file || readingImage || saving) return;

    const errorKey = variant === "mobile" ? "mobile" : "file";
    const setImageError = (message?: string) =>
      setErrors((current) => ({
        ...current,
        [id]: { ...current[id], [errorKey]: message },
      }));

    const fileError = validateFile(file);
    if (fileError) {
      setImageError(fileError);
      return;
    }

    try {
      setReadingImage(true);
      const dimensions = await getImageDimensions(file, createTemporaryObjectURL, releaseObjectURL);
      if (variant === "desktop" && dimensions.width < dimensions.height) {
        setImageError("La imagen de escritorio debe ser horizontal.");
        return;
      }
      const src = createObjectURL(file);
      setImages((current) => current.map((image) => {
        if (image.id !== id) return image;
        if (variant === "mobile") {
          return { ...image, mobile: { file, name: file.name, src, ...dimensions } };
        }
        return { ...image, file, src, name: file.name, size: formatFileSize(file.size), ...dimensions };
      }));
      setImageError();
      if (variant === "desktop") validateDimensions(id, dimensions.width, dimensions.height);
    } catch {
      setImageError("No fue posible leer la imagen seleccionada.");
    } finally {
      setReadingImage(false);
    }
  };

  const savedBannerCount = images.filter((image) => !image.isNew).length;

  const handleDeleteImage = (id: string) => {
    const target = images.find((image) => image.id === id);
    if (!target || saving || readingImage || (!target.isNew && savedBannerCount === 1)) return;

    const deletedIndex = images.findIndex((image) => image.id === id);
    const deletedImage = images.find((image) => image.id === id);

    setImages((current) => current.filter((image) => image.id !== id));

    if (deletedImage && !deletedImage.isNew) {
      setDeletedIds((current) =>
        current.includes(id) ? current : [...current, id],
      );
    }

    setErrors((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });

    if (deletedIndex <= activeIndex && activeIndex > 0) {
      setActiveIndex((current) => current - 1);
    }
  };

  const handleCancel = () => {
    router.push("/contenido/pagina-inicio");
  };

  const hasValidationErrors = Object.values(errors).some(
    (imageErrors) => imageErrors.file || imageErrors.mobile || imageErrors.href,
  );

  const newBanners = images.filter((image) => image.isNew);
  const hasIncompleteBanner = newBanners.some((image) => !image.file || !image.mobile?.file);
  const hasChanges = deletedIds.length > 0 || images.some((image) =>
    image.isNew || image.file || image.mobile?.file || image.href.trim() !== image.savedHref,
  );
  const canSave = hasChanges && !hasValidationErrors && !hasIncompleteBanner
    && images.length > 0 && !loading && !saving && !readingImage;

  const handleSave = async () => {
    if (!canSave) {
      return;
    }

    try {
      setSaving(true);
      setLoadError(null);

      for (const id of deletedIds) {
        await deleteHeroBanner(id);
        setDeletedIds((current) => current.filter((pendingId) => pendingId !== id));
      }

      for (let index = 0; index < images.length; index += 1) {
        const image = images[index];

        const link = image.href.trim();
        let banner: HeroBanner;
        if (image.isNew) {
          if (!image.file || !image.mobile?.file) continue;
          banner = await createHeroBanner(
            { link, position: index + 1, isActive: true },
            image.file,
            image.mobile.file,
          );
        } else {
          if (!image.file && !image.mobile?.file && link === image.savedHref) continue;
          banner = await updateHeroBanner(
            image.id,
            link === image.savedHref ? {} : { link },
            image.file,
            image.mobile?.file,
          );
        }

        setImages((current) => current.map((item) =>
          item.id === image.id ? mapHeroBannerToImage(banner) : item,
        ));
      }

      const banners = await listHeroBanners();

      setImages(
        [...banners]
          .sort((a, b) => a.position - b.position)
          .map(mapHeroBannerToImage),
      );

      setDeletedIds([]);
      setActiveIndex(0);
      setSaved(true);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "No fue posible guardar los cambios.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-5xl">
      {loadError && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-[#F0B4B4] bg-[#FFF1F1] px-4 py-3 text-sm text-[#B42318]"
        >
          {loadError}
        </div>
      )}

      {/* Vista previa */}
      <section aria-labelledby="preview-title">
        <h2
          id="preview-title"
          className="mb-3 text-sm font-semibold text-brand-text-oscuro"
        >
          Vista previa
        </h2>

        <div className="relative h-56 overflow-hidden rounded-xl bg-[#E8E4DC] sm:h-72 lg:h-80">
          {activeImage?.src && (
            <NextImage
              src={activeImage.src}
              alt={`Vista previa del banner ${activeIndex + 1}`}
              fill
              sizes="(min-width: 1024px) 1024px, 100vw"
              unoptimized
              className="object-cover"
            />
          )}

          {!activeImage?.src && loading && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-[#7A808C]">
              Cargando banners...
            </div>
          )}

          {!activeImage?.src && !loading && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-[#7A808C]">
              No hay banners configurados.
            </div>
          )}

          {/* Flecha anterior */}
          <div className="absolute inset-y-0 left-0 flex items-center px-2 sm:px-3">
            <button
              type="button"
              onClick={goToPrevious}
              aria-label="Imagen anterior"
              disabled={images.length <= 1}
              className="flex size-9 items-center justify-center rounded-full bg-white/90 text-xl text-[#2F2F2F] shadow-sm transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              ‹
            </button>
          </div>

          {/* Flecha siguiente */}
          <div className="absolute inset-y-0 right-0 flex items-center px-2 sm:px-3">
            <button
              type="button"
              onClick={goToNext}
              aria-label="Imagen siguiente"
              disabled={images.length <= 1}
              className="flex size-9 items-center justify-center rounded-full bg-white/90 text-xl text-[#2F2F2F] shadow-sm transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              ›
            </button>
          </div>

          {/* Indicadores */}
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-1.5">
            {images.map((image, index) => (
              <button
                key={image.id}
                type="button"
                onClick={() => setActiveIndex(index)}
                aria-label={`Mostrar imagen ${index + 1}`}
                className={`h-1.5 rounded-full transition-all ${
                  index === activeIndex
                    ? "w-7 bg-white"
                    : "w-1.5 bg-white/60"
                }`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Encabezado del editor */}
      <header className="mb-5 mt-6 flex flex-col gap-4 border-b border-[#B7BBC4] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1
            id="hero-title"
            className="erp-page-title"
          >
            Banner principal
          </h1>

          <p className="mt-1 text-sm text-[#5B6270] sm:text-base">
            Hasta 3 banners. Cada banner nuevo requiere una imagen de escritorio y otra móvil.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={handleCancel}
            disabled={saving}
            className="inline-flex h-10 items-center justify-center rounded border border-brand-primary bg-white px-5 text-sm font-medium text-brand-primary transition-colors hover:bg-brand-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancelar
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            className="inline-flex h-10 items-center justify-center rounded bg-brand-primary px-6 text-sm font-semibold text-brand-text-claro transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-primary"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </header>

      {newBanners.length > 0 && (
        <p role="status" className="mb-4 rounded-lg bg-brand-surface-muted px-4 py-3 text-sm">
          {hasIncompleteBanner
            ? "Selecciona las imágenes de escritorio y móvil para completar el borrador."
            : "Las dos imágenes están listas para guardar."}
        </p>
      )}

      {/* Imágenes del carrusel */}
      <section aria-labelledby="carousel-images-title">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2
            id="carousel-images-title"
            className="text-sm font-semibold text-brand-text-oscuro"
          >
            Imágenes del carrusel
          </h2>

          <span className="rounded-full bg-[#E8F6ED] px-3 py-1 text-xs font-semibold text-[#2F8F46]">
            {images.length} de 3
          </span>
        </div>

        <div className="space-y-3">
          {images.map((image, index) => {
            const imageErrors = errors[image.id];

            return (
              <article
                key={image.id}
                className="rounded-xl border border-[#D9DCE3] bg-white p-3 sm:p-4"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  {/* Posición */}
                  <div className="flex items-center gap-3 sm:w-20 sm:flex-col sm:gap-1">
                    <span className="flex size-8 items-center justify-center rounded-full bg-brand-primary text-sm font-semibold text-white">
                      {index + 1}
                    </span>

                    {index === 0 && (
                      <span className="rounded-full bg-[#EEF4FF] px-2 py-1 text-[10px] font-semibold text-brand-primary">
                        Principal
                      </span>
                    )}
                  </div>

                  {/* Miniatura */}
                  <div className="relative h-28 w-full overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#F5F5F5] sm:h-20 sm:w-36">
                    {image.src ? <NextImage
                      src={image.src}
                      alt={image.name}
                      fill
                      sizes="144px"
                      unoptimized
                      className="object-cover"
                    /> : <span className="grid h-full place-items-center text-xs text-[#7A808C]">Sin imagen</span>}
                  </div>

                  {/* Información */}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-brand-text-oscuro">
                      {image.isNew ? "Imagen de escritorio (obligatoria)" : "Imagen de escritorio"}
                    </p>

                    <p className="mt-1 text-xs text-[#7A808C]">
                      {image.src ? `${image.name} · ${image.width} × ${image.height} px` : "Selecciona un archivo JPG o PNG"}
                      {image.size ? ` · ${image.size}` : ""}
                    </p>

                    <p className="mt-1 text-[10px] text-[#7A808C]">
                      Recomendado: {RECOMMENDED_WIDTH} ×{" "}
                      {RECOMMENDED_HEIGHT} px
                    </p>

                    {imageErrors?.file && (
                      <p className="mt-2 text-xs font-medium text-[#E54848]">
                        {imageErrors.file}
                      </p>
                    )}

                    {imageErrors?.dimensions && (
                      <p className="mt-2 text-xs font-medium text-[#B7791F]">
                        {imageErrors.dimensions}
                      </p>
                    )}
                  </div>

                  {/* Enlace */}
                  <div className="w-full sm:w-44">
                    <label
                      htmlFor={`banner-link-${image.id}`}
                      className="mb-1 block text-[10px] text-[#7A808C]"
                    >
                      Enlace del banner (opcional)
                    </label>

                    <input
                      id={`banner-link-${image.id}`}
                      type="text"
                      disabled={saving}
                      value={image.href}
                      onChange={(event) =>
                        updateLink(image.id, event.target.value)
                      }
                      placeholder="/coleccion/nueva-temporada"
                      aria-invalid={Boolean(imageErrors?.href)}
                      className={`h-9 w-full rounded border bg-white px-2 text-xs text-[#2F2F2F] outline-none transition focus:ring-1 ${
                        imageErrors?.href
                          ? "border-[#E54848] focus:border-[#E54848] focus:ring-[#E54848]"
                          : "border-[#C8CDD6] focus:border-brand-primary focus:ring-brand-primary"
                      }`}
                    />

                    {imageErrors?.href && (
                      <p className="mt-1 text-xs font-medium text-[#E54848]">
                        {imageErrors.href}
                      </p>
                    )}

                    <p className="mt-1 text-[10px] text-[#7A808C]">
                      Ejemplo: /coleccion/verano-2026 o https://...
                    </p>
                  </div>

                  {/* Acciones */}
                  <div className="flex items-center gap-2 sm:flex-col lg:flex-row">
                    <label
                      htmlFor={`change-image-${image.id}`}
                      className="inline-flex h-9 flex-1 cursor-pointer items-center justify-center rounded border border-brand-primary bg-white px-4 text-xs font-semibold text-brand-primary transition hover:bg-brand-primary hover:text-white sm:flex-none"
                    >
                      {image.src ? "Cambiar escritorio" : "Cargar escritorio"}
                    </label>

                    <input
                      id={`change-image-${image.id}`}
                      type="file"
                      accept="image/jpeg,image/png"
                      disabled={saving || readingImage}
                      className="sr-only"
                      onChange={(event) =>
                        handleChangeImage(event, image.id)
                      }
                    />

                    <button
                      type="button"
                      onClick={() => handleDeleteImage(image.id)}
                      disabled={saving || readingImage || (savedBannerCount === 1 && !image.isNew)}
                      aria-label={`Eliminar banner ${index + 1}`}
                      className="flex size-9 items-center justify-center rounded border border-[#F0B4B4] text-[#E54848] transition hover:bg-[#FFF1F1] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      🗑
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-[#D9DCE3] pt-4 sm:pl-24">
                  <div className="relative h-24 w-24 overflow-hidden rounded-lg bg-brand-surface-muted">
                    {image.mobile ? (
                      <NextImage
                        src={image.mobile.src}
                        alt="Vista previa del banner móvil"
                        fill
                        sizes="96px"
                        unoptimized
                        className="object-contain"
                      />
                    ) : (
                      <span className="grid h-full place-items-center text-xs text-[#7A808C]">Sin imagen</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">Imagen móvil{image.isNew ? " (obligatoria)" : ""}</p>
                    <p className="mt-1 break-all text-xs text-[#7A808C]">
                      {image.mobile
                        ? `${image.mobile.name} · ${image.mobile.width} × ${image.mobile.height} px`
                        : image.isNew ? "JPG o PNG, máximo 2 MB." : "Se mostrará la imagen de escritorio en móvil."}
                    </p>
                    {imageErrors?.mobile && (
                      <p role="alert" className="mt-1 text-xs text-[#E54848]">{imageErrors.mobile}</p>
                    )}
                  </div>
                  <label className="cursor-pointer rounded border border-brand-primary px-4 py-2 text-xs font-semibold text-brand-primary focus-within:ring-2 focus-within:ring-brand-primary">
                    {image.mobile ? "Cambiar móvil" : "Cargar móvil"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      disabled={saving || readingImage}
                      className="sr-only"
                      onChange={(event) => handleChangeImage(event, image.id, "mobile")}
                    />
                  </label>
                </div>
              </article>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleAddBanner}
          disabled={images.length >= MAX_IMAGES || loading || saving}
          className="mt-3 flex min-h-20 w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#B9C9F5] bg-[#FBFCFF] px-5 py-4 text-center transition hover:bg-[#F5F7FF] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="text-sm font-semibold text-brand-primary">+ Agregar banner</span>
          <span className="mt-1 text-xs text-[#7A808C]">
            Selecciona una imagen de escritorio y una móvil. Máximo 2 MB por archivo.
          </span>
        </button>

        <p className="mt-3 text-xs text-[#7A808C]">
          ⓘ El banner necesita al menos una imagen, por eso no puedes borrar
          la última.
        </p>
      </section>

      {/* Modal de confirmación */}
      {saved && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="saved-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white p-7 text-center shadow-xl">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-[#55B559] text-2xl text-white">
              ✓
            </div>

            <h2
              id="saved-title"
              className="mt-4 text-lg font-bold text-[#55B559]"
            >
              ¡Cambios publicados!
            </h2>

            <p className="mt-2 text-sm text-[#4A4A4A]">
              La sección “Banner principal” fue actualizada correctamente.
            </p>

            <button
              type="button"
              onClick={() => setSaved(false)}
              className="mt-5 h-10 min-w-32 rounded bg-[#55B559] px-6 text-sm font-semibold text-white transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#55B559]"
            >
              Aceptar
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
