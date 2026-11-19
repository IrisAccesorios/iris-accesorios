export type ContentServiceStatus = "DRAFT" | "PUBLISHED";

export interface ContentServiceImage {
  id: string;
  publicUrl: string;
  widthPx: number | null;
  heightPx: number | null;
  originalName: string;
  mimeType: string;
}

export interface ContentService {
  id: string;
  title: string;
  description: string;
  imageAssetId: string | null;
  imageUrl?: string | null;
  image: ContentServiceImage | null;
  position: number;
  status: ContentServiceStatus;
  updatedAt: string;
}

export interface CreateServiceData {
  title: string;
  description: string;
  position?: number;
  status?: ContentServiceStatus;
}

export interface UpdateServiceData {
  title?: string;
  description?: string;
  position?: number;
  status?: ContentServiceStatus;
  removeImage?: boolean;
}

export interface ReorderServiceItem {
  id: string;
  position: number;
}

export interface ReorderServicesData {
  items: ReorderServiceItem[];
}