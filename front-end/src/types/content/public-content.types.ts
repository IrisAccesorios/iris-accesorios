export interface PublicApiEnvelope<T> {
  success: boolean;
  data: T;
  timestamp: string;
}

export interface PublicMedia {
  publicUrl: string;
  widthPx: number | null;
  heightPx: number | null;
}

export type PublicLogoPlacement = "store_header" | "store_footer" | "erp";

export interface PublicLogoContent extends Omit<PublicMedia, "publicUrl"> {
  placement: PublicLogoPlacement;
  configured: boolean;
  fallbackFrom: PublicLogoPlacement | "local" | null;
  publicUrl: string | null;
  mimeType: string;
  extension: string;
}

export interface PublicHeroBannerMedia extends PublicMedia {
  alt: string;
}

export interface PublicHeroBanner {
  id: string;
  link: string | null;
  position: number;
  image: PublicHeroBannerMedia | null;
  desktopImageUrl?: string;
  mobileImageUrl?: string;
}

export interface PublicServiceMedia extends PublicMedia {
  alt: string;
}

export interface PublicService {
  id: string;
  title: string;
  description: string;
  position: number;
  image: PublicServiceMedia | null;
}

export interface PublicFooterContent {
  address: string | null;
  email: string | null;
  phone: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  tiktokUrl: string | null;
  xUrl: string | null;
  description: string | null;
}

export type AboutUsBlockType = "HISTORY" | "MISSION" | "VISION";

export interface PublicAboutUsMedia extends PublicMedia {
  id: string;
  alt: string;
}

export interface PublicAboutUsBlock {
  type: AboutUsBlockType;
  text: string;
  image: PublicAboutUsMedia | null;
}

export interface PublicAboutUsContent {
  publishedAt: string;
  blocks: PublicAboutUsBlock[];
}

export type LegalBlockType =
  | "PARAGRAPH"
  | "BULLET_LIST"
  | "NUMBERED_LIST";

export interface PublicLegalBlock {
  type: LegalBlockType;
  text?: string | null;
  items?: string[];
}

export interface PublicLegalSection {
  heading: string;
  order: number;
  blocks: PublicLegalBlock[];
}

export interface PublicLegalDocument {
  versionId?: string;
  title: string;
  sections: PublicLegalSection[];
  publishedAt: string;
}
