export const ERP_LOGO_UPDATED_EVENT = "content:erp-logo-updated";

export type ErpLogoUpdatedDetail = { publicUrl: string | null };

export function notifyErpLogoUpdated(publicUrl: string | null): void {
  window.dispatchEvent(new CustomEvent<ErpLogoUpdatedDetail>(ERP_LOGO_UPDATED_EVENT, {
    detail: { publicUrl },
  }));
}
