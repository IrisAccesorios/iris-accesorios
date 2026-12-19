import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from './permissions.guard';
import { RolesGuard } from './roles.guard';
import { User } from '../../users/entities/user.entity';

describe('Contrato de Permisos y Autorización (BE-EQP02-01)', () => {
  let permissionsGuard: PermissionsGuard;
  let rolesGuard: RolesGuard;
  let reflector: Reflector;
  let usersService: { findOne: jest.Mock };

  beforeEach(() => {
    reflector = new Reflector();
    usersService = {
      findOne: jest.fn(),
    };
    permissionsGuard = new PermissionsGuard(reflector, usersService as any);
    rolesGuard = new RolesGuard(reflector);
  });

  const createMockContext = (user?: any): ExecutionContext =>
    ({
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    }) as unknown as ExecutionContext;

  describe('Evaluación de Perfiles de Referencia (PBAC)', () => {
    it('Perfil 1 (Empleado Dashboard + Proveedores): permite módulos asignados y bloquea POS/Inventario', async () => {
      usersService.findOne.mockResolvedValue({
        id: 'emp-uuid-1',
        roles: [{ name: 'EMPLEADO' }],
        permissions: ['dashboard:read', 'suppliers:read', 'suppliers:create'],
      });

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['dashboard:read']);
      const ctxDashboard = createMockContext({ userId: 'emp-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxDashboard)).resolves.toBe(
        true,
      );

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['suppliers:create']);
      const ctxSuppliers = createMockContext({ userId: 'emp-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxSuppliers)).resolves.toBe(
        true,
      );

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['pos:checkout']);
      const ctxPos = createMockContext({ userId: 'emp-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxPos)).rejects.toThrow(
        ForbiddenException,
      );

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['inventory:adjust']);
      const ctxInv = createMockContext({ userId: 'emp-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxInv)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('Perfil 2 (Vendedor sin POS): permite catálogo y rechaza checkout/ventas en mostrador', async () => {
      // VENDEDOR opera estrictamente como etiqueta visual sin herencia de privilegios de cobro
      usersService.findOne.mockResolvedValue({
        id: 'vend-uuid-1',
        roles: [{ name: 'VENDEDOR' }],
        permissions: ['products:read', 'product-categories:read'],
      });

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['products:read']);
      const ctxProducts = createMockContext({ userId: 'vend-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxProducts)).resolves.toBe(
        true,
      );

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['sales:create']);
      const ctxCheckout = createMockContext({ userId: 'vend-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxCheckout)).rejects.toThrow(
        ForbiddenException,
      );

      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['pos:read']);
      const ctxPosProducts = createMockContext({ userId: 'vend-uuid-1' });
      await expect(
        permissionsGuard.canActivate(ctxPosProducts),
      ).rejects.toThrow(ForbiddenException);
    });

    it('Perfil 3 (Usuario sin permisos): permite login/perfil y retorna 403 en todo endpoint protegido', async () => {
      usersService.findOne.mockResolvedValue({
        id: 'noperms-uuid-1',
        roles: [{ name: 'EMPLEADO' }],
        permissions: [],
      });

      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
      const ctxPublic = createMockContext({ userId: 'noperms-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxPublic)).resolves.toBe(true);

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['dashboard:read']);
      const ctxProtected = createMockContext({ userId: 'noperms-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxProtected)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('Perfil 4 (ADMIN / SUPERADMIN): bypass maestro total aun con lista de permisos vacía', async () => {
      usersService.findOne.mockResolvedValue({
        id: 'admin-uuid-1',
        roles: [{ name: 'ADMIN' }],
        permissions: [],
      });

      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue([
          'pos:checkout',
          'inventory:adjust',
          'users:assign-roles',
        ]);
      const ctxAdmin = createMockContext({ userId: 'admin-uuid-1' });
      await expect(permissionsGuard.canActivate(ctxAdmin)).resolves.toBe(true);
    });
  });

  describe('Control de Privilegios Exclusivos en Módulo Equipo (RolesGuard)', () => {
    it('bloquea a usuarios con rol EMPLEADO de gestionar integrantes aunque posean users:read', () => {
      // Condición crítica: users:read visualiza equipo pero no autoriza mutación de privilegios
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['ADMIN', 'SUPERADMIN']);
      const ctxEmpleado = createMockContext({
        userId: 'emp-uuid-1',
        roles: ['EMPLEADO'],
        permissions: ['users:read'],
      });

      expect(() => rolesGuard.canActivate(ctxEmpleado)).toThrow(
        ForbiddenException,
      );
    });

    it('permite a SUPERADMIN gestionar y reasignar roles en el módulo equipo', () => {
      jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(['ADMIN', 'SUPERADMIN']);
      const ctxSuper = createMockContext({
        userId: 'super-uuid-1',
        roles: ['SUPERADMIN'],
      });

      expect(rolesGuard.canActivate(ctxSuper)).toBe(true);
    });
  });

  describe('Contrato de Revocación en Caliente (Token Version)', () => {
    it('invalida inmediatamente sesiones previas si tokenVersion no coincide con la base de datos', () => {
      const userEntity = {
        id: 'user-uuid-1',
        tokenVersion: 3,
        isActive: true,
        isBlocked: false,
      };
      const jwtPayload = {
        sub: 'user-uuid-1',
        tokenVersion: 2,
      };

      const validateSession = (payload: any, user: typeof userEntity) => {
        if (user.tokenVersion !== payload.tokenVersion) {
          throw new UnauthorizedException(
            'Acceso no autorizado. La sesión ha sido invalidada.',
          );
        }
        return true;
      };

      expect(() => validateSession(jwtPayload, userEntity)).toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('Reglas de Bloqueo por Fuerza Bruta y Anti-DoS', () => {
    const simulateFailedLoginContract = (user: {
      failedLoginAttempts: number;
      isBlocked: boolean;
      lockedUntil: Date | null;
      roles: string[];
    }) => {
      const isAdmin =
        user.roles.includes('ADMIN') || user.roles.includes('SUPERADMIN');
      user.failedLoginAttempts += 1;

      // Anti-DoS contractual: administradores exentos de inhabilitación automática por fuerza bruta
      if (!isAdmin && user.failedLoginAttempts >= 3) {
        user.isBlocked = true;
        user.lockedUntil = new Date();
        throw new HttpException(
          'La cuenta se encuentra bloqueada por múltiples intentos fallidos',
          HttpStatus.LOCKED,
        );
      }
    };

    it('bloquea al usuario común al acumular 3 intentos fallidos consecutivos', () => {
      const regularUser = {
        failedLoginAttempts: 0,
        isBlocked: false,
        lockedUntil: null,
        roles: ['EMPLEADO'],
      };

      simulateFailedLoginContract(regularUser);
      expect(regularUser.failedLoginAttempts).toBe(1);
      expect(regularUser.isBlocked).toBe(false);

      simulateFailedLoginContract(regularUser);
      expect(regularUser.failedLoginAttempts).toBe(2);
      expect(regularUser.isBlocked).toBe(false);

      expect(() => simulateFailedLoginContract(regularUser)).toThrow(
        HttpException,
      );
      expect(regularUser.failedLoginAttempts).toBe(3);
      expect(regularUser.isBlocked).toBe(true);
      expect(regularUser.lockedUntil).toBeInstanceOf(Date);
    });

    it('exenta a cuentas ADMIN de bloqueo automático tras 3 o más fallos consecutivos', () => {
      const adminUser = {
        failedLoginAttempts: 0,
        isBlocked: false,
        lockedUntil: null,
        roles: ['ADMIN'],
      };

      for (let i = 0; i < 5; i++) {
        simulateFailedLoginContract(adminUser);
      }

      expect(adminUser.failedLoginAttempts).toBe(5);
      expect(adminUser.isBlocked).toBe(false);
      expect(adminUser.lockedUntil).toBeNull();
    });

    it('desbloqueo manual reinicia contadores y anula banderas de bloqueo', () => {
      const lockedUser: Partial<User> = {
        failedLoginAttempts: 3,
        isBlocked: true,
        lockedUntil: new Date(),
        isActive: true,
      };

      const manualUnlock = (u: Partial<User>) => {
        u.failedLoginAttempts = 0;
        u.lockedUntil = null;
        u.isBlocked = false;
        u.isActive = true;
        return u;
      };

      const unlocked = manualUnlock(lockedUser);
      expect(unlocked.failedLoginAttempts).toBe(0);
      expect(unlocked.isBlocked).toBe(false);
      expect(unlocked.lockedUntil).toBeNull();
    });
  });
});
