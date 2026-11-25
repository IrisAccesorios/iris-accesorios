import { normalizePermissionCodes } from "@/services/auth/permissions.service";
import type { AuthUser } from "@/types/auth/auth.types";
import type { PermissionCode } from "@/types/auth/permissions.types";

type RouteRule = PermissionCode | { anyOf: readonly PermissionCode[]; exact: true };

export interface RouteAccess {
  readonly permissions: readonly PermissionCode[];
  readonly hasDashboardScope: boolean;
}

export function getRouteAccess(user?: Pick<AuthUser, "permissions" | "hasDashboardScope"> | null): RouteAccess {
  return {
    permissions: normalizePermissionCodes(user?.permissions),
    hasDashboardScope: user?.hasDashboardScope === true,
  };
}

export const ROUTE_PERMISSIONS: Readonly<Record<string, RouteRule>> = {
  "/dashboard": "dashboard:read",
  "/productos": "products:read",
  "/pedidos": "orders:read",
  "/punto-venta": "pos:access",
  "/inventario": "inventory:read",
  "/clientes": "customers:read",
  "/equipo": "users:read",
  "/Provedor": "suppliers:read",
  "/compras": "purchases:read",
  "/contenido/sucursales": "branches:read",
  "/contenido": { anyOf: ["CONTENT_READ", "branches:read"], exact: true },
  "/contenido/pagina-inicio": "CONTENT_READ",
  "/contenido/sobre-nosotros": "CONTENT_READ",
  "/contenido/terminos-condiciones": "CONTENT_READ",
  "/contenido/politicas-privacidad": "CONTENT_READ",
  "/notificaciones": "notifications.read",
  "/compra_provedor": "purchases:read",
};

const routeEntries = Object.entries(ROUTE_PERMISSIONS);
const routesBySpecificity = [...routeEntries].sort(([a], [b]) => b.length - a.length);

export function isRouteOrChild(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

function allowsRoute(rule: RouteRule, access: RouteAccess): boolean {
  return typeof rule === "string"
    ? access.permissions.includes(rule) && (rule !== "dashboard:read" || access.hasDashboardScope)
    : rule.anyOf.some((code) => access.permissions.includes(code));
}

export function canAccessRoute(pathname: string, access: RouteAccess): boolean {
  const path = pathname.replace(/\/+$/, "");
  const entry = routesBySpecificity.find(([route, rule]) =>
    typeof rule !== "string" && rule.exact ? path === route : isRouteOrChild(path, route),
  );
  return entry !== undefined && allowsRoute(entry[1], access);
}

export function getFirstAllowedRoute(access: RouteAccess): string | null {
  return routeEntries.find(([, rule]) => allowsRoute(rule, access))?.[0] ?? null;
}
