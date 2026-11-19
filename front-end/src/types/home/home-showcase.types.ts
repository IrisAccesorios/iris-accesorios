export interface HomeShowcaseProduct {
  id: string;
  name: string;
  slug: string;
  price: number;
  originalPrice: number | null;
  discountPercentage: number | null;
  mainImageUrl: string | null;
  badge: string | null;
}

export interface HomeShowcaseEnvelope {
  success: boolean;
  data: HomeShowcaseProduct[];
  timestamp: string;
}

export type HomeShowcaseType =
  | "best-sellers"
  | "new-arrivals"
  | "offers";