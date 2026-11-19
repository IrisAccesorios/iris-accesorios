import { Reflector } from '@nestjs/core';
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { RolesGuard } from './roles.guard';

describe('RolesGuard (BE-EQP02-06)', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  const createMockContext = (user?: any): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  it('permite acceso si la ruta no exige roles', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const context = createMockContext({ roles: ['EMPLEADO'] });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('lanza 401 Unauthorized si no hay usuario autenticado en la peticion', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
    const context = createMockContext(undefined);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('permite acceso si el usuario posee el rol administrativo requerido', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(['ADMIN', 'SUPERADMIN']);
    const context = createMockContext({ roles: ['SUPERADMIN'] });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('lanza 403 Forbidden si el rol del usuario no coincide con el requerido', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue(['ADMIN', 'SUPERADMIN']);
    const context = createMockContext({ roles: ['EMPLEADO'] });
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
