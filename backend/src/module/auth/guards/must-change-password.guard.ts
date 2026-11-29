import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';

export function assertPasswordChangeNotPending(
  context: ExecutionContext,
  userOverride?: any,
): boolean {
  const request = context?.switchToHttp?.()?.getRequest?.();
  const user = userOverride ?? request?.user;
  const url: string = request?.originalUrl || request?.url || '';
  const method: string = String(request?.method || '').toUpperCase();

  if (user && user.mustChangePassword) {
    const isAllowedAuthRoute =
      url.includes('/auth/change-password') ||
      url.includes('/auth/logout') ||
      url.includes('/auth/me');
    const isAllowedProfileRead =
      url.includes('/users/profile') && method === 'GET';

    if (isAllowedAuthRoute || isAllowedProfileRead) {
      return true;
    }

    throw new ForbiddenException(
      'Debe cambiar su contraseña antes de realizar cualquier otra operación en la plataforma',
    );
  }

  return true;
}

@Injectable()
export class MustChangePasswordGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    return assertPasswordChangeNotPending(context);
  }
}
