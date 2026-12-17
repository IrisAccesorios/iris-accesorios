import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from '../services/auth.service';
import { User } from '../../users/entities/user.entity';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: any;

  const mockUser: User = {
    id: 'user-uuid-123',
    username: 'juan.perez',
    firstName: 'Juan',
    lastName: 'Pérez',
    email: 'juan@example.com',
    passwordHash: 'hashedpassword',
    isActive: true,
    isBlocked: false,
    mustChangePassword: false,
    failedLoginAttempts: 0,
    lockedUntil: null,
    tokenVersion: 0,
    totalOrders: 0,
    totalSpent: '0.00',
    lastOrderAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    carts: [],
    roles: [{ id: 'role-1', name: 'cliente' }] as any,
    refreshTokens: [],
    passwordResetTokens: [],
    addresses: [],
    modulePermissions: [],
  };

  beforeEach(async () => {
    authService = {
      register: jest.fn().mockResolvedValue({
        id: 'user-uuid-123',
        firstName: 'Juan',
        lastName: 'Pérez',
        email: 'juan@example.com',
        isActive: true,
        mustChangePassword: false,
      }),
      issueAccessToken: jest.fn().mockResolvedValue('access_token_123'),
      issueRefreshToken: jest.fn().mockResolvedValue('refresh_token_123'),
      handleSuccessfulLogin: jest.fn().mockResolvedValue(undefined),
      validateAndRotate: jest.fn().mockResolvedValue({
        access_token: 'new_access_token',
        refresh_token: 'new_refresh_token',
      }),
      revokeAllUserTokens: jest.fn().mockResolvedValue(undefined),
      revokeToken: jest.fn().mockResolvedValue(undefined),
      changePassword: jest.fn().mockResolvedValue(undefined),
      forgotPassword: jest.fn().mockResolvedValue({
        message: 'Si el correo electrónico existe en nuestro sistema...',
      }),
      resetPassword: jest.fn().mockResolvedValue({
        message: 'Contraseña restablecida exitosamente',
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  describe('register', () => {
    it('debe invocar authService.register y retornar el usuario creado', async () => {
      const dto = {
        nombre: 'Juan Pérez',
        email: 'juan@example.com',
        password: 'Password123!',
      };

      const result = await controller.register(dto);

      expect(result).toBeDefined();
      expect(result.email).toBe('juan@example.com');
      expect(authService.register).toHaveBeenCalledWith(dto);
    });
  });

  describe('login', () => {
    it('debe retornar 200 con accessToken, refreshToken, user y flags de cambio de clave', async () => {
      const req = { user: mockUser };
      const dto = { username: 'juan.perez', password: 'Password123!' };

      const result = await controller.login(req, dto);

      expect(result).toBeDefined();
      expect(result.accessToken).toBe('access_token_123');
      expect(result.refreshToken).toBe('refresh_token_123');
      expect(result.mustChangePassword).toBe(false);
      expect(result.user.username).toBe('juan.perez');
      expect(result.user.email).toBe('juan@example.com');
      expect((result.user as any).passwordHash).toBeUndefined();
      expect(authService.issueAccessToken).toHaveBeenCalledWith(mockUser);
      expect(authService.issueRefreshToken).toHaveBeenCalledWith(mockUser.id);

      const firstAccessUser = { ...mockUser, mustChangePassword: true };
      const firstLogin = await controller.login({ user: firstAccessUser }, {
        email: 'juan@example.com',
        password: 'TempPassword1!',
      } as any);
      expect(firstLogin.mustChangePassword).toBe(true);
      expect(firstLogin.user.mustChangePassword).toBe(true);
      expect((firstLogin.user as any).passwordHash).toBeUndefined();
    });
  });

  describe('refresh', () => {
    it('debe invocar validateAndRotate y retornar tokens rotados', async () => {
      const dto = { refreshToken: 'valid_refresh_token' };

      const result = await controller.refresh(dto);

      expect(result).toEqual({
        accessToken: 'new_access_token',
        refreshToken: 'new_refresh_token',
      });
      expect(authService.validateAndRotate).toHaveBeenCalledWith(
        'valid_refresh_token',
      );
    });

    it('debe propagar UnauthorizedException si el token es revocado', async () => {
      authService.validateAndRotate.mockRejectedValue(
        new UnauthorizedException('Token de refresco revocado o invalido'),
      );

      const dto = { refreshToken: 'revoked_token' };

      await expect(controller.refresh(dto)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('logout', () => {
    it('debe invocar revokeToken cuando se provee refreshToken en DTO', async () => {
      const req = { user: { id: 'user-uuid-123' } };
      const dto = { refreshToken: 'active_refresh_token' };

      await controller.logout(req, dto);

      expect(authService.revokeToken).toHaveBeenCalledWith(
        'active_refresh_token',
      );
    });

    it('debe invocar revokeAllUserTokens cuando no se envía DTO', async () => {
      const req = { user: { id: 'user-uuid-123' } };

      await controller.logout(req);

      expect(authService.revokeAllUserTokens).toHaveBeenCalledWith(
        'user-uuid-123',
      );
    });
  });

  describe('changePassword', () => {
    it('debe invocar authService.changePassword y retornar mensaje de éxito', async () => {
      const req = { user: { id: 'user-uuid-123' } };
      const dto = {
        currentPassword: 'OldPass123!',
        newPassword: 'NewSecurePass456!',
      };

      const result = await controller.changePassword(req, dto);

      expect(result).toEqual({
        message: 'Contraseña actualizada exitosamente',
      });
      expect(authService.changePassword).toHaveBeenCalledWith(
        'user-uuid-123',
        'OldPass123!',
        'NewSecurePass456!',
      );
    });
  });

  describe('forgotPassword', () => {
    it('debe invocar authService.forgotPassword', async () => {
      const req = { ip: '127.0.0.1' };
      const dto = { email: 'juan@example.com' };

      const result = await controller.forgotPassword(req, dto);

      expect(result).toEqual({
        message: 'Si el correo electrónico existe en nuestro sistema...',
      });
      expect(authService.forgotPassword).toHaveBeenCalledWith(
        'juan@example.com',
        '127.0.0.1',
      );
    });

    it('debe extraer la IP de cliente desde la cabecera x-forwarded-for si existe (08.04)', async () => {
      const req = {
        ip: '10.0.0.1',
        headers: { 'x-forwarded-for': '203.0.113.195, 10.0.0.1' },
      };
      const dto = { email: 'juan@example.com' };

      const result = await controller.forgotPassword(req, dto);

      expect(result).toHaveProperty('message');
      expect((result as any).token).toBeUndefined();
      expect((result as any).temporaryPassword).toBeUndefined();
      expect(authService.forgotPassword).toHaveBeenCalledWith(
        'juan@example.com',
        '203.0.113.195',
      );
    });
  });

  describe('resetPassword', () => {
    it('debe invocar authService.resetPassword', async () => {
      const dto = {
        token: 'raw_reset_token',
        newPassword: 'NewSecurePass456!',
      };

      const result = await controller.resetPassword(dto);

      expect(result).toEqual({
        message: 'Contraseña restablecida exitosamente',
      });
      expect((result as any).token).toBeUndefined();
      expect((result as any).passwordHash).toBeUndefined();
      expect((result as any).temporaryPassword).toBeUndefined();
      expect(authService.resetPassword).toHaveBeenCalledWith(
        'raw_reset_token',
        'NewSecurePass456!',
      );
    });
  });

  describe('getProfile (GET /auth/me)', () => {
    it('debe retornar datos del usuario autenticado', () => {
      const req = {
        user: {
          id: 'user-uuid-123',
          nombre: 'Juan Pérez',
          email: 'juan@example.com',
          roles: ['cliente'],
          permissions: ['read'],
        },
      };

      const result = controller.getProfile(req);

      expect(result).toEqual({
        user: {
          id: 'user-uuid-123',
          nombre: 'Juan Pérez',
          email: 'juan@example.com',
        },
        roles: ['cliente'],
        permissions: ['read'],
      });
    });
  });

  describe('Alcance de sucursal en login y refresh (no ADMIN vs ADMIN)', () => {
    it('login y refresh devuelven branchId/branchIds/branch para usuario no ADMIN y mantienen contrato intacto para ADMIN', async () => {
      const branchId = '22222222-2222-4222-8222-222222222222';
      authService.resolveUserBranchScope = jest.fn(async (u: any) => {
        const isPriv = u.roles?.some((r: any) => r.name === 'ADMIN');
        if (isPriv) {
          return {
            isPrivileged: true,
            branchId: null,
            assignedBranchId: null,
            branchIds: [],
            branch: null,
          };
        }
        return {
          isPrivileged: false,
          branchId,
          assignedBranchId: branchId,
          branchIds: [branchId],
          branch: { id: branchId, code: 'SUC-01', name: 'Sucursal Central' },
        };
      });
      authService.isPrivilegedUser = jest.fn((u: any) =>
        u.roles?.some((r: any) => r.name === 'ADMIN'),
      );

      const empUser = {
        ...mockUser,
        id: 'emp-uuid-1',
        roles: [{ id: 'r-emp', name: 'EMPLEADO' }],
      };
      const empLogin = await controller.login(
        { user: empUser },
        {
          username: 'emp',
          password: '123',
        },
      );
      expect(empLogin.user.branchId).toBe(branchId);
      expect(empLogin.user.branchIds).toEqual([branchId]);
      expect(empLogin.user.branch).toEqual({
        id: branchId,
        code: 'SUC-01',
        name: 'Sucursal Central',
      });

      const adminUser = {
        ...mockUser,
        id: 'adm-uuid-1',
        roles: [{ id: 'r-adm', name: 'ADMIN' }],
      };
      const adminLogin = await controller.login(
        { user: adminUser },
        {
          username: 'admin',
          password: '123',
        },
      );
      expect(adminLogin.user.branchId).toBeUndefined();
      expect(adminLogin.user.branchIds).toBeUndefined();

      authService.validateAndRotate.mockResolvedValueOnce({
        access_token: 'emp_access',
        refresh_token: 'emp_refresh',
        branchId,
        assignedBranchId: branchId,
        branchIds: [branchId],
        branch: { id: branchId, code: 'SUC-01', name: 'Sucursal Central' },
        user: {
          id: 'emp-uuid-1',
          rol: 'EMPLEADO',
          branchId,
          branchIds: [branchId],
        },
      });
      const empRefresh = await controller.refresh({ refreshToken: 'rt' });
      expect(empRefresh.branchId).toBe(branchId);
      expect(empRefresh.branchIds).toEqual([branchId]);
      expect(empRefresh.user.branchId).toBe(branchId);
    });
  });
});
