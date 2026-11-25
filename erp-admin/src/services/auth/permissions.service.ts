import type {
  PermissionCode,
  UserPermissions,
} from "@/types/auth/permissions.types";

const PORTAL_PERMISSION_CODES: PermissionCode[] = [
  "dashboard:read",
  "products:read",
  "orders:read",
  "pos:access",
  "inventory:read",
  "customers:read",
  "users:read",
  "suppliers:read",
  "purchases:read",
  "CONTENT_READ",
  "CONTENT_WRITE",
  "notifications.read",
  "branches:read",
  "branches:create",
  "branches:update",
];

export function normalizePermissionCodes(
  permissions: readonly string[] = [],
): PermissionCode[] {
  const granted = new Set(permissions);

  // El guard de Backend compara variantes del permiso requerido, no transforma los valores recibidos.
  return PORTAL_PERMISSION_CODES.filter((required) =>
    granted.has(required) ||
    granted.has(required.toLowerCase().replace(/_/g, ":")) ||
    granted.has(required.toUpperCase().replace(/:/g, "_")),
  );
}

/**
 * Obtiene los permisos efectivos del usuario.
 *
 * Solo se utilizan permisos verificados por backend, nunca inferidos del rol.
 */
export async function getUserPermissions(
  _role: string,
  grantedPermissions?: readonly string[],
): Promise<UserPermissions> {
  return {
    permissions: normalizePermissionCodes(grantedPermissions),
  };
}
