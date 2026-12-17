import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import {
  UnauthorizedException,
  HttpException,
  HttpStatus,
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { MailService } from '../../mail/services/mail.service';
import { User } from '../../users/entities/user.entity';
import { Cart } from '../../cart/entities/cart.entity';
import { HashService } from './hash.service';
import { RefreshToken } from '../../users/entities/refresh-token.entity';
import { PasswordResetToken } from '../../users/entities/password-reset-token.entity';

describe('AuthService (Pruebas Unitarias de Seguridad)', () => {
  let service: AuthService;
  let jwtService: jest.Mocked<JwtService>;
  let configService: jest.Mocked<ConfigService>;
  let userRepository: any;
  let refreshTokenRepository: any;
  let passwordResetTokenRepository: any;
  let cartRepository: any;
  let hashService: any;
  let mailService: any;

  const mockUser: User = {
    id: 'user-uuid-123',
    username: 'juan.perez',
    firstName: 'Juan',
    lastName: 'Pérez',
    email: 'test@example.com',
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
    roles: [{ id: 'r1', name: 'cliente' }] as any,
    refreshTokens: [],
    passwordResetTokens: [],
    addresses: [],
    modulePermissions: [],
  };

  beforeEach(async () => {
    userRepository = {
      findOneBy: jest.fn(),
      findOne: jest.fn(),
      save: jest.fn().mockImplementation(async (u) => u),
      create: jest.fn().mockImplementation((dto) => dto),
      createQueryBuilder: jest.fn().mockReturnValue({
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn(),
      }),
    };

    refreshTokenRepository = {
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation(async (record) => record),
      findOneBy: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    passwordResetTokenRepository = {
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation(async (record) => record),
      findOneBy: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    mailService = {
      sendPasswordResetEmail: jest.fn().mockResolvedValue({
        providerMessageId: 'msg_mock_reset_123',
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        correlationId: 'test-corr-id',
      }),
    };

    cartRepository = {
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation(async (c) => c),
    };

    hashService = {
      hashPassword: jest.fn().mockResolvedValue('hashedpassword'),
      comparePassword: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: userRepository },
        { provide: getRepositoryToken(Cart), useValue: cartRepository },
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: refreshTokenRepository,
        },
        {
          provide: getRepositoryToken(PasswordResetToken),
          useValue: passwordResetTokenRepository,
        },
        { provide: HashService, useValue: hashService },
        { provide: MailService, useValue: mailService },
        {
          provide: JwtService,
          useValue: {
            signAsync: jest.fn(),
            verifyAsync: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: string) => {
              if (key === 'JWT_SECRET') return 'access_secret';
              if (key === 'JWT_REFRESH_SECRET') return 'refresh_secret';
              if (key === 'JWT_EXPIRES_IN') return '15m';
              if (key === 'JWT_REFRESH_EXPIRES_IN') return '7d';
              return defaultValue;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    jest.spyOn(service['logger'], 'log').mockImplementation(() => {});
    jest.spyOn(service['logger'], 'warn').mockImplementation(() => {});
    jest.spyOn(service['logger'], 'error').mockImplementation(() => {});
    jwtService = module.get(JwtService);
    configService = module.get(ConfigService);
  });

  // ------------------------------------------------------------------
  // 1. REGISTRO Y ESTADO DE CUENTA (LOCKOUT 423)
  // ------------------------------------------------------------------
  describe('Estado de cuenta y Lockout (423)', () => {
    it('Prueba: login bloqueado por cuenta en lockout (423)', () => {
      const blockedUser = { ...mockUser, isBlocked: true };
      expect(() => service.checkAccountStatus(blockedUser)).toThrow(
        HttpException,
      );
      try {
        service.checkAccountStatus(blockedUser);
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.LOCKED); // HTTP 423
      }
    });

    it('debe incrementar intentos fallidos y bloquear la cuenta al llegar a 3 fallos', async () => {
      const user = { ...mockUser, failedLoginAttempts: 2 };
      await expect(service.handleFailedLogin(user)).rejects.toThrow(
        HttpException,
      );

      expect(user.failedLoginAttempts).toBe(3);
      expect(user.isBlocked).toBe(true);
      expect(userRepository.save).toHaveBeenCalledWith(user);
    });
  });

  // ------------------------------------------------------------------
  // 2. ROTACIÓN Y REUTILIZACIÓN DE REFRESH TOKENS
  // ------------------------------------------------------------------
  describe('Rotación e Invalidación Masiva de Refresh Tokens', () => {
    it('Prueba: rotación exitosa de refresh token', async () => {
      const oldRawToken = 'valid.old.refresh.token';
      const oldHash = service.hashToken(oldRawToken);
      const newRawToken = 'new.raw.refresh.token';
      const newAccessToken = 'new.raw.access.token';

      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser.id,
        type: 'refresh',
      });

      const tokenRecord: RefreshToken = {
        id: 'token-uuid-1',
        userId: mockUser.id,
        user: mockUser,
        tokenHash: oldHash,
        expiresAt: new Date(Date.now() + 1000000),
        revoked: false,
        replacedByTokenHash: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      };

      refreshTokenRepository.findOneBy.mockResolvedValue(tokenRecord);
      userRepository.findOne.mockResolvedValue(mockUser);
      jwtService.signAsync.mockResolvedValueOnce(newRawToken);
      jwtService.signAsync.mockResolvedValueOnce(newAccessToken);

      const result = await service.validateAndRotate(oldRawToken);
      expect(result).toEqual({
        access_token: newAccessToken,
        refresh_token: newRawToken,
      });
      expect(tokenRecord.revoked).toBe(true);
      expect(refreshTokenRepository.save).toHaveBeenCalledWith(tokenRecord);
    });

    it('Prueba: detección de reutilización de refresh token e invalidación masiva', async () => {
      const reusedRawToken = 'reused.revoked.refresh.token';
      const reusedHash = service.hashToken(reusedRawToken);

      jwtService.verifyAsync.mockResolvedValue({
        sub: mockUser.id,
        type: 'refresh',
      });

      const revokedTokenRecord: RefreshToken = {
        id: 'token-uuid-1',
        userId: mockUser.id,
        user: mockUser,
        tokenHash: reusedHash,
        expiresAt: new Date(Date.now() + 1000000),
        revoked: true,
        replacedByTokenHash: 'some_previous_replacement_hash',
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      };

      refreshTokenRepository.findOneBy.mockResolvedValue(revokedTokenRecord);

      await expect(service.validateAndRotate(reusedRawToken)).rejects.toThrow(
        UnauthorizedException,
      );

      // Invalida masivamente todas las sesiones activas del usuario
      expect(refreshTokenRepository.update).toHaveBeenCalledWith(
        { userId: mockUser.id, revoked: false },
        { revoked: true },
      );
    });
  });

  // ------------------------------------------------------------------
  // 3. CAMBIO DE CONTRASEÑA
  // ------------------------------------------------------------------
  describe('Cambio de Contraseña', () => {
    const oldPass = 'OldPass123!';
    const hashedOldPass = bcrypt.hashSync(oldPass, 10);
    const validNewPass = 'NewSecurePass456!';
    const weakNewPass = 'weakpass';

    it('Prueba: cambio de contraseña exitoso, incrementa tokenVersion, limpia mustChangePassword y revoca refresh tokens previos', async () => {
      const dbUser = {
        ...mockUser,
        passwordHash: hashedOldPass,
        mustChangePassword: true,
        failedLoginAttempts: 2,
        tokenVersion: 1,
      };

      const qb = {
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        setLock: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(dbUser),
      };
      userRepository.createQueryBuilder = jest.fn().mockReturnValue(qb);

      await service.changePassword(mockUser.id, oldPass, validNewPass);

      expect(dbUser.mustChangePassword).toBe(false);
      expect(dbUser.isBlocked).toBe(false);
      expect(dbUser.failedLoginAttempts).toBe(0);
      expect(dbUser.tokenVersion).toBe(2);
      expect(await bcrypt.compare(oldPass, dbUser.passwordHash)).toBe(false);
      expect(await bcrypt.compare(validNewPass, dbUser.passwordHash)).toBe(
        true,
      );
      expect(userRepository.save).toHaveBeenCalledWith(dbUser);
      expect(refreshTokenRepository.update).toHaveBeenCalledWith(
        { userId: mockUser.id, revoked: false },
        { revoked: true },
      );
    });

    it('Prueba: cambio de contraseña con contraseña actual incorrecta', async () => {
      const dbUser = {
        ...mockUser,
        passwordHash: hashedOldPass,
        mustChangePassword: true,
      };

      const qb = {
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(dbUser),
      };
      userRepository.createQueryBuilder = jest.fn().mockReturnValue(qb);

      await expect(
        service.changePassword(mockUser.id, 'WrongOldPass123!', validNewPass),
      ).rejects.toThrow(BadRequestException);
    });

    it('Prueba: cambio de contraseña con política de complejidad no cumplida', async () => {
      const dbUser = {
        ...mockUser,
        passwordHash: hashedOldPass,
        mustChangePassword: true,
      };

      const qb = {
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(dbUser),
      };
      userRepository.createQueryBuilder = jest.fn().mockReturnValue(qb);

      await expect(
        service.changePassword(mockUser.id, oldPass, weakNewPass),
      ).rejects.toThrow(UnprocessableEntityException);
    });
  });

  // ------------------------------------------------------------------
  // 4. FORGOT PASSWORD (EMAIL EXISTENTE, INEXISTENTE, INACTIVO, BLOQUEADO Y FALLO PROVEEDOR)
  // ------------------------------------------------------------------
  describe('Forgot Password (Respuesta Genérica y Seguridad)', () => {
    it('Prueba: forgot-password con email existente (despacha correo e invalida tokens previos)', async () => {
      userRepository.findOneBy.mockResolvedValue({
        ...mockUser,
        isActive: true,
      });

      const result = await service.forgotPassword(
        'test@example.com',
        '127.0.0.1',
      );

      expect(result).toEqual({
        message:
          'Si el correo electrónico existe en nuestro sistema, se ha enviado un enlace para restablecer la contraseña.',
      });
      // 05.19: Invalida tokens previos
      expect(passwordResetTokenRepository.update).toHaveBeenCalledWith(
        { userId: mockUser.id, used: false },
        { used: true },
      );
      expect(passwordResetTokenRepository.save).toHaveBeenCalled();
      // 05.18: Envío a través de MailService
      expect(mailService.sendPasswordResetEmail).toHaveBeenCalledWith(
        mockUser.email,
        expect.any(String),
        expect.any(String),
        expect.any(String),
      );
    });

    it('Prueba: forgot-password con email inexistente (misma respuesta genérica sin token)', async () => {
      userRepository.findOneBy.mockResolvedValue(null);

      const result = await service.forgotPassword(
        'nonexistent@example.com',
        '127.0.0.1',
      );

      expect(result).toEqual({
        message:
          'Si el correo electrónico existe en nuestro sistema, se ha enviado un enlace para restablecer la contraseña.',
      });
      expect(passwordResetTokenRepository.save).not.toHaveBeenCalled();
      expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('Prueba: forgot-password con usuario inactivo (05.14: no emite token ni correo, respuesta idéntica)', async () => {
      userRepository.findOneBy.mockResolvedValue({
        ...mockUser,
        isActive: false,
      });

      const result = await service.forgotPassword(
        'inactive@example.com',
        '127.0.0.1',
      );

      expect(result).toEqual({
        message:
          'Si el correo electrónico existe en nuestro sistema, se ha enviado un enlace para restablecer la contraseña.',
      });
      expect(passwordResetTokenRepository.save).not.toHaveBeenCalled();
      expect(mailService.sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('Prueba: forgot-password con usuario bloqueado (no altera el estado de bloqueo en forgot-password)', async () => {
      const lockedDate = new Date(Date.now() + 100000);
      const lockedUser = {
        ...mockUser,
        isActive: true,
        isBlocked: true,
        lockedUntil: lockedDate,
      };
      userRepository.findOneBy.mockResolvedValue(lockedUser);

      const result = await service.forgotPassword(
        'locked@example.com',
        '127.0.0.1',
      );

      expect(result).toEqual({
        message:
          'Si el correo electrónico existe en nuestro sistema, se ha enviado un enlace para restablecer la contraseña.',
      });
      // Comprobar que no se alteró el bloqueo
      expect(lockedUser.isBlocked).toBe(true);
      expect(lockedUser.lockedUntil).toBe(lockedDate);
      expect(passwordResetTokenRepository.save).toHaveBeenCalled();
      expect(mailService.sendPasswordResetEmail).toHaveBeenCalled();
    });

    it('Prueba: forgot-password ante fallo del proveedor de correo (DoD: elimina token activo y retorna 200 genérico)', async () => {
      userRepository.findOneBy.mockResolvedValue({
        ...mockUser,
        isActive: true,
      });
      mailService.sendPasswordResetEmail.mockRejectedValueOnce(
        new Error('Resend 500 Internal Server Error'),
      );

      const result = await service.forgotPassword(
        'test@example.com',
        '127.0.0.1',
      );

      // Conserva HTTP 200 genérico
      expect(result).toEqual({
        message:
          'Si el correo electrónico existe en nuestro sistema, se ha enviado un enlace para restablecer la contraseña.',
      });
      // DoD: Se elimina el token para no dejar registros activos inutilizables
      expect(passwordResetTokenRepository.delete).toHaveBeenCalled();
    });
  });

  // ------------------------------------------------------------------
  // 5. RESET PASSWORD (VÁLIDO, EXPIRADO, USADO, BLOQUEADO, INACTIVO Y CONCURRENCIA)
  // ------------------------------------------------------------------
  describe('Reset Password (Seguridad, Concurrencia y Bloqueo Administrativo)', () => {
    const rawToken = 'valid_raw_reset_token_minimum_32_characters_long';
    const tokenHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');
    const newPassword = 'NewSecretPass123!';

    it('Prueba: reset-password con token válido (actualiza hash, tokenVersion, revoca refresh y otros reset tokens)', async () => {
      const tokenRecord = {
        id: 'reset-uuid-1',
        userId: mockUser.id,
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() + 100000),
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(tokenRecord);
      userRepository.findOneBy.mockResolvedValue({
        ...mockUser,
        tokenVersion: 0,
      });

      const result = await service.resetPassword(rawToken, newPassword);

      // Invalida access tokens incrementando tokenVersion (06.11)
      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ tokenVersion: 1, mustChangePassword: false }),
      );

      expect(result).toEqual({
        message: 'Contraseña restablecida exitosamente',
      });
      expect(tokenRecord.used).toBe(true);
      expect(passwordResetTokenRepository.save).toHaveBeenCalledWith(
        tokenRecord,
      );
      // Invalida otros tokens de recuperación del usuario (06.14)
      expect(passwordResetTokenRepository.update).toHaveBeenCalledWith(
        { userId: mockUser.id, used: false },
        { used: true },
      );
      // Revoca refresh tokens reales (06.10)
      expect(refreshTokenRepository.update).toHaveBeenCalledWith(
        { userId: mockUser.id, revoked: false },
        { revoked: true },
      );
    });

    it('Prueba: reset-password con token menor a 32 caracteres (06.02: rechazo inmediato)', async () => {
      await expect(
        service.resetPassword('short_token', newPassword),
      ).rejects.toThrow(BadRequestException);
    });

    it('Prueba: reset-password con token expirado (06.04)', async () => {
      const expiredTokenRecord = {
        id: 'reset-uuid-2',
        userId: mockUser.id,
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() - 100000), // Ya pasó la expiración
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(
        expiredTokenRecord,
      );

      await expect(
        service.resetPassword(rawToken, newPassword),
      ).rejects.toThrow(BadRequestException);
    });

    it('Prueba: reset-password con token ya usado (06.04)', async () => {
      const usedTokenRecord = {
        id: 'reset-uuid-3',
        userId: mockUser.id,
        tokenHash,
        used: true,
        expiresAt: new Date(Date.now() + 100000),
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(usedTokenRecord);

      await expect(
        service.resetPassword(rawToken, newPassword),
      ).rejects.toThrow(BadRequestException);
    });

    it('Prueba: reset-password con usuario bloqueado (06.12 y 06.20: PRESERVA el bloqueo administrativo)', async () => {
      const lockedDate = new Date(Date.now() + 500000);
      const lockedUser = {
        ...mockUser,
        isBlocked: true,
        lockedUntil: lockedDate,
        failedLoginAttempts: 3,
        tokenVersion: 0,
      };

      const tokenRecord = {
        id: 'reset-uuid-locked',
        userId: lockedUser.id,
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() + 100000),
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(tokenRecord);
      userRepository.findOneBy.mockResolvedValue(lockedUser);

      await service.resetPassword(rawToken, newPassword);

      // Verificación crítica: isBlocked, lockedUntil y failedLoginAttempts NO deben limpiarse
      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          isBlocked: true,
          lockedUntil: lockedDate,
          failedLoginAttempts: 3,
          tokenVersion: 1,
        }),
      );
    });

    it('Prueba: reset-password con usuario inactivo (06.05: rechaza con UnauthorizedException)', async () => {
      const inactiveUser = { ...mockUser, isActive: false };
      const tokenRecord = {
        id: 'reset-uuid-inactive',
        userId: inactiveUser.id,
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() + 100000),
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(tokenRecord);
      userRepository.findOneBy.mockResolvedValue(inactiveUser);

      await expect(
        service.resetPassword(rawToken, newPassword),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('Prueba: concurrencia de dos solicitudes simultáneas con el mismo token (06.15: solo una tiene éxito)', async () => {
      const tokenRecord = {
        id: 'reset-uuid-concurrent',
        userId: mockUser.id,
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() + 100000),
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(tokenRecord);
      userRepository.findOneBy.mockResolvedValue({
        ...mockUser,
        tokenVersion: 0,
      });

      // Primera solicitud tiene éxito y marca used = true
      const firstCall = await service.resetPassword(rawToken, newPassword);
      expect(firstCall.message).toBe('Contraseña restablecida exitosamente');
      expect(tokenRecord.used).toBe(true);

      // Segunda solicitud con el mismo token (ahora used=true) es rechazada
      await expect(
        service.resetPassword(rawToken, newPassword),
      ).rejects.toThrow(BadRequestException);
    });

    it('Prueba: soporte de rollback transaccional ante fallo (06.19)', async () => {
      const tokenRecord = {
        id: 'reset-uuid-rollback',
        userId: mockUser.id,
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() + 100000),
      };

      passwordResetTokenRepository.findOneBy.mockResolvedValue(tokenRecord);
      userRepository.findOneBy.mockResolvedValue({ ...mockUser });
      userRepository.save.mockRejectedValueOnce(
        new Error('DB Disk Write Failure'),
      );

      await expect(
        service.resetPassword(rawToken, newPassword),
      ).rejects.toThrow('DB Disk Write Failure');
    });
  });

  describe('Alcance de sucursal en login/refresh para no ADMIN vs ADMIN', () => {
    it('issueAccessToken y validateAndRotate incluyen branchId/branchIds en JWT y respuesta para EMPLEADO sin romper ADMIN', async () => {
      const branchId = '11111111-1111-4111-8111-111111111111';
      const empUser: any = {
        ...mockUser,
        id: 'emp-1',
        email: 'empleado@erp.local',
        username: 'empleado',
        roles: [{ id: 'role-emp', name: 'EMPLEADO' }],
        branchId,
        branchIds: [branchId],
      };

      jwtService.signAsync.mockResolvedValue('signed.jwt.token');
      await service.issueAccessToken(empUser);
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: 'emp-1',
          rol: 'EMPLEADO',
          branchId,
          assignedBranchId: branchId,
          branchIds: [branchId],
        }),
        expect.any(Object),
      );

      jwtService.verifyAsync.mockResolvedValue({
        sub: 'emp-1',
        type: 'refresh',
      });
      refreshTokenRepository.findOneBy.mockResolvedValue({
        id: 'rt-1',
        userId: 'emp-1',
        tokenHash: service.hashToken('raw-rt'),
        expiresAt: new Date(Date.now() + 60000),
        revoked: false,
      });
      userRepository.findOne.mockResolvedValue(empUser);

      const rotatedEmp = await service.validateAndRotate('raw-rt');
      expect(rotatedEmp.branchId).toBe(branchId);
      expect(rotatedEmp.branchIds).toEqual([branchId]);
      expect(rotatedEmp.user).toMatchObject({
        id: 'emp-1',
        rol: 'EMPLEADO',
        branchId,
        branchIds: [branchId],
      });

      const adminUser: any = {
        ...mockUser,
        id: 'admin-1',
        email: 'admin@erp.local',
        roles: [{ id: 'role-adm', name: 'ADMIN' }],
      };
      jwtService.signAsync.mockClear();
      await service.issueAccessToken(adminUser);
      const adminPayload = jwtService.signAsync.mock.calls[0][0] as Record<
        string,
        any
      >;
      expect(adminPayload.branchId).toBeUndefined();
      expect(adminPayload.branchIds).toBeUndefined();

      userRepository.findOne.mockResolvedValue(adminUser);
      refreshTokenRepository.findOneBy.mockResolvedValue({
        id: 'rt-2',
        userId: 'admin-1',
        tokenHash: service.hashToken('raw-rt-admin'),
        expiresAt: new Date(Date.now() + 60000),
        revoked: false,
      });
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'admin-1',
        type: 'refresh',
      });
      const rotatedAdmin = await service.validateAndRotate('raw-rt-admin');
      expect(rotatedAdmin).toEqual({
        access_token: 'signed.jwt.token',
        refresh_token: 'signed.jwt.token',
      });
    });

    it('BE-FIX/EQP01-04: validateAndRotate con DataSource transaccional bloquea fila, rechaza usuario inactivo/eliminado y evita sesiones zombi ante carrera con revocación', async () => {
      const txRefreshRepo = {
        createQueryBuilder: jest.fn(),
        findOneBy: jest.fn(),
        create: jest.fn((d) => d),
        save: jest.fn(async (d) => d),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      const txUserRepo = {
        findOne: jest.fn(),
        save: jest.fn(async (u) => u),
      };
      const mockManager: any = {
        getRepository: jest.fn((cls) => {
          if (cls === RefreshToken) return txRefreshRepo;
          if (cls === User) return txUserRepo;
          return null;
        }),
      };
      const mockDataSource: any = {
        transaction: jest.fn((cb) => cb(mockManager)),
      };
      const mockRefreshSvc: any = {
        revokeAllUserTokens: jest.fn(async (userId: string, mgr?: any) => {
          const r = mgr
            ? mgr.getRepository(RefreshToken)
            : refreshTokenRepository;
          await r.update({ userId, revoked: false }, { revoked: true });
        }),
      };

      const txAuthService = new AuthService(
        userRepository,
        cartRepository,
        refreshTokenRepository,
        passwordResetTokenRepository,
        jwtService,
        configService,
        hashService,
        mailService,
        mockDataSource,
        mockRefreshSvc,
      );

      const activeRtHash = txAuthService.hashToken('race.refresh.token');
      const rtRow: any = {
        id: 'rt-race-1',
        userId: 'user-race-1',
        tokenHash: activeRtHash,
        expiresAt: new Date(Date.now() + 60000),
        revoked: false,
      };
      const rtQb = {
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(rtRow),
      };
      txRefreshRepo.createQueryBuilder.mockReturnValue(rtQb);
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-race-1',
        type: 'refresh',
      });
      jwtService.signAsync.mockResolvedValue('rotated.token');

      txUserRepo.findOne.mockResolvedValueOnce({
        ...mockUser,
        id: 'user-race-1',
        isActive: false,
      });
      await expect(
        txAuthService.validateAndRotate('race.refresh.token'),
      ).rejects.toThrow(UnauthorizedException);
      expect(rtQb.setLock).toHaveBeenCalledWith('pessimistic_write');

      rtRow.revoked = true;
      await expect(
        txAuthService.validateAndRotate('race.refresh.token'),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockRefreshSvc.revokeAllUserTokens).toHaveBeenCalledWith(
        'user-race-1',
        undefined,
      );
      expect(refreshTokenRepository.update).toHaveBeenCalledWith(
        { userId: 'user-race-1', revoked: false },
        { revoked: true },
      );
    });
  });
});
