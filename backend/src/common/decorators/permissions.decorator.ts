import { SetMetadata } from '@nestjs/common';

/**
 * Clave de metadata para permisos atómicos.
 * Leída por PermissionsGuard mediante Reflector.
 */
export const PERMISSIONS_KEY = 'permissions';

/**
 * Clave de metadata para requerir AL MENOS UNO de los permisos especificados (OR lógico).
 */
export const REQUIRE_ANY_PERMISSION_KEY = 'require_any_permission';

/**
 * Decorador para declarar los permisos requeridos en un endpoint (AND lógico).
 * TDD § 2.5 y § 9.2 — Convención recurso:accion (ej. products:create).
 *
 * Uso: @Permissions('products:create')
 *      @Permissions('purchases:read', 'purchases:approve')
 */
export const Permissions = (
  ...permissions: string[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * Decorador para requerir AL MENOS UNO de los permisos especificados (OR lógico).
 * Útil para endpoints compartidos entre múltiples áreas operativas (ej. Clientes o Ventas).
 *
 * Uso: @RequireAnyPermission('customers:read', 'orders:read')
 */
export const RequireAnyPermission = (
  ...permissions: string[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(REQUIRE_ANY_PERMISSION_KEY, permissions);
