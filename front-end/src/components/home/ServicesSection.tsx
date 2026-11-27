"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import { shouldDisableCmsImageOptimization } from "@/lib/cms-image";

export type ServiceItem = {
  id: string;
  title: string;
  description: string;
  imageSrc: string;
  imageAlt: string;
};

type ServicesSectionProps = {
  services: ServiceItem[];
};

const SERVICE_ROTATION_MS = 10_000;

type ServiceImageProps = {
  service: ServiceItem;
};

function ServiceImage({
  service,
}: ServiceImageProps) {
  const [imageFailed, setImageFailed] =
    useState(false);

  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-brand-surface-muted lg:h-[min(390px,44svh)] lg:aspect-auto">
      {!imageFailed ? (
        <Image
          src={service.imageSrc}
          alt={service.imageAlt}
          fill
          loading="lazy"
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 320px"
          unoptimized={shouldDisableCmsImageOptimization(
            service.imageSrc,
          )}
          className="object-cover object-center"
          onError={() =>
            setImageFailed(true)
          }
        />
      ) : (
        <div
          role="img"
          aria-label={`Imagen no disponible para ${service.title}`}
          className="absolute inset-0 flex items-center justify-center bg-brand-surface-muted px-6 text-center"
        >
          <span className="text-xs font-medium text-brand-text-muted">
            Imagen no disponible
          </span>
        </div>
      )}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-3 rounded-xl border border-brand-surface/80"
      />
    </div>
  );
}

function DecorativeDots({
  className,
}: {
  className: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute grid grid-cols-8 gap-2 ${className}`}
    >
      {Array.from({
        length: 40,
      }).map((_, index) => (
        <span
          key={index}
          className="h-1.5 w-1.5 rounded-full bg-brand-primary/20"
        />
      ))}
    </div>
  );
}

export default function ServicesSection({
  services,
}: ServicesSectionProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = services.length;

  useEffect(() => {
    if (count < 2 || paused) return;

    const timer = window.setInterval(() => {
      if (document.hidden || window.matchMedia("(min-width: 640px), (prefers-reduced-motion: reduce)").matches) return;
      setActiveIndex((index) => (index + 1) % count);
    }, SERVICE_ROTATION_MS);

    return () => window.clearInterval(timer);
  }, [activeIndex, count, paused]);

  if (services.length === 0) {
    return null;
  }

  const gridWidthClass =
    services.length === 1
      ? "mx-auto max-w-[390px] grid-cols-1"
      : services.length === 2
        ? "mx-auto max-w-[800px] sm:grid-cols-2"
        : "mx-auto max-w-[1120px] sm:grid-cols-2 lg:grid-cols-3";

  return (
    <section
      aria-labelledby="home-services-title"
      className="relative mx-auto flex w-full max-w-[1280px] flex-col justify-center overflow-hidden px-4 py-12 sm:px-6 lg:min-h-[calc(100svh-10rem)] lg:px-8 lg:py-7"
    >
      <DecorativeDots className="right-2 top-20 hidden lg:grid" />

      <DecorativeDots className="-left-4 bottom-14 hidden lg:grid" />

      <div className="relative z-10">
        <div className="text-left">
          <span className="inline-flex rounded-full bg-brand-info-footer/20 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-brand-primary">
            Pensados para ti
          </span>
          <h2
            id="home-services-title"
            className="store-section-title mt-3 text-brand-text-oscuro"
          >
            Nuestros Servicios
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-brand-text-muted sm:text-base">
            Vive una experiencia personalizada de la mano de nuestro equipo.
          </p>
        </div>

        <div className={`mt-6 grid w-full gap-5 lg:gap-7 ${gridWidthClass}`}>
          {services.map(
            (service, index) => {
              return (
                <article
                  key={service.id}
                  className={`min-w-0 rounded-[1.5rem] border border-brand-border/70 bg-brand-surface p-3 shadow-[0_12px_35px_rgba(15,23,42,0.07)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_45px_rgba(15,23,42,0.11)] ${index === activeIndex % count ? "" : "hidden sm:block"}`}
                >
                  <ServiceImage
                    service={service}
                  />

                  <div className="px-3 pb-3 pt-4 text-center">
                    <h3 className="text-base font-semibold leading-5 text-brand-text-oscuro">
                      {service.title}
                    </h3>

                    <p className="mx-auto mt-2 max-w-[280px] text-xs leading-5 text-brand-text-muted">
                      {
                        service.description
                      }
                    </p>
                  </div>
                </article>
              );
            },
          )}
        </div>

        {count > 1 && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 sm:hidden">
            <div role="group" aria-label="Elegir servicio" className="flex flex-wrap justify-center">
              {services.map((service, index) => (
                <button
                  key={service.id}
                  type="button"
                  aria-label={service.title}
                  aria-current={index === activeIndex % count ? "true" : undefined}
                  onClick={() => setActiveIndex(index)}
                  className="grid size-10 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-brand-primary"
                >
                  <span className={`size-2.5 rounded-full ${index === activeIndex % count ? "bg-brand-primary" : "bg-brand-primary/30"}`} />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPaused(!paused)}
              className="min-h-10 px-2 text-sm font-medium text-brand-primary motion-reduce:hidden"
            >
              {paused ? "Reanudar" : "Pausar"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
