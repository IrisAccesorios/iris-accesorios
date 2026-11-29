import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UsersService } from '../../users/users.service';
import {
  PERMISSIONS_KEY,
  REQUIRE_ANY_PERMISSION_KEY,
} from '../decorators/permissions.decorator';
import { REQUIRE_MODULE_KEY } from '../decorators/require-module.decorator';
import { AuthorizationService } from '../services/authorization.service';
import { normalizeModuleCode } from '../../permissions/constants/module-catalog.constant';
import { assertPasswordChangeNotPending } from './must-change-password.guard';

@Injectable()
export class PermissionsGuard implements CanActivate {
  private readonly fallbackAuthService = new AuthorizationService();

  constructor(
    private readonly reflector: Reflector,
    @Optional()
    private readonly usersService?: UsersService,
    @Optional()
    private readonly authorizationService?: AuthorizationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rawPermissions = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const rawModules = this.reflector.getAllAndOverride<string[]>(
      REQUIRE_MODULE_KEY,
      [context.getHandler(), context.getClass()],
    );

    const rawAnyPermissions = this.reflector.getAllAndOverride<string[]>(
      REQUIRE_ANY_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    const requiredPermissions =
      Array.isArray(rawPermissions) && rawPermissions.length > 0
        ? rawPermissions.filter((p) => typeof p === 'string' && p.trim().length > 0)
        : [];

    const requiredModules =
      Array.isArray(rawModules) && rawModules.length > 0
        ? rawModules.filter((m) => typeof m === 'string' && normalizeModuleCode(m) !== null)
        : [];

    const requiredAnyPermissions =
      Array.isArray(rawAnyPermissions) && rawAnyPermissions.length > 0
        ? rawAnyPermissions.filter((p) => typeof p === 'string' && p.trim().length > 0)
        : [];

    const hasRequiredPermissions = requiredPermissions.length > 0;
    const hasRequiredModules = requiredModules.length > 0;
    const hasRequiredAnyPermissions = requiredAnyPermissions.length > 0;

    if (!hasRequiredPermissions && !hasRequiredModules && !hasRequiredAnyPermissions) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // 401 Unauthorized cuando no existe usuario autenticado valido
    if (!user || (!user.userId && !user.id)) {
      throw new UnauthorizedException('Acceso no autorizado: Usuario no autenticado');
    }

    assertPasswordChangeNotPending(context, user);

    const authService = this.authorizationService || this.fallbackAuthService;

    // Bypass administrativo total para ADMIN y SUPERADMIN basado en roles reales de BD
    const userRoles: string[] = Array.isArray(user.roles)
      ? user.roles.map((r: any) => (typeof r === 'string' ? r : r?.name || ''))
      : user.rol
        ? [user.rol]
        : [];

    if (authService.isPrivilegedAdmin(userRoles)) {
      return true;
    }

    let userPermissions: string[] = user.permissions || [];
    let userModules: string[] = user.modulePermissions || [];

    // Fallback de compatibilidad si el usuario en request no contiene permisos precargados
    if (
      userPermissions.length === 0 &&
      userModules.length === 0 &&
      this.usersService
    ) {
      const userDetail = await this.usersService.findOne(user.userId || user.id);
      if (userDetail) {
        const detailRoles = (userDetail.roles || []).map(
          (r: any) => (typeof r === 'string' ? r : r?.name || ''),
        );
        if (authService.isPrivilegedAdmin(detailRoles)) {
          return true;
        }
        userPermissions = userDetail.permissions || [];
        userModules = (userDetail.modulePermissions || []).map(
          (mp: any) => mp.moduleCode || mp,
        );
      }
    }

    const userContext = {
      userId: user.userId || user.id,
      roles: userRoles,
      modulePermissions: userModules,
      permissions: userPermissions,
      tokenVersion: user.tokenVersion,
    };

    if (hasRequiredModules) {
      const canAccess = authService.hasAllModules(userContext, requiredModules!);
      if (!canAccess) {
        throw new ForbiddenException(
          'Acceso denegado: No tienes permisos para acceder a este módulo',
        );
      }
    }

    if (hasRequiredPermissions) {
      // Comparacion exacta de permiso canonico: prohibe startsWith o conversiones ambiguas
      const canAccess = authService.hasAllPermissions(
        userContext,
        requiredPermissions!,
      );
      if (!canAccess) {
        throw new ForbiddenException(
          'Acceso denegado: No tienes permisos suficientes para realizar esta acción',
        );
      }
    }

    if (hasRequiredAnyPermissions) {
      const userPermSet = new Set(
        userPermissions.map((p: string) => p.toLowerCase().trim()),
      );
      const hasAny = requiredAnyPermissions.some((perm) =>
        userPermSet.has(perm.toLowerCase().trim()),
      );
      if (!hasAny) {
        throw new ForbiddenException(
          'Acceso denegado: No tienes permisos suficientes para realizar esta acción',
        );
      }
    }

    return true;
  }
}
