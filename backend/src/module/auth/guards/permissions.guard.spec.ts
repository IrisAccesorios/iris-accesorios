import { Reflector } from '@nestjs/core';
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { PermissionsGuard } from './permissions.guard';
import { AuthorizationService } from '../services/authorization.service';

describe('PermissionsGuard (BE-EQP02-06)', () => {
  let guard: PermissionsGuard;
  let reflector: Reflector;
  let authService: AuthorizationService;

  beforeEach(() => {
    reflector = new Reflector();
    authService = new AuthorizationService();
    guard = new PermissionsGuard(reflector, undefined, authService);
  });

  const createMockContext = (user?: any): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  it('permite acceso si la ruta no exige permisos ni modulos', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const context = createMockContext({ userId: 'u1' });
    expect(await guard.canActivate(context)).toBe(true);
  });

  it('lanza 401 Unauthorized si la peticion no tiene usuario autenticado', async () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['dashboard:read'])
      .mockReturnValueOnce(undefined);

    const context = createMockContext(undefined);
    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('concede bypass total si el usuario posee rol ADMIN o SUPERADMIN', async () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['pos:checkout', 'inventory:adjust'])
      .mockReturnValueOnce(['pos']);

    const context = createMockContext({
      userId: 'admin-1',
      roles: ['ADMIN'],
      permissions: [],
      modulePermissions: [],
    });
    expect(await guard.canActivate(context)).toBe(true);
  });

  it('permite acceso a modulo declarado con @RequireModule si el integrante lo tiene asignado', async () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(['dashboard']);

    const context = createMockContext({
      userId: 'emp-1',
      roles: ['EMPLEADO'],
      modulePermissions: ['dashboard'],
      permissions: ['dashboard:read'],
    });
    expect(await guard.canActivate(context)).toBe(true);
  });

  it('lanza 403 Forbidden si el modulo declarado en @RequireModule no esta asignado', async () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce(['orders']);

    const context = createMockContext({
      userId: 'emp-1',
      roles: ['EMPLEADO'],
      modulePermissions: ['dashboard'],
      permissions: ['dashboard:read'],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('permite acceso cuando el usuario posee todos los permisos canonicos requeridos', async () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['suppliers:read', 'suppliers:create'])
      .mockReturnValueOnce(undefined);

    const context = createMockContext({
      userId: 'emp-1',
      roles: ['EMPLEADO'],
      permissions: ['suppliers:read', 'suppliers:create'],
    });
    expect(await guard.canActivate(context)).toBe(true);
  });

  it('lanza 403 Forbidden si falta al menos un permiso atómico', async () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['suppliers:read', 'suppliers:delete'])
      .mockReturnValueOnce(undefined);

    const context = createMockContext({
      userId: 'emp-1',
      roles: ['EMPLEADO'],
      permissions: ['suppliers:read'],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rechaza coincidencias parciales o conversiones ambiguas', async () => {
    // Prohibicion de startsWith o conversiones ambiguas
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(['dashboard:read'])
      .mockReturnValueOnce(undefined);

    const context = createMockContext({
      userId: 'emp-1',
      roles: ['EMPLEADO'],
      permissions: ['dashboard_read', 'dashboard'],
    });
    await expect(guard.canActivate(context)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
