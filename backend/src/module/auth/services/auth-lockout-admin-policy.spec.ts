import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  UnauthorizedException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { LocalStrategy } from '../strategies/local.strategy';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { UsersService } from '../../users/users.service';
import { User } from '../../users/entities/user.entity';
import { Cart } from '../../cart/entities/cart.entity';
import { RefreshToken } from '../../users/entities/refresh-token.entity';
import { PasswordResetToken } from '../../users/entities/password-reset-token.entity';
import { HashService } from './hash.service';

describe('BE-EQP02-09: Lockout Policy & Admin Exemption Spec', () => {
  let authService: AuthService;
  let localStrategy: LocalStrategy;
  let jwtStrategy: JwtStrategy;
  let usersService: Partial<UsersService>;

  let mockUserRepository: any;

  const validPassword = 'Password123!';
  const hashedPassword = bcrypt.hashSync(validPassword, 10);

  const createMockUser = (overrides: Partial<User> = {}): User =>
    ({
      id: 'usr-standard-1',
      firstName: 'Carlos',
      lastName: 'Lopez',
      email: 'carlos@company.com',
      passwordHash: hashedPassword,
      isActive: true,
      isBlocked: false,
      mustChangePassword: false,
      failedLoginAttempts: 0,
      lockedUntil: null,
      tokenVersion: 1,
      totalOrders: 0,
      totalSpent: '0.00',
      lastOrderAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      carts: [],
      roles: [{ id: 'role-emp', name: 'EMPLEADO' }] as any,
      refreshTokens: [],
      passwordResetTokens: [],
      addresses: [],
      ...overrides,
    }) as User;

  beforeEach(async () => {
    mockUserRepository = {
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      save: jest.fn().mockImplementation(async (u) => u),
      createQueryBuilder: jest.fn(),
    };

    usersService = {
      unlockUser: jest.fn(async (id: string) => {
        const user = await mockUserRepository.findOne({ where: { id } });
        if (user) {
          user.failedLoginAttempts = 0;
          user.lockedUntil = null;
          user.isBlocked = false;
          user.isActive = true;
          return user;
        }
        return null as any;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        LocalStrategy,
        JwtStrategy,
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: getRepositoryToken(Cart),
          useValue: { save: jest.fn() },
        },
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: { save: jest.fn() },
        },
        {
          provide: getRepositoryToken(PasswordResetToken),
          useValue: { update: jest.fn() },
        },
        {
          provide: JwtService,
          useValue: { signAsync: jest.fn().mockResolvedValue('jwt-token') },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) =>
              key === 'JWT_SECRET' ? 'test-secret' : null,
            ),
          },
        },
        {
          provide: HashService,
          useValue: {
            hashPassword: jest.fn().mockResolvedValue('new-hash'),
            comparePassword: jest
              .fn()
              .mockImplementation((p, h) => bcrypt.compare(p, h)),
          },
        },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
    localStrategy = module.get<LocalStrategy>(LocalStrategy);
    jwtStrategy = module.get<JwtStrategy>(JwtStrategy);

    jest.spyOn(authService['logger'], 'warn').mockImplementation(() => {});
    jest.spyOn(authService['logger'], 'log').mockImplementation(() => {});
  });

  describe('1. Flujo de EMPLEADO y VENDEDOR (Usuarios Ordinarios)', () => {
    it('fallos 1 y 2 incrementan contador sin bloquear; fallo 3 activa bloqueo persistente (423)', async () => {
      const employee = createMockUser({
        roles: [{ id: 'r-emp', name: 'EMPLEADO' }] as any,
        failedLoginAttempts: 0,
      });

      // Intento 1 fallido
      await authService.handleFailedLogin(employee);
      expect(employee.failedLoginAttempts).toBe(1);
      expect(employee.isBlocked).toBe(false);

      // Intento 2 fallido
      await authService.handleFailedLogin(employee);
      expect(employee.failedLoginAttempts).toBe(2);
      expect(employee.isBlocked).toBe(false);

      // Intento 3 fallido: umbral alcanzado
      await expect(authService.handleFailedLogin(employee)).rejects.toThrow(
        HttpException,
      );
      expect(employee.failedLoginAttempts).toBe(3);
      expect(employee.isBlocked).toBe(true);
      expect(employee.lockedUntil).toBeInstanceOf(Date);
    });

    it('un 4to intento con contraseña correcta es rechazado por cuenta bloqueada hasta desbloqueo manual', async () => {
      const lockedEmployee = createMockUser({
        roles: [{ id: 'r-vend', name: 'VENDEDOR' }] as any,
        failedLoginAttempts: 3,
        isBlocked: true,
        lockedUntil: new Date(),
      });

      mockUserRepository.createQueryBuilder.mockReturnValue({
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(lockedEmployee),
      });

      // Intento con password correcto pero cuenta bloqueada
      await expect(
        localStrategy.validate(lockedEmployee.email, validPassword),
      ).rejects.toThrow(HttpException);

      // Desbloqueo administrativo ejecutado por ADMIN
      mockUserRepository.findOne.mockResolvedValue(lockedEmployee);
      const unlocked = await usersService.unlockUser!(lockedEmployee.id, {
        id: 'admin-id',
      });
      expect(unlocked.isBlocked).toBe(false);
      expect(unlocked.failedLoginAttempts).toBe(0);
      expect(unlocked.lockedUntil).toBeNull();

      // Intento posterior con credencial correcta tras desbloqueo
      mockUserRepository.createQueryBuilder.mockReturnValue({
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(unlocked),
      });

      const authenticated = await localStrategy.validate(
        unlocked.email,
        validPassword,
      );
      expect(authenticated.id).toBe(unlocked.id);
    });
  });

  describe('2. Exención de Bloqueo Automático en ADMIN y SUPERADMIN', () => {
    it('3, 4 o más intentos fallidos registran auditoría pero no activan isBlocked', async () => {
      const admin = createMockUser({
        id: 'adm-1',
        email: 'admin@company.com',
        roles: [{ id: 'r-adm', name: 'ADMIN' }] as any,
        failedLoginAttempts: 0,
      });

      // Simular 4 intentos fallidos consecutivos
      for (let i = 1; i <= 4; i++) {
        await authService.handleFailedLogin(admin);
        expect(admin.failedLoginAttempts).toBe(i);
        expect(admin.isBlocked).toBe(false);
        expect(admin.lockedUntil).toBeNull();
      }
    });

    it('siguiente intento con credencial válida autentica y resetea el contador', async () => {
      const superAdmin = createMockUser({
        id: 'super-1',
        email: 'superadmin@company.com',
        roles: [{ id: 'r-sadmin', name: 'SUPERADMIN' }] as any,
        failedLoginAttempts: 5,
        isBlocked: false,
      });

      mockUserRepository.createQueryBuilder.mockReturnValue({
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(superAdmin),
      });

      const user = await localStrategy.validate(
        superAdmin.email,
        validPassword,
      );
      expect(user).toBeDefined();

      await authService.handleSuccessfulLogin(superAdmin);
      expect(superAdmin.failedLoginAttempts).toBe(0);
      expect(superAdmin.lockedUntil).toBeNull();
    });
  });

  describe('3. Respeto al Bloqueo Manual e Inactividad en ADMIN / SUPERADMIN', () => {
    it('un administrador bloqueado manualmente (isBlocked = true) es rechazado en login (423)', async () => {
      const manuallyBlockedAdmin = createMockUser({
        roles: [{ id: 'r-adm', name: 'ADMIN' }] as any,
        isBlocked: true,
      });

      expect(() =>
        authService.checkAccountStatus(manuallyBlockedAdmin),
      ).toThrow(HttpException);
      try {
        authService.checkAccountStatus(manuallyBlockedAdmin);
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.LOCKED);
      }
    });

    it('un administrador inactivo (isActive = false) es rechazado con 401 Unauthorized', async () => {
      const inactiveAdmin = createMockUser({
        roles: [{ id: 'r-adm', name: 'ADMIN' }] as any,
        isActive: false,
      });

      expect(() => authService.checkAccountStatus(inactiveAdmin)).toThrow(
        UnauthorizedException,
      );
    });

    it('un administrador bloqueado manualmente es rechazado en validación JwtStrategy', async () => {
      const blockedAdmin = createMockUser({
        roles: [{ id: 'r-adm', name: 'ADMIN' }] as any,
        isBlocked: true,
      });

      mockUserRepository.findOne.mockResolvedValue(blockedAdmin);

      await expect(
        jwtStrategy.validate({
          sub: blockedAdmin.id,
          tokenVersion: blockedAdmin.tokenVersion,
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('4. Concurrencia, Seguridad y Rate Limiting', () => {
    it('múltiples fallos concurrentes sobre usuario estándar no omiten el bloqueo al 3er fallo', async () => {
      const employee = createMockUser({
        failedLoginAttempts: 0,
      });

      // Ejecución concurrente de 3 fallos simultáneos
      const results = await Promise.allSettled([
        authService.handleFailedLogin(employee),
        authService.handleFailedLogin(employee),
        authService.handleFailedLogin(employee),
      ]);

      expect(employee.failedLoginAttempts).toBe(3);
      expect(employee.isBlocked).toBe(true);
      expect(results.some((r) => r.status === 'rejected')).toBe(true);
    });

    it('los logs de auditoría de seguridad no exponen la contraseña en texto plano', async () => {
      const warnSpy = jest.spyOn(authService['logger'], 'warn');
      const admin = createMockUser({
        roles: [{ id: 'r-adm', name: 'ADMIN' }] as any,
      });

      await authService.handleFailedLogin(admin, {
        ip: '192.168.1.10',
        userAgent: 'Mozilla/5.0',
        correlationId: 'req-corr-123',
      });

      expect(warnSpy).toHaveBeenCalled();
      const logPayload = warnSpy.mock.calls[0][0];
      expect(logPayload).not.toContain(validPassword);
      expect(logPayload).toContain('FAILED_LOGIN_ATTEMPT');
      expect(logPayload).toContain('192.168.1.10');
    });

    it('las respuestas HTTP en credenciales inválidas no revelan la existencia ni rol del usuario', async () => {
      mockUserRepository.createQueryBuilder.mockReturnValue({
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
      });

      await expect(
        localStrategy.validate('nonexistent@company.com', 'wrongpass'),
      ).rejects.toThrow(new UnauthorizedException('Credenciales inválidas'));
    });

    it('rate limiting en login rechaza con HTTP 429 tras exceder el límite permitido', () => {
      const testIdentifier = 'test-ip:test@company.com';
      for (let i = 0; i < 10; i++) {
        authService.checkLoginRateLimit(testIdentifier, 10);
      }

      expect(() => authService.checkLoginRateLimit(testIdentifier, 10)).toThrow(
        new HttpException(
          'Demasiados intentos de inicio de sesión. Por favor intente más tarde.',
          HttpStatus.TOO_MANY_REQUESTS,
        ),
      );
    });
  });
});
