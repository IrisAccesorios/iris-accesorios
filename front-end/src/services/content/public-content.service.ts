import { resolveCmsImageUrl } from "@/lib/cms-image";
import { publicApiRequest } from "@/lib/public-api-client";
import type {
  PublicAboutUsContent,
  PublicApiEnvelope,
  PublicFooterContent,
  PublicHeroBanner,
  PublicLegalDocument,
  PublicLogoContent,
  PublicLogoPlacement,
  PublicService,
} from "@/types/content/public-content.types";

const PUBLIC_CONTENT_ENDPOINTS = {
  logo: "/public/content/home/logo",
  heroBanners: "/public/content/home/hero-banners",
  services: "/public/content/home/services",
  footer: "/public/content/home/footer",
  aboutUs: "/public/content/about-us",
  terms: "/public/content/legal/terms",
  privacy: "/public/content/legal/privacy",
} as const;

const PUBLIC_CONTENT_CACHE_TTL_MS = 60_000;

function sortByPosition<T extends { position: number }>(
  items: T[],
): T[] {
  return [...items].sort(
    (a, b) => a.position - b.position,
  );
}

async function getPublicContent<T>(
  path: string,
  signal?: AbortSignal,
  fresh = false,
): Promise<T | null> {
  const response =
    await publicApiRequest<
      PublicApiEnvelope<T>
    >(
      path,
      signal,
      fresh
        ? { cacheTtlMs: 0, cache: "no-store" }
        : { cacheTtlMs: PUBLIC_CONTENT_CACHE_TTL_MS },
    );

  return response?.data ?? null;
}

export async function getPublicLogo(
  placement: PublicLogoPlacement = "store_header",
  signal?: AbortSignal,
): Promise<PublicLogoContent | null> {
  const response = await publicApiRequest<PublicApiEnvelope<PublicLogoContent>>(
    `${PUBLIC_CONTENT_ENDPOINTS.logo}/${placement}`,
    signal,
    { cacheTtlMs: 0, cache: "no-store" },
  );

  const content = response?.data;

  if (!content) {
    return null;
  }

  return { ...content, publicUrl: resolveCmsImageUrl(content.publicUrl) };
}

export async function getPublicHeroBanners(
  signal?: AbortSignal,
): Promise<PublicHeroBanner[] | null> {
  const banners =
    await getPublicContent<
      PublicHeroBanner[]
    >(
      PUBLIC_CONTENT_ENDPOINTS.heroBanners,
      signal,
      true, // Evitar mostrar contenido anterior tras guardar en ERP.
    );

  if (!banners) {
    return null;
  }

  return sortByPosition(banners).map((banner) => ({
    ...banner,
    desktopImageUrl: resolveCmsImageUrl(banner.desktopImageUrl) ?? undefined,
    mobileImageUrl: resolveCmsImageUrl(banner.mobileImageUrl) ?? undefined,
    image: banner.image
      ? { ...banner.image, publicUrl: resolveCmsImageUrl(banner.image.publicUrl) ?? "" }
      : null,
  }));
}

export async function getPublicServices(
  signal?: AbortSignal,
): Promise<PublicService[] | null> {
  const services =
    await getPublicContent<PublicService[]>(
      PUBLIC_CONTENT_ENDPOINTS.services,
      signal,
      true, // Evitar mostrar contenido anterior tras guardar en ERP.
    );

  if (!services) {
    return null;
  }

  return sortByPosition(services).map((service) => ({
    ...service,
    image: service.image
      ? { ...service.image, publicUrl: resolveCmsImageUrl(service.image.publicUrl) ?? "" }
      : null,
  }));
}

export async function getPublicFooter(
  signal?: AbortSignal,
): Promise<PublicFooterContent | null> {
  return getPublicContent<PublicFooterContent>(
    PUBLIC_CONTENT_ENDPOINTS.footer,
    signal,
  );
}

export async function getPublicAboutUs(
  signal?: AbortSignal,
): Promise<PublicAboutUsContent | null> {
  const content = await getPublicContent<PublicAboutUsContent>(
    PUBLIC_CONTENT_ENDPOINTS.aboutUs,
    signal,
    true, // Evitar mostrar contenido anterior tras guardar en ERP.
  );
  if (!content) return null;

  return {
    ...content,
    blocks: content.blocks.map((block) => ({
      ...block,
      image: block.image
        ? { ...block.image, publicUrl: resolveCmsImageUrl(block.image.publicUrl) ?? "" }
        : null,
    })),
  };
}

export async function getPublicTerms(
  signal?: AbortSignal,
  fresh = false,
): Promise<PublicLegalDocument | null> {
  return getPublicContent<PublicLegalDocument>(
    PUBLIC_CONTENT_ENDPOINTS.terms,
    signal,
    fresh,
  );
}

export async function getPublicPrivacy(
  signal?: AbortSignal,
  fresh = false,
): Promise<PublicLegalDocument | null> {
  return getPublicContent<PublicLegalDocument>(
    PUBLIC_CONTENT_ENDPOINTS.privacy,
    signal,
    fresh,
  );
}
