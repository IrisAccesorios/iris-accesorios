export type FooterForm = {
  address: string;
  email: string;
  phone: string;
  facebookUrl: string;
  instagramUrl: string;
  tiktokUrl: string;
  xUrl: string;
  description: string;
};

export type FooterAdminResponse = {
  success: boolean;
  data: FooterAdminData;
  timestamp: string;
};

export type FooterAdminData = {
  id: string;
  singletonKey: number;
  address: string | null;
  email: string | null;
  phone: string | null;
  facebookUrl: string | null;
  instagramUrl: string | null;
  tiktokUrl: string | null;
  xUrl: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * Payload parcial para PATCH.
 *
 * Todos los campos son opcionales porque
 * únicamente deben enviarse los que cambiaron.
 */
export type UpdateFooterPayload = Partial<FooterForm>;