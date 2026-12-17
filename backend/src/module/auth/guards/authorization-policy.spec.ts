import { Reflector } from '@nestjs/core';
import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { AuthorizationService } from '../services/authorization.service';
import { MODULE_DEFINITIONS } from '../../permissions/constants/module-catalog.constant';
import { ModuleCode } from '../../users/enums/module-code.enum';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { REQUIRE_MODULE_KEY } from '../decorators/require-module.decorator';
import { ROLES_KEY } from '../decorators/roles.decorator';

describe('Politica Central de Autorizacion y Seguridad EQP02 (BE-EQP02-06)', () => {
  let permissionsGuard: PermissionsGuard;
  let rolesGuard: RolesGuard;
  let jwtStrategy: JwtStrategy;
  let authorizationService: AuthorizationService;
  let reflector: Reflector;
  let mockUserRepository: any;
  let mockConfigService: any;

  beforeEach(() => {
    reflector = new Reflector();
    authorizationService = new AuthorizationService();
    permissionsGuard = new PermissionsGuard(
      reflector,
      undefined,
      authorizationService,
    );
    rolesGuard = new RolesGuard(reflector);

    mockUserRepository = {
      findOne: jest.fn(),
    };
    mockConfigService = {
      get: jest.fn().mockReturnValue('test-secret'),
    };

    jwtStrategy = new JwtStrategy(
      mockConfigService,
      mockUserRepository,
      authorizationService,
    );
  });

  const createMockContext = (
    user?: any,
    handlerMetadata?: {
      permissions?: string[];
      modules?: string[];
      roles?: string[];
    },
    classMetadata?: {
      permissions?: string[];
      modules?: string[];
      roles?: string[];
    },
  ): ExecutionContext => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockImplementation((key: string) => {
        if (key === PERMISSIONS_KEY) {
          return handlerMetadata?.permissions ?? classMetadata?.permissions;
        }
        if (key === REQUIRE_MODULE_KEY) {
          return handlerMetadata?.modules ?? classMetadata?.modules;
        }
        if (key === ROLES_KEY) {
          return handlerMetadata?.roles ?? classMetadata?.roles;
        }
        return undefined;
      });

    return {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  describe('1. Perfiles Operativos (Dashboard + Proveedores vs otros 9 modulos)', () => {
    it('permite acceso unicamente a Dashboard y Proveedores y deniega con 403 a los otros 9 modulos', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-op-1',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: ModuleCode.DASHBOARD },
          { moduleCode: ModuleCode.SUPPLIERS },
        ],
      });

      const user = await jwtStrategy.validate({
        sub: 'user-op-1',
        tokenVersion: 1,
      });

      // Acceso concedido a Dashboard y Proveedores
      const ctxDash = createMockContext(user, {
        permissions: ['dashboard:read'],
      });
      expect(await permissionsGuard.canActivate(ctxDash)).toBe(true);

      const ctxSuppliers = createMockContext(user, {
        permissions: ['suppliers:create'],
      });
      expect(await permissionsGuard.canActivate(ctxSuppliers)).toBe(true);

      // Bloqueo con 403 en los otros 9 modulos
      const otherModules = MODULE_DEFINITIONS.filter(
        (m) =>
          m.code !== ModuleCode.DASHBOARD && m.code !== ModuleCode.SUPPLIERS,
      );

      expect(otherModules).toHaveLength(9);

      for (const mod of otherModules) {
        const firstPerm = mod.atomicPermissions[0];
        const ctxOther = createMockContext(user, { permissions: [firstPerm] });
        await expect(permissionsGuard.canActivate(ctxOther)).rejects.toThrow(
          ForbiddenException,
        );

        const ctxMod = createMockContext(user, { modules: [mod.code] });
        await expect(permissionsGuard.canActivate(ctxMod)).rejects.toThrow(
          ForbiddenException,
        );
      }
    });
  });

  describe('2. Cero Herencia por Rol Visual', () => {
    it('un usuario con rol EMPLEADO o VENDEDOR sin modulos asignados recibe 403 en toda ruta protegida', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-no-modules',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [],
      });

      const user = await jwtStrategy.validate({
        sub: 'user-no-modules',
        tokenVersion: 1,
      });

      const ctxProtected = createMockContext(user, {
        permissions: ['dashboard:read'],
      });
      await expect(permissionsGuard.canActivate(ctxProtected)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('cambiar el rol visual (EMPLEADO <-> VENDEDOR) no altera los permisos efectivos', async () => {
      const permsEmp = authorizationService.resolvePermissions(
        ['EMPLEADO'],
        ['dashboard'],
      );
      const permsVend = authorizationService.resolvePermissions(
        ['VENDEDOR'],
        ['dashboard'],
      );

      expect(Array.from(permsEmp)).toEqual(Array.from(permsVend));
    });
  });

  describe('3. Bypass Administrativo Seguro y Rechazo de Claims Falsos', () => {
    it('concede acceso total irrestricto a ADMIN y SUPERADMIN validados en BD', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'admin-db-1',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ name: 'ADMIN' }],
        modulePermissions: [],
      });

      const adminUser = await jwtStrategy.validate({
        sub: 'admin-db-1',
        tokenVersion: 1,
      });

      for (const mod of MODULE_DEFINITIONS) {
        const ctx = createMockContext(adminUser, {
          permissions: [mod.atomicPermissions[0]],
        });
        expect(await permissionsGuard.canActivate(ctx)).toBe(true);
      }
    });

    it('rechaza con 403 intento de escalamiento cuando claim de JWT declara role: ADMIN pero en BD es EMPLEADO', async () => {
      // Validacion de roles contra BD
      mockUserRepository.findOne.mockResolvedValue({
        id: 'impostor-1',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [],
      });

      const spoofedJwt = {
        sub: 'impostor-1',
        tokenVersion: 1,
        role: 'ADMIN',
        rol: 'ADMIN',
      };

      const userFromJwt = await jwtStrategy.validate(spoofedJwt);

      const ctxAdminOnly = createMockContext(userFromJwt, {
        roles: ['ADMIN', 'SUPERADMIN'],
      });
      expect(() => rolesGuard.canActivate(ctxAdminOnly)).toThrow(
        ForbiddenException,
      );
    });
  });

  describe('4. Revocacion Inmediata y Estado de Cuenta (401 vs 403)', () => {
    it('invalida sesion con 401 si tokenVersion esta desfasado tras revocacion', async () => {
      // Validacion de tokenVersion contra BD
      mockUserRepository.findOne.mockResolvedValue({
        id: 'revoked-user',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 2, // incrementado en BD
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [],
      });

      await expect(
        jwtStrategy.validate({ sub: 'revoked-user', tokenVersion: 1 }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('devuelve 401 si la cuenta esta bloqueada o tiene baja logica', async () => {
      mockUserRepository.findOne.mockResolvedValueOnce({
        id: 'blocked-user',
        isActive: true,
        isBlocked: true,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
      });
      await expect(
        jwtStrategy.validate({ sub: 'blocked-user', tokenVersion: 1 }),
      ).rejects.toThrow(UnauthorizedException);

      mockUserRepository.findOne.mockResolvedValueOnce({
        id: 'deleted-user',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: new Date(),
      });
      await expect(
        jwtStrategy.validate({ sub: 'deleted-user', tokenVersion: 1 }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('5. Precedencia y Operaciones Sensibles', () => {
    it('un usuario con modulo team recibe 403 al intentar operaciones protegidas con @Roles(ADMIN, SUPERADMIN)', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'team-operator',
        isActive: true,
        isBlocked: false,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [{ moduleCode: ModuleCode.TEAM }],
      });

      const user = await jwtStrategy.validate({
        sub: 'team-operator',
        tokenVersion: 1,
      });

      // Puede consultar equipo (users:read)
      const ctxRead = createMockContext(user, { permissions: ['users:read'] });
      expect(await permissionsGuard.canActivate(ctxRead)).toBe(true);

      // Bloqueado en operacion sensible que requiere @Roles('ADMIN', 'SUPERADMIN')
      const ctxSensitive = createMockContext(user, {
        roles: ['ADMIN', 'SUPERADMIN'],
      });
      expect(() => rolesGuard.canActivate(ctxSensitive)).toThrow(
        ForbiddenException,
      );
    });

    it('evalua metadata a nivel de handler con precedencia sobre la clase', async () => {
      const user = {
        userId: 'u1',
        roles: ['EMPLEADO'],
        permissions: ['dashboard:read'],
      };

      // Clase requiere 'inventory:read', pero handler requiere 'dashboard:read'
      const ctx = createMockContext(
        user,
        { permissions: ['dashboard:read'] },
        { permissions: ['inventory:read'] },
      );
      expect(await permissionsGuard.canActivate(ctx)).toBe(true);
    });
  });
});
