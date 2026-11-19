export interface HeroBannerMedia {
  id: string;
  publicUrl: string;
  widthPx: number | null;
  heightPx: number | null;
  originalName: string;
  mimeType: string;
}

export interface HeroBanner {
  id: string;
  imageAssetId: string;
  link: string | null;
  position: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  image: HeroBannerMedia | null;
  mobileImage?: HeroBannerMedia | null;
  mobileImageAssetId?: string | null;
  desktopImageUrl?: string;
  mobileImageUrl?: string;
}

export interface HeroBannerEnvelope<T> {
  success: boolean;
  data: T;
  timestamp: string;
}

export interface CreateHeroBannerData {
  imageAssetId?: string;
  link?: string;
  position?: number;
  isActive?: boolean;
}

export interface UpdateHeroBannerData {
  imageAssetId?: string;
  link?: string;
  position?: number;
  isActive?: boolean;
}

export interface ReorderHeroBannerItem {
  id: string;
  position: number;
}

export interface ReorderHeroBannersData {
  items: ReorderHeroBannerItem[];
}
