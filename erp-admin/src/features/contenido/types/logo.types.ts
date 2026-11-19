export const LOGO_PLACEMENTS = ["store_header", "store_footer", "erp"] as const;
export type LogoPlacement = (typeof LOGO_PLACEMENTS)[number];
export type LogoFallback = LogoPlacement | "local" | null;

export function isLogoPlacement(value: unknown): value is LogoPlacement {
  return LOGO_PLACEMENTS.some((placement) => placement === value);
}

export interface ContentLogoMedia {
  id?: string;
  publicUrl?: string | null;
  widthPx?: number | null;
  heightPx?: number | null;
  originalName?: string | null;
  mimeType?: string | null;
  extension?: string | null;
}

export interface ContentLogo {
  id: string;
  placement?: LogoPlacement;
  singletonKey: number;
  imageAssetId: string;
  createdAt: string;
  updatedAt: string;
  image?: ContentLogoMedia | null;
}

export interface LogoPlacementConfig {
  placement: LogoPlacement;
  configured: boolean;
  fallbackFrom: LogoFallback;
  logo: ContentLogo | null;
}

export interface ContentLogoEnvelope<T = ContentLogo> {
  success: boolean;
  data: T;
  timestamp: string;
}
