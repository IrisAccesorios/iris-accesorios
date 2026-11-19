"use client";

import {
  useEffect,
  useState,
  type ReactNode,
} from "react";

import HomeHero, { type HomeHeroBanner } from "@/components/home/HomeHero";
import { getPublicHeroBanners } from "@/services/content/public-content.service";

type HeroStatus =
  | "loading"
  | "ready"
  | "empty"
  | "error";

function HeroStateShell({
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
    <section className="w-full">
      <div className="relative overflow-hidden bg-brand-info-footer">
        <div
          role={role}
          aria-live={ariaLive}
          aria-busy={ariaBusy}
          className="relative flex min-h-[360px] items-center justify-center px-6 py-10 text-center md:aspect-[12/5] md:min-h-0"
        >
          {children}
        </div>
      </div>
    </section>
  );
}

export default function CmsHomeHero() {
  const [banners, setBanners] = useState<HomeHeroBanner[]>([]);
  const [status, setStatus] =
    useState<HeroStatus>("loading");

  const [retryCount, setRetryCount] =
    useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadBanners() {
      setStatus("loading");
      setBanners([]);

      try {
        const content = await getPublicHeroBanners(controller.signal);

        if (!content) {
          setStatus("empty");
          setBanners([]);
          return;
        }

        const validBanners = content
          .flatMap((banner) => {
            const imageSrc = banner.desktopImageUrl || banner.image?.publicUrl;
            if (!imageSrc) return [];

            return [{
              id: banner.id,
              imageSrc,
              mobileImageSrc: banner.mobileImageUrl || undefined,
              imageAlt: banner.image?.alt || "Banner promocional de Iris Accesorios",
              href: banner.link ?? undefined,
            }];
          });

        setBanners(validBanners);
        setStatus(
          validBanners.length > 0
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

        setBanners([]);
        setStatus("error");
      }
    }

    void loadBanners();

    return () => controller.abort();
  }, [retryCount]);

  if (status === "loading") {
    return (
      <HeroStateShell
        role="status"
        ariaLive="polite"
        ariaBusy
      >
        <span className="sr-only">
          Cargando contenido principal...
        </span>
        <div
          aria-hidden="true"
          className="grid w-full max-w-2xl gap-4"
        >
          <div className="h-3 w-32 animate-pulse rounded bg-brand-surface-muted" />
          <div className="h-8 w-3/4 animate-pulse rounded bg-brand-surface-muted" />
          <div className="h-4 w-full animate-pulse rounded bg-brand-surface-muted" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-brand-surface-muted" />
          <div className="mt-2 h-10 w-36 animate-pulse rounded bg-brand-surface-muted" />
        </div>
      </HeroStateShell>
    );
  }

  if (status === "empty") {
    return (
      <HeroStateShell>
        <p className="text-sm font-medium text-brand-text-muted">
          No hay contenido destacado disponible en este momento.
        </p>
      </HeroStateShell>
    );
  }

  if (status === "error") {
    return (
      <HeroStateShell role="alert">
        <div>
          <p className="text-sm font-medium text-brand-text-muted">
            No pudimos cargar el contenido principal en este momento.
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
      </HeroStateShell>
    );
  }

  return <HomeHero banners={banners} />;
}
