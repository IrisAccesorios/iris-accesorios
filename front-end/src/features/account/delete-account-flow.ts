import type { OrderListItem } from "@/types/orders/order.types";

export const DELETE_ACCOUNT_PATH = "/customers/me";
export const PRIVATE_ACCOUNT_PATH_PREFIX = "/cuenta";

export const ACTIVE_ACCOUNT_ORDER_STATUSES = [
  "NEW",
  "PENDING",
  "ON_ROUTE",
  "READY_FOR_PICKUP",
] as const;

export type DeleteAccountStage = "closed" | "info" | "confirm";

export function hasActiveAccountOrders(orders: Pick<OrderListItem, "status">[]): boolean {
  return orders.some((order) =>
    ACTIVE_ACCOUNT_ORDER_STATUSES.includes(
      order.status as (typeof ACTIVE_ACCOUNT_ORDER_STATUSES)[number],
    ),
  );
}

export function buildDeleteAccountPayload(currentPassword: string) {
  return { currentPassword };
}

export function advanceDeleteAccountStage(
  stage: DeleteAccountStage,
  action: "open" | "continue" | "cancel",
): DeleteAccountStage {
  if (action === "open") return "info";
  if (action === "continue" && stage === "info") return "confirm";
  return "closed";
}

export function getDeleteAccountErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "Revisa la contraseña actual e inténtalo nuevamente.";
    case 401:
      return "La contraseña actual no es correcta o tu sesión ya no está activa.";
    case 404:
      return "La cuenta ya no está disponible. Inicia sesión nuevamente.";
    case 409:
      return "No se pudo eliminar la cuenta por un conflicto de negocio. Inténtalo nuevamente.";
    default:
      return "No pudimos eliminar tu cuenta. Inténtalo nuevamente.";
  }
}

export function getDeleteAccountCopy() {
  return {
    dangerTitle: "Zona de peligro",
    actionLabel: "Eliminar mi cuenta",
    infoDescription:
      "Perderás el acceso a tu cuenta, favoritos y sesiones. Los pedidos existentes continuarán su proceso aunque elimines tu cuenta; el historial de compra se conservará internamente por razones operativas y legales.",
    reRegistrationNote:
      "Podrás volver a registrarte con el mismo correo o DUI cuando el sistema lo permita.",
    activeOrdersWarning:
      "Tienes pedidos en proceso. Eliminar tu cuenta no los cancelará; continuarán su proceso.",
  };
}

export function canSubmitDeleteAccount(isDeleting: boolean, password: string): boolean {
  return !isDeleting && password.trim().length > 0;
}

export function shouldRedirectPrivateAccountRoute(sessionIdentity: string | null): boolean {
  return sessionIdentity === null;
}
