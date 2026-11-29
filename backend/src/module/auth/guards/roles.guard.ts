import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { assertPasswordChangeNotPending } from './must-change-password.guard';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // 401 Unauthorized cuando la peticion no incluye usuario autenticado
    if (!user) {
      throw new UnauthorizedException('Acceso no autorizado: Usuario no autenticado');
    }

    assertPasswordChangeNotPending(context, user);

    // Roles validados contra BD inyectados por JwtStrategy
    const userRoles: string[] = Array.isArray(user.roles)
      ? user.roles.map((r: any) =>
          (typeof r === 'string' ? r : r?.name || '').trim().toUpperCase(),
        )
      : user.rol
        ? [String(user.rol).trim().toUpperCase()]
        : [];

    const normalizedRequired = requiredRoles.map((r) =>
      r.trim().toUpperCase(),
    );

    const hasRole = normalizedRequired.some((role) =>
      userRoles.includes(role),
    );

    if (!hasRole) {
      throw new ForbiddenException(
        `Acceso denegado: Se requiere uno de los roles autorizados: ${requiredRoles.join(', ')}`,
      );
    }

    return true;
  }
}
