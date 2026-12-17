"use client";

import { getImageProps } from "next/image";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  useEffect,
  useState,
} from "react";

import { shouldDisableCmsImageOptimization } from "@/lib/cms-image";

export type HomeHeroBanner = {
  id: string;
  imageSrc: string;
  mobileImageSrc?: string;
  imageAlt: string;
  title?: string;
  description?: string;
  eyebrow?: string;
  scheduleLabel?: string;
  scheduleText?: string;
  href?: string;
  ctaLabel?: string;
};

type HomeHeroProps = {
  banners: HomeHeroBanner[];
};

const HERO_FALLBACK_IMAGE =
  "/images/auth/login-illustration.png";
const MOBILE_MEDIA_QUERY = "(width < 48rem)";

function getSafeBannerHref(
  href?: string,
): string | null {
  const normalizedHref = href?.trim();

  if (!normalizedHref) {
    return null;
  }

  if (
    normalizedHref.startsWith("/") &&
    !normalizedHref.startsWith("//")
  ) {
    return normalizedHref;
  }

  try {
    const url = new URL(
      normalizedHref,
    );

    return url.protocol === "http:" ||
      url.protocol === "https:"
      ? normalizedHref
      : null;
  } catch {
    return null;
  }
}

export default function HomeHero({
  banners,
}: HomeHeroProps) {
  const [activeIndex, setActiveIndex] =
    useState(0);

  const [failedBannerIds, setFailedBannerIds] =
    useState<Set<string>>(
      () => new Set(),
    );

  const [failedMobileIds, setFailedMobileIds] = useState<Set<string>>(() => new Set());

  const [isPaused, setIsPaused] =
    useState(false);

  const hasMultipleBanners =
    banners.length > 1;

  useEffect(() => {
    if (
      !hasMultipleBanners ||
      isPaused ||
      window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches
    ) {
      return;
    }

    const timer = window.setTimeout(
      () => {
        setActiveIndex(
          (currentIndex) =>
            currentIndex ===
            banners.length - 1
              ? 0
              : currentIndex + 1,
        );
      },
      5_000,
    );

    return () =>
      window.clearTimeout(timer);
  }, [
    activeIndex,
    banners.length,
    hasMultipleBanners,
    isPaused,
  ]);

  const activeBanner =
    banners[activeIndex];

  if (!activeBanner) {
    return null;
  }

  const isFirstBanner =
    activeIndex === 0;

  const imageFailed =
    failedBannerIds.has(
      activeBanner.id,
    );

  const imageSrc = imageFailed
    ? HERO_FALLBACK_IMAGE
    : activeBanner.imageSrc;

  const bannerHref =
    getSafeBannerHref(
      activeBanner.href,
    );

  const isExternalBannerHref =
    bannerHref !== null &&
    !bannerHref.startsWith("/");

  const hasTextContent = Boolean(
    activeBanner.eyebrow ||
      activeBanner.title ||
      activeBanner.description ||
      activeBanner.ctaLabel ||
      activeBanner.scheduleLabel ||
      activeBanner.scheduleText,
  );

  const mobileSrc = activeBanner.mobileImageSrc;
  const showMobile = mobileSrc && mobileSrc !== activeBanner.imageSrc
    && !failedMobileIds.has(activeBanner.id);

  const imageOptions = {
    fill: true,
    sizes: "100vw",
    alt: imageFailed ? "Imagen alternativa de Iris Accesorios" : activeBanner.imageAlt,
  };
  const { props: desktopImage } = getImageProps({
    ...imageOptions,
    src: imageSrc,
    unoptimized: shouldDisableCmsImageOptimization(imageSrc),
    loading: isFirstBanner ? "eager" : "lazy",
    fetchPriority: isFirstBanner ? "high" : undefined,
  });
  const mobileImage = showMobile ? getImageProps({
    ...imageOptions,
    src: mobileSrc,
    unoptimized: shouldDisableCmsImageOptimization(mobileSrc),
  }).props : null;

  const handleImageError = () => {
    if (showMobile && window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
      setFailedMobileIds((current) =>
        current.has(activeBanner.id) ? current : new Set(current).add(activeBanner.id),
      );
      return;
    }

    if (imageFailed) return;
    setFailedBannerIds(
      (current) => {
        if (
          current.has(
            activeBanner.id,
          )
        ) {
          return current;
        }

        const next = new Set(
          current,
        );

        next.add(
          activeBanner.id,
        );

        return next;
      },
    );
  };

  const goToPreviousBanner = () => {
    setActiveIndex(
      (currentIndex) =>
        currentIndex === 0
          ? banners.length - 1
          : currentIndex - 1,
    );
  };

  const goToNextBanner = () => {
    setActiveIndex(
      (currentIndex) =>
        currentIndex ===
        banners.length - 1
          ? 0
          : currentIndex + 1,
    );
  };

  return (
    <section
      className="w-full"
      aria-roledescription="carrusel"
      aria-label="Banners destacados"
      onMouseEnter={() =>
        setIsPaused(true)
      }
      onMouseLeave={() =>
        setIsPaused(false)
      }
      onFocusCapture={() =>
        setIsPaused(true)
      }
      onBlurCapture={(event) => {
        if (
          !event.currentTarget.contains(
            event.relatedTarget,
          )
        ) {
          setIsPaused(false);
        }
      }}
    >
      <div className="relative overflow-hidden bg-brand-info-footer">
        <div className="relative min-h-[360px] md:aspect-[12/5] md:min-h-0">
          <picture>
            {mobileImage && (
              <source media={MOBILE_MEDIA_QUERY} srcSet={mobileImage.srcSet ?? mobileImage.src} sizes={mobileImage.sizes} />
            )}
            <img
              key={`${activeBanner.id}-${imageSrc}-${mobileImage?.src ?? ""}`}
              {...desktopImage}
              alt={imageOptions.alt}
              className="object-cover object-right-center opacity-90"
              ref={(image) => {
                // El navegador puede terminar la carga antes de que React conecte onError.
                if (image?.complete && image.naturalWidth === 0) handleImageError();
              }}
              onError={handleImageError}
            />
          </picture>

          {bannerHref ? (
            isExternalBannerHref ? (
              <a
                href={bannerHref}
                aria-label={`Abrir enlace del banner: ${activeBanner.imageAlt}`}
                className="absolute inset-0 z-[5] block cursor-pointer"
              />
            ) : (
              <Link
                href={bannerHref}
                prefetch={false}
                aria-label={`Abrir enlace del banner: ${activeBanner.imageAlt}`}
                className="absolute inset-0 z-[5] block cursor-pointer"
              />
            )
          ) : null}

          {hasTextContent ? (
            <>
              <div className="absolute inset-0 bg-brand-info-footer/80 md:bg-brand-info-footer/55" />

              <div className="relative z-10 flex min-h-[360px] max-w-2xl flex-col justify-center px-5 py-8 sm:px-8 md:h-full md:min-h-0 md:px-12 md:py-10 lg:px-16">
                {activeBanner.eyebrow ? (
                  <p className="text-xs font-medium uppercase tracking-wide text-brand-text-muted">
                    {
                      activeBanner.eyebrow
                    }
                  </p>
                ) : null}

                {activeBanner.title ? (
                  <h1 className="mt-3 max-w-xl text-3xl font-semibold leading-tight tracking-tight text-brand-text-oscuro sm:text-4xl lg:text-5xl">
                    {
                      activeBanner.title
                    }
                  </h1>
                ) : null}

                {activeBanner.description ? (
                  <p className="mt-4 max-w-md text-sm leading-6 text-brand-text-muted sm:text-base">
                    {
                      activeBanner.description
                    }
                  </p>
                ) : null}

                {bannerHref &&
                activeBanner.ctaLabel ? (
                  <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
                    <Link
                      href={
                        bannerHref
                      }
                      className="inline-flex h-9 w-fit items-center justify-center rounded bg-brand-primary/95 px-4 text-xs font-semibold text-brand-text-claro transition hover:bg-brand-primary-hover sm:h-10 sm:px-5 sm:text-sm"
                    >
                      {
                        activeBanner.ctaLabel
                      }
                    </Link>
                  </div>
                ) : null}

                {activeBanner.scheduleLabel ||
                activeBanner.scheduleText ? (
                  <div className="mt-6 w-fit rounded border border-brand-border bg-brand-surface/90 px-4 py-3 text-left shadow-sm">
                    {activeBanner.scheduleLabel ? (
                      <p className="text-[11px] font-medium uppercase tracking-wide text-brand-text-muted">
                        {
                          activeBanner.scheduleLabel
                        }
                      </p>
                    ) : null}

                    {activeBanner.scheduleText ? (
                      <p className="mt-1 text-sm font-medium text-brand-text-oscuro">
                        {
                          activeBanner.scheduleText
                        }
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}
        </div>

        {hasMultipleBanners ? (
          <>
            <button
              type="button"
              aria-label="Banner anterior"
              onClick={
                goToPreviousBanner
              }
              className="absolute left-3 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-brand-border bg-brand-surface text-brand-text-oscuro shadow-sm transition hover:bg-brand-surface-muted sm:left-5"
            >
              <ChevronLeft
                className="h-4 w-4"
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              aria-label="Banner siguiente"
              onClick={
                goToNextBanner
              }
              className="absolute right-3 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-brand-border bg-brand-surface text-brand-text-oscuro shadow-sm transition hover:bg-brand-surface-muted sm:right-5"
            >
              <ChevronRight
                className="h-4 w-4"
                aria-hidden="true"
              />
            </button>

            <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 gap-2">
              {banners.map(
                (
                  banner,
                  index,
                ) => (
                  <button
                    key={
                      banner.id
                    }
                    type="button"
                    aria-label={`Mostrar banner ${
                      index + 1
                    }`}
                    aria-current={
                      index ===
                      activeIndex
                    }
                    onClick={() =>
                      setActiveIndex(
                        index,
                      )
                    }
                    className={`h-2 rounded-full transition-all ${
                      index ===
                      activeIndex
                        ? "w-6 bg-brand-primary"
                        : "w-2 bg-brand-surface"
                    }`}
                  />
                ),
              )}
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
