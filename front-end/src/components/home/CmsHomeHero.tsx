import type { ReactNode } from "react";

import HomeHero, { type HomeHeroBanner } from "@/components/home/HomeHero";
import { getPublicHeroBanners } from "@/services/content/public-content.service";

function HeroStateShell({
  children,
  role,
  busy,
}: {
  children: ReactNode;
  role?: "status" | "alert";
  busy?: boolean;
}) {
  return (
    <section className="w-full bg-brand-info-footer">
      <div
        role={role}
        aria-busy={busy}
        className="relative flex min-h-[360px] items-center justify-center px-6 py-10 text-center md:aspect-[12/5] md:min-h-0"
      >
        {children}
      </div>
    </section>
  );
}

export function CmsHeroLoading() {
  return (
    <HeroStateShell role="status" busy>
      <span className="sr-only">Cargando contenido principal...</span>
      <div aria-hidden="true" className="grid w-full max-w-2xl gap-4">
        <div className="h-3 w-32 animate-pulse rounded bg-brand-surface-muted" />
        <div className="h-8 w-3/4 animate-pulse rounded bg-brand-surface-muted" />
        <div className="h-4 w-full animate-pulse rounded bg-brand-surface-muted" />
        <div className="h-4 w-2/3 animate-pulse rounded bg-brand-surface-muted" />
        <div className="mt-2 h-10 w-36 animate-pulse rounded bg-brand-surface-muted" />
      </div>
    </HeroStateShell>
  );
}

export default async function CmsHomeHero() {
  let banners: HomeHeroBanner[];

  try {
    const content = await getPublicHeroBanners();
    banners = (content ?? []).flatMap((banner) => {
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
  } catch {
    return (
      <HeroStateShell role="alert">
        <div>
          <p className="text-sm font-medium text-brand-text-muted">
            No pudimos cargar el contenido principal en este momento.
          </p>
          <form action="/" method="get" className="mt-4">
            <button
              type="submit"
              className="inline-flex h-9 items-center justify-center rounded-md border border-brand-primary px-4 text-sm font-semibold text-brand-primary transition hover:bg-brand-action-secondary-hover"
            >
              Reintentar
            </button>
          </form>
        </div>
      </HeroStateShell>
    );
  }

  if (banners.length === 0) {
    return (
      <HeroStateShell>
        <p className="text-sm font-medium text-brand-text-muted">
          No hay contenido destacado disponible en este momento.
        </p>
      </HeroStateShell>
    );
  }

  return <HomeHero key={banners.map(({ id }) => id).join(",")} banners={banners} />;
}
