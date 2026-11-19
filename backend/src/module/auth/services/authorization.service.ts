import { Injectable } from '@nestjs/common';
import {
  ALL_CANONICAL_PERMISSIONS,
  MODULE_TO_PERMISSIONS_MAP,
  normalizeModuleCode,
} from '../../permissions/constants/module-catalog.constant';
import { ModuleCode } from '../../users/enums/module-code.enum';

export interface SecurityUserContext {
  id?: string;
  userId?: string;
  roles?: Array<string | { name?: string }>;
  rol?: string;
  modulePermissions?: Array<string | { moduleCode?: string }>;
  permissions?: string[];
  tokenVersion?: number;
}

@Injectable()
export class AuthorizationService {
  private readonly privilegedRoles: ReadonlySet<string> = new Set([
    'ADMIN',
    'SUPERADMIN',
  ]);

  // Cache de permisos por version de sesion (${userId}:${tokenVersion})
  private readonly permissionsCache = new Map<string, Set<string>>();

  isPrivilegedAdmin(roles?: Array<string | { name?: string }> | null): boolean {
    if (!roles || !Array.isArray(roles) || roles.length === 0) {
      return false;
    }

    return roles.some((role) => {
      const name = typeof role === 'string' ? role : role?.name;
      if (!name || typeof name !== 'string') return false;
      return this.privilegedRoles.has(name.trim().toUpperCase());
    });
  }

  resolvePermissions(
    roles?: Array<string | { name?: string }> | null,
    moduleCodes?: Array<string | { moduleCode?: string }> | null,
    userId?: string,
    tokenVersion?: number,
  ): Set<string> {
    const cacheKey =
      userId && tokenVersion !== undefined ? `${userId}:${tokenVersion}` : null;

    if (cacheKey && this.permissionsCache.has(cacheKey)) {
      return this.permissionsCache.get(cacheKey)!;
    }

    // Bypass maestro para ADMIN y SUPERADMIN validado contra roles persistidos
    if (this.isPrivilegedAdmin(roles)) {
      const allSet = new Set<string>(ALL_CANONICAL_PERMISSIONS);
      if (cacheKey) this.permissionsCache.set(cacheKey, allSet);
      return allSet;
    }

    // Cero herencia para roles ordinarios (EMPLEADO, VENDEDOR)
    if (
      !moduleCodes ||
      !Array.isArray(moduleCodes) ||
      moduleCodes.length === 0
    ) {
      const emptySet = new Set<string>();
      if (cacheKey) this.permissionsCache.set(cacheKey, emptySet);
      return emptySet;
    }

    const assignedModulesSet = new Set<ModuleCode>();
    for (const item of moduleCodes) {
      const raw = typeof item === 'string' ? item : item?.moduleCode;
      if (raw) {
        const normalized = normalizeModuleCode(raw);
        if (normalized) {
          assignedModulesSet.add(normalized);
        }
      }
    }

    const permissionsSet = new Set<string>();
    for (const mod of assignedModulesSet) {
      const atomicList = MODULE_TO_PERMISSIONS_MAP[mod] || [];
      for (const p of atomicList) {
        permissionsSet.add(p.trim().toLowerCase());
      }
    }

    // Permisos base de bandeja de notificaciones para integrantes con al menos un módulo asignado
    if (assignedModulesSet.size > 0) {
      permissionsSet.add('notifications.read');
      permissionsSet.add('notifications.update');
      permissionsSet.add('notifications:read');
      permissionsSet.add('notifications:update');
    }

    if (cacheKey) {
      this.permissionsCache.set(cacheKey, permissionsSet);
    }

    return permissionsSet;
  }

  getEffectivePermissions(user: SecurityUserContext): Set<string> {
    if (
      user.permissions &&
      Array.isArray(user.permissions) &&
      user.permissions.length > 0
    ) {
      return new Set(user.permissions.map((p) => p.trim().toLowerCase()));
    }

    const userId = user.userId || user.id;
    return this.resolvePermissions(
      user.roles,
      user.modulePermissions,
      userId,
      user.tokenVersion,
    );
  }

  hasAllPermissions(
    user: SecurityUserContext,
    requiredPermissions: string[],
  ): boolean {
    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    if (this.isPrivilegedAdmin(user.roles)) {
      return true;
    }

    const effective = this.getEffectivePermissions(user);
    // Comparacion exacta de permiso canonico: prohibe startsWith o conversiones ambiguas
    return requiredPermissions.every((perm) =>
      effective.has(perm.trim().toLowerCase()),
    );
  }

  hasAllModules(user: SecurityUserContext, requiredModules: string[]): boolean {
    if (!requiredModules || requiredModules.length === 0) {
      return true;
    }

    if (this.isPrivilegedAdmin(user.roles)) {
      return true;
    }

    const rawModules = user.modulePermissions || [];
    const assigned = new Set<string>();
    for (const item of rawModules) {
      const code = typeof item === 'string' ? item : item?.moduleCode;
      if (code) {
        const normalized = normalizeModuleCode(code);
        if (normalized) assigned.add(normalized);
      }
    }

    return requiredModules.every((reqMod) => {
      const normalizedReq = normalizeModuleCode(reqMod);
      return normalizedReq ? assigned.has(normalizedReq) : false;
    });
  }

  invalidateUserCache(userId: string): void {
    for (const key of this.permissionsCache.keys()) {
      if (key.startsWith(`${userId}:`)) {
        this.permissionsCache.delete(key);
      }
    }
  }

  clearCache(): void {
    this.permissionsCache.clear();
  }
}
