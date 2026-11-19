"use client";

import {
  useEffect,
  useState,
  type ReactNode,
} from "react";

import ServicesSection, {
  type ServiceItem,
} from "@/components/home/ServicesSection";
import { getPublicServices } from "@/services/content/public-content.service";

type ServicesStatus =
  | "loading"
  | "ready"
  | "empty"
  | "error";

function ServicesStateShell({
  children,
  role,
  ariaLive,
  ariaBusy,
}: {
  children: ReactNode;
  role?: "status" | "alert";
  ariaLive?: "polite";
  ariaBusy?: boolean;
}) {
  return (
    <section
      aria-labelledby="home-services-title"
      className="relative mx-auto flex min-h-[420px] w-full max-w-[1120px] flex-col justify-center overflow-hidden px-4 py-12 sm:px-6 lg:min-h-[calc(100svh-10rem)] lg:px-8 lg:py-7"
    >
      <h2
        id="home-services-title"
        className="store-section-title text-left text-brand-text-oscuro"
      >
        Nuestros Servicios
      </h2>

      <div
        role={role}
        aria-live={ariaLive}
        aria-busy={ariaBusy}
        className="mt-8"
      >
        {children}
      </div>
    </section>
  );
}

export default function CmsServicesSection() {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [status, setStatus] =
    useState<ServicesStatus>("loading");

  const [retryCount, setRetryCount] =
    useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadServices() {
      setStatus("loading");
      setServices([]);

      try {
        const content = await getPublicServices(controller.signal);

        if (!content) {
          setStatus("empty");
          setServices([]);
          return;
        }

        const validServices = content
          .filter((service) => service.image?.publicUrl)
          .map((service) => ({
            id: service.id,
            title: service.title,
            description: service.description,
            imageSrc: service.image!.publicUrl,
            imageAlt:
              service.image!.alt ||
              service.title ||
              "Servicio de Iris Accesorios",
          }));

        setServices(validServices);
        setStatus(
          validServices.length > 0
            ? "ready"
            : "empty",
        );
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        setServices([]);
        setStatus("error");
      }
    }

    void loadServices();

    return () => controller.abort();
  }, [retryCount]);

  if (status === "loading") {
    return (
      <ServicesStateShell
        role="status"
        ariaLive="polite"
        ariaBusy
      >
        <span className="sr-only">
          Cargando servicios...
        </span>
        <div
          aria-hidden="true"
          className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3"
        >
          {["first", "second", "third"].map((item) => (
            <div
              key={item}
              className="bg-brand-surface p-3 shadow-sm"
            >
              <div className="aspect-[4/5] animate-pulse bg-brand-surface-muted" />
              <div className="mx-auto mt-4 h-3 w-2/3 animate-pulse rounded bg-brand-surface-muted" />
              <div className="mx-auto mt-3 h-3 w-5/6 animate-pulse rounded bg-brand-surface-muted" />
              <div className="mx-auto mt-2 h-3 w-3/5 animate-pulse rounded bg-brand-surface-muted" />
            </div>
          ))}
        </div>
      </ServicesStateShell>
    );
  }

  if (status === "empty") {
    return (
      <ServicesStateShell>
        <div className="rounded-lg border border-brand-border bg-brand-surface px-5 py-6 text-center">
          <p className="text-sm font-medium text-brand-text-muted">
            No hay servicios disponibles en este momento.
          </p>
        </div>
      </ServicesStateShell>
    );
  }

  if (status === "error") {
    return (
      <ServicesStateShell role="alert">
        <div className="rounded-lg border border-brand-border bg-brand-surface px-5 py-6 text-center">
          <p className="text-sm font-medium text-brand-text-muted">
            No pudimos cargar los servicios en este momento.
          </p>
          <button
            type="button"
            onClick={() =>
              setRetryCount((current) => current + 1)
            }
            className="mt-4 inline-flex h-9 items-center justify-center rounded-md border border-brand-primary px-4 text-sm font-semibold text-brand-primary transition hover:bg-brand-action-secondary-hover"
          >
            Reintentar
          </button>
        </div>
      </ServicesStateShell>
    );
  }

  return <ServicesSection services={services} />;
}
