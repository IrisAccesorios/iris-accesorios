import { Injectable } from '@nestjs/common';
import { ModuleCode } from '../../users/enums/module-code.enum';
import {
  ALL_CANONICAL_PERMISSIONS,
  MODULE_TO_PERMISSIONS_MAP,
  normalizeModuleCode,
} from '../constants/module-catalog.constant';
import {
  UserPermissionsProfileDto,
  UserSummaryDto,
} from '../dto/user-permissions-profile.dto';

export type RoleInput = string | { name?: string; id?: string };

export interface ResolvePermissionsResult {
  isPrivileged: boolean;
  assignedModules: ModuleCode[];
  resolvedPermissions: string[];
  visualRoles: string[];
}

@Injectable()
export class PermissionsResolverService {
  private readonly privilegedRoles: ReadonlySet<string> = new Set([
    'ADMIN',
    'SUPERADMIN',
  ]);

  isPrivilegedAdmin(roles?: RoleInput[] | null): boolean {
    if (!roles || !Array.isArray(roles) || roles.length === 0) {
      return false;
    }

    return roles.some((role) => {
      const name = typeof role === 'string' ? role : role?.name;
      if (!name || typeof name !== 'string') return false;
      return this.privilegedRoles.has(name.trim().toUpperCase());
    });
  }

  extractVisualRoles(roles?: RoleInput[] | null): string[] {
    if (!roles || !Array.isArray(roles)) return [];
    const names = roles
      .map((r) => (typeof r === 'string' ? r : r?.name))
      .filter((n): n is string => Boolean(n && typeof n === 'string'))
      .map((n) => n.trim());
    return Array.from(new Set(names));
  }

  resolveModulePermissions(
    roles?: RoleInput[] | null,
    moduleCodes?: string[] | null,
  ): ResolvePermissionsResult {
    const isPrivileged = this.isPrivilegedAdmin(roles);
    const visualRoles = this.extractVisualRoles(roles);

    if (isPrivileged) {
      const assignedModules = Object.keys(
        MODULE_TO_PERMISSIONS_MAP,
      ) as ModuleCode[];
      return {
        isPrivileged: true,
        assignedModules,
        resolvedPermissions: [...ALL_CANONICAL_PERMISSIONS],
        visualRoles,
      };
    }

    // Roles no privilegiados (EMPLEADO, VENDEDOR) poseen 0 permisos por herencia
    if (
      !moduleCodes ||
      !Array.isArray(moduleCodes) ||
      moduleCodes.length === 0
    ) {
      return {
        isPrivileged: false,
        assignedModules: [],
        resolvedPermissions: [],
        visualRoles,
      };
    }

    const assignedModulesSet = new Set<ModuleCode>();
    for (const raw of moduleCodes) {
      const normalized = normalizeModuleCode(raw);
      if (normalized) {
        assignedModulesSet.add(normalized);
      }
    }

    const assignedModules = Array.from(assignedModulesSet);
    const permissionsSet = new Set<string>();

    for (const moduleCode of assignedModules) {
      const perms = MODULE_TO_PERMISSIONS_MAP[moduleCode] || [];
      for (const p of perms) {
        permissionsSet.add(p);
      }
    }

    return {
      isPrivileged: false,
      assignedModules,
      resolvedPermissions: Array.from(permissionsSet),
      visualRoles,
    };
  }

  formatUserPermissionsProfile(
    user: any,
    roles?: RoleInput[] | null,
    moduleCodes?: string[] | null,
  ): UserPermissionsProfileDto {
    const { isPrivileged, assignedModules, resolvedPermissions, visualRoles } =
      this.resolveModulePermissions(roles, moduleCodes);

    const safeUser: UserSummaryDto = {
      id: user?.id || user?.userId || '',
      email: user?.email || '',
      firstName: user?.firstName || user?.first_name || undefined,
      lastName: user?.lastName || user?.last_name || undefined,
      phone: user?.phone ?? null,
      isActive: user?.isActive ?? user?.is_active ?? undefined,
    };

    return {
      isPrivileged,
      assignedModules,
      resolvedPermissions,
      visualRoles,
      user: safeUser,
    };
  }
}
