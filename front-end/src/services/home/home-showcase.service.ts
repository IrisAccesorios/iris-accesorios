import { publicApiRequest } from "@/lib/public-api-client";
import { resolveCmsImageUrl } from "@/lib/cms-image";
import type {
  HomeShowcaseEnvelope,
  HomeShowcaseProduct,
  HomeShowcaseType,
} from "@/types/home/home-showcase.types";

const HOME_SHOWCASE_BASE_PATH =
  "/public/content/home";

const HOME_SHOWCASE_CACHE_TTL_MS = 30_000;

function normalizeLimit(limit: number): number {
  return Math.min(
    Math.max(Math.trunc(limit), 1),
    20,
  );
}

async function getHomeShowcase(
  type: HomeShowcaseType,
  limit = 6,
  signal?: AbortSignal,
): Promise<HomeShowcaseProduct[]> {
  const safeLimit = normalizeLimit(limit);

  const response =
    await publicApiRequest<HomeShowcaseEnvelope>(
      `${HOME_SHOWCASE_BASE_PATH}/${type}?limit=${safeLimit}`,
      signal,
      {
        cacheTtlMs:
          HOME_SHOWCASE_CACHE_TTL_MS,
      },
    );

  return (response?.data ?? []).map((product) => ({
    ...product,
    mainImageUrl: resolveCmsImageUrl(product.mainImageUrl),
  }));
}

export function getHomeBestSellers(
  limit = 6,
  signal?: AbortSignal,
): Promise<HomeShowcaseProduct[]> {
  return getHomeShowcase(
    "best-sellers",
    limit,
    signal,
  );
}

export function getHomeNewArrivals(
  limit = 6,
  signal?: AbortSignal,
): Promise<HomeShowcaseProduct[]> {
  return getHomeShowcase(
    "new-arrivals",
    limit,
    signal,
  );
}

export function getHomeOffers(
  limit = 6,
  signal?: AbortSignal,
): Promise<HomeShowcaseProduct[]> {
  return getHomeShowcase(
    "offers",
    limit,
    signal,
  );
}