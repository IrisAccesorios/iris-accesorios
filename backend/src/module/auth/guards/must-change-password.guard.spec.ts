import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MustChangePasswordGuard } from './must-change-password.guard';
import { JwtAuthGuard } from './jwt-auth.guard';
import { JwtAuthGuard as CommonJwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';
import { AuthorizationService } from '../services/authorization.service';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';

describe('MustChangePasswordGuard y cobertura ERP', () => {
  let guard: MustChangePasswordGuard;

  beforeEach(() => {
    guard = new MustChangePasswordGuard();
  });

  const createMockContext = (
    user?: any,
    url: string = '/products',
    method: string = 'GET',
  ): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user, url, originalUrl: url, method }),
      }),
    }) as unknown as ExecutionContext;

  it('debe permitir el acceso a cualquier ruta si el usuario no tiene el flag mustChangePassword activo', () => {
    const context = createMockContext(
      { mustChangePassword: false },
      '/products',
    );
    expect(guard.canActivate(context)).toBe(true);
  });

  it('debe permitir /auth/change-password, /auth/logout, /auth/me y GET /users/profile cuando mustChangePassword es true', () => {
    for (const [url, method] of [
      ['/api/v1/auth/change-password', 'POST'],
      ['/api/v1/auth/logout', 'POST'],
      ['/api/v1/auth/me', 'GET'],
      ['/api/v1/users/profile', 'GET'],
    ]) {
      const context = createMockContext(
        { mustChangePassword: true },
        url,
        method,
      );
      expect(guard.canActivate(context)).toBe(true);
    }
  });

  it('debe lanzar ForbiddenException (403) en rutas operativas ERP cuando mustChangePassword es true', () => {
    for (const url of [
      '/api/v1/users',
      '/api/v1/roles',
      '/api/v1/pos/sales/checkout',
      '/api/v1/dashboard/overview',
      '/api/v1/inventory',
      '/api/v1/purchases',
      '/api/v1/products',
    ]) {
      const context = createMockContext(
        { mustChangePassword: true },
        url,
        'GET',
      );
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    }
  });

  it('JwtAuthGuard (auth y common), PermissionsGuard y RolesGuard bloquean rutas operativas si mustChangePassword es true', async () => {
    const moduleJwtGuard = new JwtAuthGuard();
    const commonJwtGuard = new CommonJwtAuthGuard();
    const pendingUser = {
      id: 'u-1',
      userId: 'u-1',
      mustChangePassword: true,
      roles: ['ADMIN'],
      permissions: ['*'],
    };

    expect(() =>
      moduleJwtGuard.handleRequest(
        null,
        pendingUser,
        null,
        createMockContext(pendingUser, '/api/v1/users', 'GET'),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      commonJwtGuard.handleRequest(
        null,
        pendingUser,
        null,
        createMockContext(pendingUser, '/api/v1/dashboard/overview', 'GET'),
      ),
    ).toThrow(ForbiddenException);

    expect(
      moduleJwtGuard.handleRequest(
        null,
        pendingUser,
        null,
        createMockContext(pendingUser, '/api/v1/auth/change-password', 'POST'),
      ),
    ).toBe(pendingUser);

    const reflector = new Reflector();
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: string) => {
        if (key === PERMISSIONS_KEY) return ['users:read'];
        if (key === ROLES_KEY) return ['ADMIN'];
        return undefined;
      });

    const permGuard = new PermissionsGuard(
      reflector,
      undefined,
      new AuthorizationService(),
    );
    const rolesGuard = new RolesGuard(reflector);

    await expect(
      permGuard.canActivate(
        createMockContext(pendingUser, '/api/v1/users', 'GET'),
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(() =>
      rolesGuard.canActivate(
        createMockContext(pendingUser, '/api/v1/users', 'POST'),
      ),
    ).toThrow(ForbiddenException);
  });
});
