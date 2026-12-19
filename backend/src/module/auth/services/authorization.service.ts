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
  isActive?: boolean;
  roles?: Array<string | { name?: string }>;
  rol?: string;
  modulePermissions?: Array<string | { moduleCode?: string }>;
  permissions?: string[];
  tokenVersion?: number;
}

export type RoleInput =
  | SecurityUserContext
  | Array<string | { name?: string }>
  | null
  | undefined;

@Injectable()
export class AuthorizationService {
  private readonly privilegedRoles: ReadonlySet<string> = new Set([
    'ADMIN',
    'SUPERADMIN',
  ]);

  // Cache de permisos por version de sesion (${userId}:${tokenVersion})
  private readonly permissionsCache = new Map<string, Set<string>>();

  extractRoleNames(input?: RoleInput): string[] {
    if (!input) return [];
    if (Array.isArray(input)) {
      return input
        .map((role) => (typeof role === 'string' ? role : role?.name || ''))
        .map((name) =>
          typeof name === 'string' ? name.trim().toUpperCase() : '',
        )
        .filter(Boolean);
    }
    if (Array.isArray(input.roles)) {
      return this.extractRoleNames(input.roles);
    }
    if (typeof input.rol === 'string' && input.rol.trim().length > 0) {
      return [input.rol.trim().toUpperCase()];
    }
    return [];
  }

  getRoleHierarchyRank(roleName: string): number {
    const normalized =
      typeof roleName === 'string' ? roleName.trim().toUpperCase() : '';
    if (!normalized) return 0;
    if (normalized === 'SUPERADMIN') return 3;
    if (normalized === 'ADMIN') return 2;
    return 1;
  }

  getMaxRoleRank(input?: RoleInput): number {
    const names = this.extractRoleNames(input);
    let maxRank = 0;
    for (const name of names) {
      const rank = this.getRoleHierarchyRank(name);
      if (rank > maxRank) {
        maxRank = rank;
      }
    }
    return maxRank;
  }

  isPrivilegedAdmin(roles?: RoleInput): boolean {
    return this.getMaxRoleRank(roles) >= 2;
  }

  canManageTeam(actor?: RoleInput): boolean {
    if (
      !actor ||
      (typeof actor === 'object' &&
        !Array.isArray(actor) &&
        actor.isActive === false)
    ) {
      return false;
    }
    return this.getMaxRoleRank(actor) >= 2;
  }

  canMutateTarget(actor?: RoleInput, target?: RoleInput): boolean {
    if (!this.canManageTeam(actor)) {
      return false;
    }
    return this.getMaxRoleRank(actor) >= this.getMaxRoleRank(target);
  }

  canAssignRoles(actor?: RoleInput, assignedRoles?: RoleInput): boolean {
    if (!this.canManageTeam(actor)) {
      return false;
    }
    return this.getMaxRoleRank(actor) >= this.getMaxRoleRank(assignedRoles);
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
    if (user.isActive === false) {
      return false;
    }

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    if (this.isPrivilegedAdmin(user.roles)) {
      return true;
    }

    const effective = this.getEffectivePermissions(user);
    return requiredPermissions.every((perm) =>
      effective.has(perm.trim().toLowerCase()),
    );
  }

  hasAnyPermission(
    user: SecurityUserContext,
    requiredPermissions: string[],
  ): boolean {
    if (user.isActive === false) {
      return false;
    }

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    if (this.isPrivilegedAdmin(user.roles)) {
      return true;
    }

    const effective = this.getEffectivePermissions(user);
    return requiredPermissions.some((perm) =>
      effective.has(perm.trim().toLowerCase()),
    );
  }

  hasAllModules(user: SecurityUserContext, requiredModules: string[]): boolean {
    if (user.isActive === false) {
      return false;
    }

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
