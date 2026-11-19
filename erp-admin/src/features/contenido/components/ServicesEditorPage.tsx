"use client";

import { useOwnedObjectUrls } from "@/hooks/useOwnedObjectUrls";

import NextImage from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  createService,
  deleteService,
  listServices,
  reorderServices,
  updateService,
} from "@/features/contenido/services/service.service";

import type {
  ContentService,
  ContentServiceStatus,
} from "@/features/contenido/types/service.types";

type Service = {
  id: string;
  title: string;
  description: string;
  image: string | null;
  status: ContentServiceStatus;
  imageAssetId: string | null;
  isNew: boolean;
};

const MAX_SERVICES = 6;

function mapBackendService(service: ContentService): Service {
  return {
    id: service.id,
    title: service.title,
    description: service.description,
    image: service.imageUrl ?? null,
    status: service.status,
    imageAssetId: service.imageAssetId,
    isNew: false,
  };
}

export default function ServicesEditorPage() {
  const router = useRouter();
  const [services, setServices] = useState<Service[]>([]);
  const [originalServices, setOriginalServices] = useState<Service[]>([]);
  const { createObjectURL } = useOwnedObjectUrls(services.map((service) => service.image));

  const [selectedFiles, setSelectedFiles] = useState<
    Record<string, File>
  >({});

  const [deletedServices, setDeletedServices] = useState<string[]>([]);

  const [showSuccess, setShowSuccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function loadServices() {
    try {
      setLoading(true);
      setErrorMessage(null);

      const data = await listServices();

      const mapped = data.map(mapBackendService);

      setServices(mapped);
      setOriginalServices(mapped);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudieron cargar los servicios.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadServices();
  }, []);

  const updateServiceField = (
    id: string,
    field: "title" | "description" | "status",
    value: string,
  ) => {
    setServices((current) =>
      current.map((service) =>
        service.id === id
          ? {
              ...service,
              [field]: value,
            }
          : service,
      ),
    );
  };

  const handleImageChange = (
    id: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    const imageUrl = createObjectURL(file);

    setServices((current) =>
      current.map((service) =>
        service.id === id
          ? {
              ...service,
              image: imageUrl,
            }
          : service,
      ),
    );

    setSelectedFiles((current) => ({
      ...current,
      [id]: file,
    }));
  };

  const handleRemoveImage = (id: string) => {
    setServices((current) =>
      current.map((service) =>
        service.id === id
          ? {
              ...service,
              image: null,
            }
          : service,
      ),
    );

    setSelectedFiles((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const handleDelete = async (id: string) => {
    const service = services.find((item) => item.id === id);

    if (!service) {
      return;
    }

    if (service.isNew) {
      setServices((current) =>
        current.filter((item) => item.id !== id),
      );

      setSelectedFiles((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });

      return;
    }

    setServices((current) =>
      current.filter((item) => item.id !== id),
    );

    setDeletedServices((current) =>
      current.includes(id) ? current : [...current, id],
    );
  };

  const handleAddService = () => {
    if (services.length >= MAX_SERVICES) {
      return;
    }

    const nextId = `new-${crypto.randomUUID()}`;

    setServices((current) => [
      ...current,
      {
        id: nextId,
        title: "",
        description: "",
        image: null,
        status: "DRAFT",
        imageAssetId: null,
        isNew: true,
      },
    ]);
  };

  const moveService = (id: string, direction: "up" | "down") => {
    setServices((current) => {
      const index = current.findIndex(
        (service) => service.id === id,
      );

      if (index === -1) {
        return current;
      }

      const targetIndex =
        direction === "up" ? index - 1 : index + 1;

      if (
        targetIndex < 0 ||
        targetIndex >= current.length
      ) {
        return current;
      }

      const next = [...current];

      const temporary = next[index];
      next[index] = next[targetIndex];
      next[targetIndex] = temporary;

      return next;
    });
  };

  const validateServices = () => {
    for (const service of services) {
      if (!service.title.trim()) {
        return `El Servicio ${
          services.indexOf(service) + 1
        } necesita un título.`;
      }

      if (!service.description.trim()) {
        return `El Servicio ${
          services.indexOf(service) + 1
        } necesita una descripción.`;
      }

      if (
        service.title.trim().length > 120
      ) {
        return `El título del Servicio ${
          services.indexOf(service) + 1
        } no puede superar los 120 caracteres.`;
      }

      if (
        service.description.trim().length > 1000
      ) {
        return `La descripción del Servicio ${
          services.indexOf(service) + 1
        } no puede superar los 1000 caracteres.`;
      }

      if (
        service.status === "PUBLISHED" &&
        !service.image &&
        !selectedFiles[service.id]
      ) {
        return `El Servicio ${
          services.indexOf(service) + 1
        } necesita una imagen para publicarse.`;
      }
    }

    return null;
  };

  const handleSave = async () => {
    const validationError = validateServices();

    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    try {
      setSaving(true);
      setErrorMessage(null);

      /*
       * 1. Eliminar servicios marcados.
       */
      for (const id of deletedServices) {
        await deleteService(id);
      }

      /*
       * 2. Crear / actualizar servicios.
       */
      const savedServices: ContentService[] = [];

      for (const [index, service] of services.entries()) {
        const file = selectedFiles[service.id];

        if (service.isNew) {
          const created = await createService(
            {
              title: service.title.trim(),
              description: service.description.trim(),
              position: index + 1,
              status: service.status,
            },
            file,
          );

          savedServices.push(created);
          continue;
        }

        const original = originalServices.find(
          (item) => item.id === service.id,
        );

        const imageWasRemoved =
          Boolean(original?.image) &&
          !service.image &&
          !file;

        const updated = await updateService(
          service.id,
          {
            title: service.title.trim(),
            description: service.description.trim(),
            position: index + 1,
            status: service.status,
            removeImage: imageWasRemoved,
          },
          file,
        );

        savedServices.push(updated);
      }

      /*
       * 3. Guardar el orden.
       */
      if (savedServices.length > 0) {
  await reorderServices({
    items: savedServices.map((service, index) => ({
      id: service.id,
      position: index + 1,
    })),
  });
}

const refreshedServices = await listServices();
const mapped = refreshedServices.map(mapBackendService);

setServices(mapped);
setOriginalServices(mapped);

      setSelectedFiles({});
      setDeletedServices([]);

      setShowSuccess(true);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudieron guardar los servicios.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    router.push("/contenido/pagina-inicio");
  };

  return (
    <main className="mx-auto w-full max-w-6xl">
      {/* Encabezado */}
      <header className="mb-7">
        <div className="rounded-xl border border-[#E1E4EA] bg-white px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#6B6F76] text-sm text-[#2F2F2F]">
              ?
            </span>

            <p className="text-sm font-semibold text-brand-text-oscuro">
              Home / Nuestros servicios
            </p>
          </div>
        </div>
      </header>

      {/* Mensaje de error */}
      {errorMessage && (
        <div
          role="alert"
          className="mb-5 rounded-lg border border-[#F0B7B7] bg-[#FFF5F5] px-4 py-3 text-sm text-[#B42318]"
        >
          {errorMessage}
        </div>
      )}

      {/* Contenedor principal */}
      <section className="rounded-xl border border-[#D9DCE3] bg-white p-4 sm:p-5">
        {/* Encabezado de servicios */}
        <div className="flex flex-col gap-3 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <h1 className="erp-page-title">
              Servicios
            </h1>

            <span className="text-sm text-[#9AA0AA]">
              · {services.length} de {MAX_SERVICES}
            </span>
          </div>
        </div>

        {loading ? (
          <div className="flex min-h-[300px] items-center justify-center text-sm text-[#7A808C]">
            Cargando servicios...
          </div>
        ) : (
          <>
            {/* Grid de servicios */}
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {services.map((service, index) => (
                <article
                  key={service.id}
                  className="overflow-hidden rounded-lg border border-[#D9DCE3] bg-white"
                >
                  {/* Título de tarjeta */}
                  <div className="flex items-center justify-between px-3 py-3">
                    <span className="text-xs text-[#7A808C]">
                      Servicio {index + 1}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          moveService(service.id, "up")
                        }
                        disabled={index === 0}
                        aria-label="Mover servicio hacia arriba"
                        className="text-xs text-[#7A808C] transition-colors hover:text-brand-primary disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        ↑
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          moveService(service.id, "down")
                        }
                        disabled={
                          index === services.length - 1
                        }
                        aria-label="Mover servicio hacia abajo"
                        className="text-xs text-[#7A808C] transition-colors hover:text-brand-primary disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        ↓
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          handleDelete(service.id)
                        }
                        aria-label={`Eliminar ${
                          service.title ||
                          `Servicio ${index + 1}`
                        }`}
                        className="text-[#7A808C] transition-colors hover:text-[#D9534F]"
                      >
                        🗑
                      </button>
                    </div>
                  </div>

                  <div className="px-3 pb-4">
                    {/* Imagen */}
                    <label
                      htmlFor={`service-image-${service.id}`}
                      className="group relative block h-40 w-full cursor-pointer overflow-hidden rounded-lg border border-[#D9DCE3] bg-[#F7F7F8]"
                    >
                      {service.image ? (
                        <NextImage
                          src={service.image}
                          alt={
                            service.title ||
                            "Imagen del servicio"
                          }
                          fill
                          sizes="(min-width: 1280px) 33vw, (min-width: 768px) 50vw, 100vw"
                          unoptimized
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full flex-col items-center justify-center text-[#A0A4AB]">
                          <span className="text-4xl">
                            ▧
                          </span>

                          <span className="mt-2 text-xs">
                            Sin imagen
                          </span>
                        </div>
                      )}

                      <div className="absolute inset-x-2 bottom-2">
                        <span className="flex h-9 items-center justify-center rounded border border-[#D9DCE3] bg-white/95 text-xs font-medium text-[#2F2F2F] transition-colors group-hover:bg-[#F7F8FF]">
                          Cambiar imagen
                        </span>
                      </div>
                    </label>

                    <input
                      id={`service-image-${service.id}`}
                      type="file"
                      accept="image/png,image/jpeg,image/jpg"
                      onChange={(event) =>
                        handleImageChange(
                          service.id,
                          event,
                        )
                      }
                      className="hidden"
                    />

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-[#9AA0AA]">
                        Vertical, 600 × 800 px. JPG o PNG
                      </p>

                      {service.image && (
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveImage(
                              service.id,
                            )
                          }
                          className="shrink-0 text-[11px] font-medium text-[#D9534F] hover:underline"
                        >
                          Quitar
                        </button>
                      )}
                    </div>

                    {/* Estado */}
                    <label
                      htmlFor={`service-status-${service.id}`}
                      className="mt-4 block text-[11px] text-[#7A808C]"
                    >
                      Estado
                    </label>

                    <select
                      id={`service-status-${service.id}`}
                      value={service.status}
                      onChange={(event) =>
                        updateServiceField(
                          service.id,
                          "status",
                          event.target.value,
                        )
                      }
                      className="mt-1 h-10 w-full rounded border border-[#D9DCE3] bg-[#FAFAFA] px-3 text-xs text-[#2F2F2F] outline-none transition-colors focus:border-brand-primary focus:bg-white focus:ring-1 focus:ring-brand-primary"
                    >
                      <option value="DRAFT">
                        Borrador
                      </option>

                      <option value="PUBLISHED">
                        Publicado
                      </option>
                    </select>

                    {/* Título */}
                    <label
                      htmlFor={`service-title-${service.id}`}
                      className="mt-4 block text-[11px] text-[#7A808C]"
                    >
                      Título
                    </label>

                    <input
                      id={`service-title-${service.id}`}
                      type="text"
                      maxLength={120}
                      value={service.title}
                      onChange={(event) =>
                        updateServiceField(
                          service.id,
                          "title",
                          event.target.value,
                        )
                      }
                      className="mt-1 h-10 w-full rounded border border-[#D9DCE3] bg-[#FAFAFA] px-3 text-xs text-[#2F2F2F] outline-none transition-colors focus:border-brand-primary focus:bg-white focus:ring-1 focus:ring-brand-primary"
                    />

                    {/* Descripción */}
                    <label
                      htmlFor={`service-description-${service.id}`}
                      className="mt-3 block text-[11px] text-[#7A808C]"
                    >
                      Descripción
                    </label>

                    <textarea
                      id={`service-description-${service.id}`}
                      maxLength={1000}
                      value={service.description}
                      onChange={(event) =>
                        updateServiceField(
                          service.id,
                          "description",
                          event.target.value,
                        )
                      }
                      rows={4}
                      className="mt-1 w-full resize-none rounded border border-[#D9DCE3] bg-[#FAFAFA] px-3 py-2 text-xs leading-5 text-[#2F2F2F] outline-none transition-colors focus:border-brand-primary focus:bg-white focus:ring-1 focus:ring-brand-primary"
                    />
                  </div>
                </article>
              ))}

              {/* Tarjeta para agregar */}
              {services.length < MAX_SERVICES && (
                <button
                  type="button"
                  onClick={handleAddService}
                  className="flex min-h-[500px] flex-col items-center justify-center rounded-lg border border-dashed border-[#BFD0FF] bg-[#FBFCFF] px-5 text-center transition-colors hover:bg-[#F5F7FF]"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EEF1FF] text-3xl font-light text-brand-primary">
                    +
                  </span>

                  <span className="mt-4 text-sm font-semibold text-brand-primary">
                    Agregar servicio
                  </span>

                  <span className="mt-1 max-w-[220px] text-xs leading-5 text-[#9AA0AA]">
                    Agrega otro servicio hasta completar el
                    límite disponible.
                  </span>
                </button>
              )}
            </div>

            {/* Información inferior */}
            <div className="mt-5 flex flex-col gap-3 text-xs text-[#9AA0AA] sm:flex-row sm:items-center sm:justify-between">
              <span>
                Puedes agregar hasta {MAX_SERVICES} servicios.
              </span>

              {services.length === MAX_SERVICES && (
                <span className="font-medium text-[#55B559]">
                  Límite de servicios alcanzado.
                </span>
              )}
            </div>
          </>
        )}
      </section>

      {/* Botones inferiores */}
      <div className="mt-7 flex flex-col-reverse justify-end gap-3 sm:flex-row">
        <button
          type="button"
          onClick={handleCancel}
          disabled={saving || loading}
          className="inline-flex h-11 items-center justify-center rounded border border-brand-primary bg-white px-7 font-medium text-brand-primary transition-colors hover:bg-brand-primary hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          Cancelar
        </button>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading}
          className="inline-flex h-11 items-center justify-center rounded bg-brand-primary px-8 font-medium text-white transition-opacity hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Guardando..." : "Guardar"}
        </button>
      </div>

      {/* Modal de confirmación */}
      {showSuccess && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="success-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white p-8 text-center shadow-xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#55B559] text-2xl font-bold text-white">
              ✓
            </div>

            <h2
              id="success-title"
              className="mt-4 text-xl font-bold text-[#55B559]"
            >
              ¡Servicios actualizados!
            </h2>

            <p className="mt-2 text-sm text-[#5B6270]">
              La configuración de los servicios se ha
              guardado correctamente.
            </p>

            <button
              type="button"
              onClick={() => setShowSuccess(false)}
              className="mt-5 h-11 min-w-32 rounded bg-[#55B559] px-6 font-semibold text-white hover:brightness-95"
            >
              Aceptar
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
