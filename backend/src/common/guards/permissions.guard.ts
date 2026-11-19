// src/common/guards/permissions.guard.ts
import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  PERMISSIONS_KEY,
  REQUIRE_ANY_PERMISSION_KEY,
} from '../decorators/permissions.decorator';

export { PERMISSIONS_KEY, REQUIRE_ANY_PERMISSION_KEY };

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(
      PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    const requiredAny = this.reflector.getAllAndOverride<string[]>(
      REQUIRE_ANY_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Si el endpoint no declara permisos requeridos ni requerimiento any, pasa
    if (
      (!required || required.length === 0) &&
      (!requiredAny || requiredAny.length === 0)
    ) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();
    if (!user) {
      throw new ForbiddenException('Acceso denegado: Usuario no autenticado');
    }

    // Si el usuario posee rol ADMIN o SUPERADMIN, conceder acceso total automáticamente
    const userRoles: string[] = Array.isArray(user.roles)
      ? user.roles.map((r: any) => (typeof r === 'string' ? r : r?.name || ''))
      : user.rol
        ? [user.rol]
        : [];

    if (
      userRoles.includes('ADMIN') ||
      userRoles.includes('SUPERADMIN') ||
      user.rol === 'ADMIN' ||
      user.rol === 'SUPERADMIN'
    ) {
      return true;
    }

    const userPermissions = user.permissions || [];
    const checkMatch = (p: string) => {
      if (userPermissions.includes(p)) return true;
      const normalizedReq = p.toLowerCase().replace(/_/g, ':');
      const upperReq = p.toUpperCase().replace(/:/g, '_');
      return (
        userPermissions.includes(normalizedReq) ||
        userPermissions.includes(upperReq)
      );
    };

    if (requiredAny && requiredAny.length > 0) {
      const hasAny = requiredAny.some(checkMatch);
      if (!hasAny) {
        throw new ForbiddenException('No tienes permisos para esta acción');
      }
    }

    if (required && required.length > 0) {
      const hasAll = required.every(checkMatch);
      if (!hasAll) {
        throw new ForbiddenException('No tienes permisos para esta acción');
      }
    }

    return true;
  }
}
