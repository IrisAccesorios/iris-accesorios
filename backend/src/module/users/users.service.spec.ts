import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  Logger,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import * as crypto from 'crypto';

jest.mock('crypto', () => {
  const actual = jest.requireActual('crypto');
  return {
    ...actual,
    randomInt: jest.fn((...args: any[]) => actual.randomInt(...args)),
  };
});
import { Repository, DataSource } from 'typeorm';
import { UsersService, generateSecureTemporaryPassword } from './users.service';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
import { PASSWORD_COMPLEXITY_REGEX } from '../auth/dto/change-password.dto';
import { MustChangePasswordGuard } from '../auth/guards/must-change-password.guard';
import * as bcrypt from 'bcrypt';

describe('UsersService', () => {
  let service: UsersService;
  let userRepository: Repository<User>;
  let roleRepository: Repository<Role>;
  let passwordResetTokenRepository: any;

  const mockQueryBuilder = {
    innerJoin: jest.fn().mockReturnThis(),
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    withDeleted: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getCount: jest.fn(),
    getOne: jest.fn().mockResolvedValue(null),
    getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
  };

  const mockUserRepository = {
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    createQueryBuilder: jest.fn(() => mockQueryBuilder),
    save: jest.fn(),
    softRemove: jest.fn(),
    create: jest.fn((data) => ({ ...data })),
    query: jest.fn(),
  };

  const mockRoleRepository = {
    findBy: jest.fn(),
  };

  const mockPasswordResetTokenRepository = {
    create: jest.fn((data) => ({ id: 'token-uuid', ...data })),
    save: jest.fn((token) => Promise.resolve({ id: 'token-uuid', ...token })),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };

  const mockUserModulePermissionRepository = {
    create: jest.fn((data) => ({ id: 'ump-uuid', ...data })),
    save: jest.fn((data) => Promise.resolve({ id: 'ump-uuid', ...data })),
    find: jest.fn().mockResolvedValue([]),
    findBy: jest.fn().mockResolvedValue([]),
    delete: jest.fn().mockResolvedValue({ affected: 1 }),
  };

  const mockEntityManager = {
    getRepository: jest.fn((entity) => {
      if (entity === User) return mockUserRepository;
      if (entity === Role) return mockRoleRepository;
      if (entity === PasswordResetToken)
        return mockPasswordResetTokenRepository;
      if (entity === UserModulePermission)
        return mockUserModulePermissionRepository;
      return null;
    }),
  };

  const mockQueryRunner = {
    connect: jest.fn().mockResolvedValue(undefined),
    startTransaction: jest.fn().mockResolvedValue(undefined),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    rollbackTransaction: jest.fn().mockResolvedValue(undefined),
    release: jest.fn().mockResolvedValue(undefined),
    manager: {
      findOne: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
    },
  };

  const mockDataSource = {
    transaction: jest.fn((cb) => cb(mockEntityManager)),
    createQueryRunner: jest.fn(() => mockQueryRunner),
  };

  const mockRefreshTokenService = {
    revokeAllUserTokens: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepository,
        },
        {
          provide: getRepositoryToken(Role),
          useValue: mockRoleRepository,
        },
        {
          provide: getRepositoryToken(PasswordResetToken),
          useValue: mockPasswordResetTokenRepository,
        },
        {
          provide: getRepositoryToken(UserModulePermission),
          useValue: mockUserModulePermissionRepository,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        {
          provide: RefreshTokenService,
          useValue: mockRefreshTokenService,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    userRepository = module.get<Repository<User>>(getRepositoryToken(User));
    roleRepository = module.get<Repository<Role>>(getRepositoryToken(Role));
    passwordResetTokenRepository = module.get(
      getRepositoryToken(PasswordResetToken),
    );

    jest.clearAllMocks();
    mockQueryBuilder.innerJoin.mockReturnThis();
    mockQueryBuilder.leftJoinAndSelect.mockReturnThis();
    mockQueryBuilder.withDeleted.mockReturnThis();
    mockQueryBuilder.where.mockReturnThis();
    mockQueryBuilder.andWhere.mockReturnThis();
    mockQueryBuilder.skip.mockReturnThis();
    mockQueryBuilder.take.mockReturnThis();
    mockQueryBuilder.orderBy.mockReturnThis();
    mockQueryBuilder.addOrderBy.mockReturnThis();
    mockQueryBuilder.getOne.mockResolvedValue(null);
    mockQueryBuilder.getManyAndCount.mockResolvedValue([[], 0]);
    mockDataSource.createQueryRunner.mockReturnValue(mockQueryRunner);
    mockQueryRunner.connect.mockResolvedValue(undefined);
    mockQueryRunner.startTransaction.mockResolvedValue(undefined);
    mockQueryRunner.commitTransaction.mockResolvedValue(undefined);
    mockQueryRunner.rollbackTransaction.mockResolvedValue(undefined);
    mockQueryRunner.release.mockResolvedValue(undefined);
    mockQueryRunner.manager.save.mockImplementation(
      async (_cls: any, entity: any) => entity,
    );
    mockQueryRunner.manager.update.mockResolvedValue({ affected: 1 });
  });

  describe('create', () => {
    it('debe crear un usuario exitosamente, retornar temporaryPassword tras commit y no invocar correo ni tokens de invitación', async () => {
      const createUserDto = {
        firstName: 'John',
        lastName: 'Doe',
        username: 'john.doe',
        email: 'john@example.com',
        roleIds: ['role-uuid'],
      };

      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      const txEvents: string[] = [];
      mockDataSource.transaction.mockImplementationOnce(async (cb: any) => {
        txEvents.push('BEGIN');
        const res = await cb(mockEntityManager);
        txEvents.push('COMMIT');
        return res;
      });

      let savedEntity: any = null;
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-uuid', name: 'CLIENTE' },
      ]);
      mockUserRepository.save.mockImplementation((user) => {
        savedEntity = { id: 'new-user-uuid', ...user };
        return Promise.resolve(savedEntity);
      });
      mockUserRepository.query.mockResolvedValue([]);

      try {
        const result = await service.create(createUserDto);

        expect(txEvents).toEqual(['BEGIN', 'COMMIT']);
        expect(result.user.email).toBe(createUserDto.email);
        expect(result.user.username).toBe('john.doe');
        expect(result.user.firstName).toBe(createUserDto.firstName);
        expect(result.user.lastName).toBe(createUserDto.lastName);
        expect(result.user.mustChangePassword).toBe(true);
        expect((result as any).invitationSent).toBeUndefined();
        expect((result.user as any).passwordHash).toBeUndefined();
        expect(result.temporaryPassword).toBeDefined();
        expect(result.temporaryPassword).toHaveLength(16);
        expect(PASSWORD_COMPLEXITY_REGEX.test(result.temporaryPassword)).toBe(
          true,
        );
        expect(
          await bcrypt.compare(
            result.temporaryPassword,
            savedEntity.passwordHash,
          ),
        ).toBe(true);

        expect(mockPasswordResetTokenRepository.save).not.toHaveBeenCalled();
        expect(mockUserRepository.save).toHaveBeenCalled();
        expect(mockUserRepository.query).not.toHaveBeenCalled();

        const serializedLogs = logSpy.mock.calls
          .map((call) => JSON.stringify(call))
          .join('\n');
        expect(serializedLogs).not.toContain(result.temporaryPassword);
        expect(serializedLogs).not.toContain(savedEntity.passwordHash);
      } finally {
        logSpy.mockRestore();
      }
    });

    it('no retorna temporaryPassword si la transacción falla antes del commit', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-uuid', name: 'CLIENTE' },
      ]);
      mockUserRepository.save.mockRejectedValueOnce(new Error('TX_ABORTED'));

      await expect(
        service.create({
          firstName: 'Maria',
          lastName: 'Gomez',
          username: 'maria.gomez',
          email: 'maria@example.com',
          roleIds: ['role-uuid'],
        }),
      ).rejects.toThrow('TX_ABORTED');

      expect(mockPasswordResetTokenRepository.save).not.toHaveBeenCalled();
    });

    it('debe lanzar ConflictException si el correo electrónico ya existe', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'existing-id',
        email: 'john@example.com',
      });

      await expect(
        service.create({
          firstName: 'John',
          lastName: 'Doe',
          username: 'john.doe',
          email: 'john@example.com',
          roleIds: ['role-uuid'],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe lanzar NotFoundException si algún rol especificado no existe sin crear usuario ni permisos', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([]);

      await expect(
        service.create({
          firstName: 'John',
          lastName: 'Doe',
          username: 'john.doe',
          email: 'john@example.com',
          roleIds: ['role-uuid'],
          modulePermissions: ['dashboard'],
        }),
      ).rejects.toThrow(NotFoundException);

      expect(mockUserRepository.save).not.toHaveBeenCalled();
      expect(mockUserModulePermissionRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('isLastActiveSuperadmin', () => {
    it('debe retornar true si el usuario es el único SUPERADMIN activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(1);

      const result = await service.isLastActiveSuperadmin('user-uuid');

      expect(result).toBe(true);
      expect(mockUserRepository.findOne).toHaveBeenCalledWith({
        where: { id: 'user-uuid', isActive: true },
        relations: ['roles'],
      });
      expect(mockQueryBuilder.getCount).toHaveBeenCalled();
    });

    it('debe retornar false si hay múltiples SUPERADMIN activos', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(3); // Varios superadmins activos

      const result = await service.isLastActiveSuperadmin('user-uuid');

      expect(result).toBe(false);
    });

    it('debe retornar false si el usuario evaluado no tiene el rol de SUPERADMIN', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'CLIENTE' }], // Sin rol SUPERADMIN
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);

      const result = await service.isLastActiveSuperadmin('user-uuid');

      expect(result).toBe(false);
      expect(mockQueryBuilder.getCount).not.toHaveBeenCalled();
    });

    it('debe retornar false si el usuario evaluado está inactivo o no existe', async () => {
      mockUserRepository.findOne.mockResolvedValue(null); // Usuario inactivo o no existe

      const result = await service.isLastActiveSuperadmin('user-uuid');

      expect(result).toBe(false);
      expect(mockQueryBuilder.getCount).not.toHaveBeenCalled();
    });
  });

  describe('assignRoles (protección de SUPERADMIN)', () => {
    it('debe lanzar ConflictException al intentar remover el rol SUPERADMIN del último administrador activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(1); // Es el último activo

      const newRoles = [{ id: 'role-client-uuid', name: 'CLIENTE' }] as Role[];
      mockRoleRepository.findBy.mockResolvedValue(newRoles);

      await expect(
        service.assignRoles('user-uuid', { roleIds: ['role-client-uuid'] }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe permitir asignar roles si no se remueve SUPERADMIN o no es el último activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      let userState = { ...mockUser };
      mockUserRepository.findOne.mockImplementation(() =>
        Promise.resolve(userState),
      );
      mockQueryBuilder.getCount.mockResolvedValue(2); // Hay otro activo, por ende se le permite cambiar

      const newRoles = [
        { id: 'role-client-uuid', name: 'CLIENTE', permissions: [] },
      ] as unknown as Role[];
      mockRoleRepository.findBy.mockResolvedValue(newRoles);
      mockUserRepository.save.mockImplementation((user) => {
        userState = { ...user };
        return Promise.resolve(userState);
      });

      const result = await service.assignRoles('user-uuid', {
        roleIds: ['role-client-uuid'],
      });

      expect(result.roles).toEqual(newRoles);
      expect(mockUserRepository.save).toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('debe actualizar los datos básicos del usuario exitosamente', async () => {
      const mockUser = {
        id: 'user-uuid',
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
        roles: [{ name: 'CLIENTE' }],
      } as User;

      mockUserRepository.findOne.mockImplementation(({ where }) => {
        if (where.id === 'user-uuid') return Promise.resolve(mockUser);
        return Promise.resolve(null);
      });
      mockUserRepository.save.mockImplementation((user) =>
        Promise.resolve(user),
      );

      const result = await service.update('user-uuid', {
        firstName: 'Johnny',
        lastName: 'Smith',
        email: 'johnny@example.com',
      });

      expect(result.firstName).toBe('Johnny');
      expect(result.lastName).toBe('Smith');
      expect(result.email).toBe('johnny@example.com');
      expect(mockUserRepository.save).toHaveBeenCalled();
    });

    it('debe lanzar ConflictException si el email a actualizar ya existe', async () => {
      const mockUser = {
        id: 'user-uuid',
        email: 'john@example.com',
      } as User;

      mockUserRepository.findOne.mockResolvedValueOnce(mockUser);
      mockQueryBuilder.getOne.mockResolvedValueOnce({ id: 'other-uuid' });

      await expect(
        service.update('user-uuid', { email: 'duplicate@example.com' }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe lanzar ConflictException si la actualización remueve el rol SUPERADMIN del último administrador activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(1); // Es el último activo

      const newRoles = [{ id: 'role-client-uuid', name: 'CLIENTE' }] as Role[];
      mockRoleRepository.findBy.mockResolvedValue(newRoles);

      await expect(
        service.update('user-uuid', { roleIds: ['role-client-uuid'] }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe desactivar un usuario si no viola la protección del último SUPERADMIN', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'CLIENTE' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockUserRepository.save.mockImplementation((user) =>
        Promise.resolve(user),
      );

      const result = await service.update('user-uuid', { isActive: false });

      expect(result.isActive).toBe(false);
      expect(mockUserRepository.save).toHaveBeenCalled();
    });

    it('debe lanzar ConflictException si se intenta desactivar al último SUPERADMIN activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(1); // Es el último activo

      await expect(
        service.update('user-uuid', { isActive: false }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove (protección de SUPERADMIN)', () => {
    it('debe lanzar ConflictException al intentar eliminar al último SUPERADMIN activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(1); // Es el último activo

      await expect(service.remove('user-uuid')).rejects.toThrow(
        ConflictException,
      );
    });

    it('debe permitir la desactivación y softRemove si no es el último SUPERADMIN activo', async () => {
      const mockUser = {
        id: 'user-uuid',
        isActive: true,
        roles: [{ name: 'SUPERADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);
      mockQueryBuilder.getCount.mockResolvedValue(2); // Hay más de uno activo
      mockUserRepository.save.mockResolvedValue({
        ...mockUser,
        isActive: false,
      });
      mockUserRepository.softRemove.mockResolvedValue({
        ...mockUser,
        isActive: false,
        deletedAt: new Date(),
      });

      const result = await service.remove('user-uuid');

      expect(result.isActive).toBe(false);
      expect(mockUserRepository.save).toHaveBeenCalled();
      expect(mockUserRepository.softRemove).toHaveBeenCalled();
      expect(mockRefreshTokenService.revokeAllUserTokens).toHaveBeenCalledWith(
        'user-uuid',
        mockEntityManager,
      );
    });
  });

  describe('BE-FIX/EQP01-03: generateTemporaryPassword, unlockUser y unlockAndResetPassword', () => {
    it('generateTemporaryPassword rota contraseña real, invalida RefreshToken y PasswordResetToken en transacción y conserva estado de bloqueo e isActive', async () => {
      const previousHash = await bcrypt.hash('OldPassword#2025', 10);
      const lockDate = new Date(Date.now() + 30 * 60 * 1000);
      const mockUser = {
        id: 'user-uuid-rot',
        email: 'collaborator@company.com',
        username: 'carlos.ruiz',
        firstName: 'Carlos',
        lastName: 'Ruiz',
        passwordHash: previousHash,
        tokenVersion: 2,
        isActive: false,
        isBlocked: true,
        lockedUntil: lockDate,
        failedLoginAttempts: 4,
        mustChangePassword: false,
        roles: [{ id: 'role-1', name: 'VENDEDOR' }],
      } as User;

      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      try {
        mockQueryRunner.manager.findOne
          .mockResolvedValueOnce(mockUser)
          .mockResolvedValueOnce({ roles: mockUser.roles });

        const result = await service.generateTemporaryPassword(
          'user-uuid-rot',
          { id: 'admin-1', roles: ['ADMIN'] },
        );

        expect(mockQueryRunner.manager.findOne).toHaveBeenCalledWith(User, {
          where: { id: 'user-uuid-rot' },
          lock: { mode: 'pessimistic_write' },
          withDeleted: false,
        });
        expect(result.temporaryPassword).toHaveLength(16);
        expect(PASSWORD_COMPLEXITY_REGEX.test(result.temporaryPassword)).toBe(
          true,
        );
        expect(
          await bcrypt.compare('OldPassword#2025', mockUser.passwordHash),
        ).toBe(false);
        expect(
          await bcrypt.compare(result.temporaryPassword, mockUser.passwordHash),
        ).toBe(true);

        expect(mockUser.mustChangePassword).toBe(true);
        expect(mockUser.tokenVersion).toBe(3);
        expect(mockUser.isActive).toBe(false);
        expect(mockUser.isBlocked).toBe(true);
        expect(mockUser.lockedUntil).toEqual(lockDate);
        expect(mockUser.failedLoginAttempts).toBe(4);
        expect((result.user as any).passwordHash).toBeUndefined();

        expect(mockQueryRunner.manager.update).toHaveBeenCalledWith(
          RefreshToken,
          { userId: 'user-uuid-rot', revoked: false },
          { revoked: true },
        );
        expect(mockQueryRunner.manager.update).toHaveBeenCalledWith(
          PasswordResetToken,
          { userId: 'user-uuid-rot', used: false },
          { used: true },
        );
        expect(mockQueryRunner.commitTransaction).toHaveBeenCalled();
        expect(mockQueryRunner.release).toHaveBeenCalled();

        const logs = logSpy.mock.calls.map((c) => JSON.stringify(c)).join('\n');
        expect(logs).not.toContain(result.temporaryPassword);
        expect(logs).not.toContain(mockUser.passwordHash);
      } finally {
        logSpy.mockRestore();
      }
    });

    it('unlockAndResetPassword limpia bloqueo, rota contraseña y rechaza cuentas inactivas con 409 ConflictException', async () => {
      const previousHash = await bcrypt.hash('PrevPass#2026', 10);
      const mockBlockedActive = {
        id: 'locked-id',
        email: 'locked@company.com',
        username: 'roberto.m',
        isBlocked: true,
        lockedUntil: new Date(),
        failedLoginAttempts: 5,
        isActive: true,
        mustChangePassword: false,
        tokenVersion: 1,
        passwordHash: previousHash,
        roles: [{ id: 'role-admin', name: 'ADMIN' }],
      } as User;

      mockQueryRunner.manager.findOne
        .mockResolvedValueOnce(mockBlockedActive)
        .mockResolvedValueOnce({ roles: mockBlockedActive.roles });

      const result = await service.unlockAndResetPassword('locked-id', {
        id: 'admin-1',
        roles: ['ADMIN'],
      });

      expect(result.user.isBlocked).toBe(false);
      expect(result.user.lockedUntil).toBeNull();
      expect(result.user.failedLoginAttempts).toBe(0);
      expect(result.user.mustChangePassword).toBe(true);
      expect(result.user.tokenVersion).toBe(2);
      expect(
        await bcrypt.compare(
          result.temporaryPassword,
          mockBlockedActive.passwordHash,
        ),
      ).toBe(true);
      expect(
        await bcrypt.compare('PrevPass#2026', mockBlockedActive.passwordHash),
      ).toBe(false);
      expect(mockQueryRunner.manager.update).toHaveBeenCalledWith(
        RefreshToken,
        { userId: 'locked-id', revoked: false },
        { revoked: true },
      );

      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        id: 'inactive-id',
        isActive: false,
      });

      await expect(
        service.unlockAndResetPassword('inactive-id'),
      ).rejects.toThrow(ConflictException);
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });

    it('unlockUser limpia solo bloqueo e intentos sin rotar clave ni reactivar cuenta inactiva (409)', async () => {
      const preservedHash = '$2b$10$preservedhash0000000000000000000';
      const activeBlocked = {
        id: 'unlock-only-id',
        isActive: true,
        isBlocked: true,
        lockedUntil: new Date(),
        failedLoginAttempts: 5,
        mustChangePassword: false,
        passwordHash: preservedHash,
        roles: [{ id: 'role-1', name: 'EMPLEADO' }],
      } as User;

      mockQueryRunner.manager.findOne
        .mockResolvedValueOnce(activeBlocked)
        .mockResolvedValueOnce({ roles: activeBlocked.roles });

      const unlocked = await service.unlockUser('unlock-only-id', {
        id: 'admin-1',
        roles: ['ADMIN'],
      });

      expect(unlocked.isBlocked).toBe(false);
      expect(unlocked.lockedUntil).toBeNull();
      expect(unlocked.failedLoginAttempts).toBe(0);
      expect(unlocked.mustChangePassword).toBe(false);
      expect(activeBlocked.passwordHash).toBe(preservedHash);
      expect((unlocked as any).passwordHash).toBeUndefined();

      mockQueryRunner.manager.findOne.mockResolvedValueOnce({
        id: 'inactive-unlock-id',
        isActive: false,
      });

      await expect(service.unlockUser('inactive-unlock-id')).rejects.toThrow(
        ConflictException,
      );
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
    });

    it('concurrencia y rollback: resets concurrentes adquieren lock pesimista y fallo al invalidar tokens revierte y libera QueryRunner', async () => {
      mockQueryRunner.manager.findOne.mockResolvedValue(null);
      await expect(
        service.generateTemporaryPassword('missing-id'),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.unlockAndResetPassword('missing-id'),
      ).rejects.toThrow(NotFoundException);

      const userState = {
        id: 'concurrent-id',
        isActive: true,
        tokenVersion: 1,
        passwordHash: 'initial-hash',
        roles: [],
      } as unknown as User;

      mockQueryRunner.manager.findOne.mockImplementation(
        async (_entity: any, opts: any) => {
          if (opts?.lock?.mode === 'pessimistic_write') {
            return { ...userState };
          }
          return { roles: [] };
        },
      );

      const [res1, res2] = await Promise.all([
        service.generateTemporaryPassword('concurrent-id'),
        service.generateTemporaryPassword('concurrent-id'),
      ]);
      expect(res1.temporaryPassword).toHaveLength(16);
      expect(res2.temporaryPassword).toHaveLength(16);
      expect(mockQueryRunner.manager.findOne).toHaveBeenCalledWith(User, {
        where: { id: 'concurrent-id' },
        lock: { mode: 'pessimistic_write' },
        withDeleted: false,
      });

      jest.clearAllMocks();
      mockDataSource.createQueryRunner.mockReturnValue(mockQueryRunner);
      mockQueryRunner.manager.findOne.mockResolvedValueOnce({ ...userState });
      mockQueryRunner.manager.save.mockResolvedValueOnce({ ...userState });
      mockQueryRunner.manager.update.mockRejectedValueOnce(
        new Error('TOKEN_REVOKE_FAILED'),
      );

      await expect(
        service.generateTemporaryPassword('concurrent-id'),
      ).rejects.toThrow('TOKEN_REVOKE_FAILED');
      expect(mockQueryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(mockQueryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(mockQueryRunner.release).toHaveBeenCalled();
    });
  });

  describe('BE-FIX/ALL-04: Contraseña temporal segura en el alta de colaboradores ERP', () => {
    describe('generateSecureTemporaryPassword', () => {
      it('debe generar una contraseña de longitud exacta 16 con crypto.randomInt cumpliendo PASSWORD_COMPLEXITY_REGEX', () => {
        (crypto.randomInt as jest.Mock).mockClear();
        for (let i = 0; i < 20; i++) {
          const password = generateSecureTemporaryPassword(16);
          expect(password).toHaveLength(16);
          expect(PASSWORD_COMPLEXITY_REGEX.test(password)).toBe(true);
          expect(/[a-z]/.test(password)).toBe(true);
          expect(/[A-Z]/.test(password)).toBe(true);
          expect(/[0-9]/.test(password)).toBe(true);
          expect(/[\W_]/.test(password)).toBe(true);
        }
        expect(crypto.randomInt).toHaveBeenCalled();
      });

      it('debe generar contraseñas únicas y distintas en cada llamada', () => {
        const passwords = new Set<string>();
        for (let i = 0; i < 50; i++) {
          passwords.add(generateSecureTemporaryPassword(16));
        }
        expect(passwords.size).toBe(50);
      });
    });

    describe('Flujo de creación y primer acceso con MustChangePasswordGuard', () => {
      it('alta genera contraseña temporal válida, almacena solo hash bcrypt y la retorna en respuesta sin enviar correo', async () => {
        let savedUserEntity: any = null;
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([
          { id: 'role-emp-id', name: 'EMPLEADO' },
        ]);
        mockUserRepository.save.mockImplementationOnce((user) => {
          savedUserEntity = { id: 'colab-1', ...user };
          return Promise.resolve(savedUserEntity);
        });

        const result = await service.create({
          firstName: 'Carlos',
          lastName: 'Mendoza',
          username: 'carlos.mendoza',
          email: 'carlos.mendoza@empresa.com',
          roleIds: ['role-emp-id'],
        });

        expect(result.temporaryPassword).toBeDefined();
        expect(result.temporaryPassword).toHaveLength(16);
        expect(PASSWORD_COMPLEXITY_REGEX.test(result.temporaryPassword)).toBe(
          true,
        );

        expect(savedUserEntity.passwordHash).toBeDefined();
        expect(savedUserEntity.passwordHash).not.toBe(result.temporaryPassword);
        expect(savedUserEntity.passwordHash.startsWith('$2b$')).toBe(true);
        const isBcryptMatch = await bcrypt.compare(
          result.temporaryPassword,
          savedUserEntity.passwordHash,
        );
        expect(isBcryptMatch).toBe(true);

        expect(savedUserEntity.mustChangePassword).toBe(true);
        expect(savedUserEntity.isActive).toBe(true);

        expect((result.user as any).passwordHash).toBeUndefined();
        expect((result as any).invitationSent).toBeUndefined();
      });

      it('primer login con credencial temporal es exitoso, rechaza credencial incorrecta y guard bloquea rutas operativas hasta cambiar contraseña', async () => {
        let createdUser: any = null;
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([
          { id: 'role-cajero', name: 'CAJERO' },
        ]);
        mockUserRepository.save.mockImplementationOnce((u) => {
          createdUser = { id: 'cajero-uuid', ...u };
          return Promise.resolve(createdUser);
        });

        const { temporaryPassword: tempPassword } = await service.create({
          firstName: 'Elena',
          lastName: 'Ramos',
          username: 'elena.ramos',
          email: 'elena@empresa.com',
          roleIds: ['role-cajero'],
        });

        // Simular validación de login
        const correctLogin = await bcrypt.compare(
          tempPassword,
          createdUser.passwordHash,
        );
        expect(correctLogin).toBe(true);

        const wrongLogin = await bcrypt.compare(
          'WrongPassword123!',
          createdUser.passwordHash,
        );
        expect(wrongLogin).toBe(false);

        // Validar MustChangePasswordGuard
        const guard = new MustChangePasswordGuard();

        // 1. Intento de acceder a ruta operativa con mustChangePassword = true -> debe bloquear (403)
        const mockContextOperational = {
          switchToHttp: () => ({
            getRequest: () => ({
              user: {
                id: createdUser.id,
                mustChangePassword: true,
                roles: [{ name: 'CAJERO' }],
              },
              url: '/users/profile',
            }),
          }),
        } as any;
        expect(() => guard.canActivate(mockContextOperational)).toThrow(
          ForbiddenException,
        );

        // 2. Intento de acceder a /auth/change-password con mustChangePassword = true -> debe permitir
        const mockContextChangePass = {
          switchToHttp: () => ({
            getRequest: () => ({
              user: { id: createdUser.id, mustChangePassword: true },
              url: '/auth/change-password',
            }),
          }),
        } as any;
        expect(guard.canActivate(mockContextChangePass)).toBe(true);

        // 3. Intento de acceder a /auth/logout con mustChangePassword = true -> debe permitir
        const mockContextLogout = {
          switchToHttp: () => ({
            getRequest: () => ({
              user: { id: createdUser.id, mustChangePassword: true },
              url: '/auth/logout',
            }),
          }),
        } as any;
        expect(guard.canActivate(mockContextLogout)).toBe(true);

        // 4. Tras cambiar contraseña, mustChangePassword = false libera el acceso operativo conservando roles/permisos
        createdUser.mustChangePassword = false;
        const mockContextAfterChange = {
          switchToHttp: () => ({
            getRequest: () => ({
              user: {
                id: createdUser.id,
                mustChangePassword: false,
                roles: [{ name: 'CAJERO' }],
              },
              url: '/users/profile',
            }),
          }),
        } as any;
        expect(guard.canActivate(mockContextAfterChange)).toBe(true);
      });
    });

    describe('Restricciones de privilegios en alta', () => {
      it('actor sin privilegios intentando asignar rol ADMIN es rechazado con ForbiddenException', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([
          { id: 'role-admin-id', name: 'ADMIN' },
        ]);

        const ordinaryActor = { id: 'ordinary-user', roles: ['EMPLEADO'] };
        await expect(
          service.create(
            {
              firstName: 'Test',
              lastName: 'Admin',
              username: 'test.admin',
              email: 'test.admin@empresa.com',
              roleIds: ['role-admin-id'],
            },
            ordinaryActor,
          ),
        ).rejects.toThrow(ForbiddenException);
      });

      it('actor SUPERADMIN puede asignar rol ADMIN exitosamente y retorna temporaryPassword', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([
          { id: 'role-admin-id', name: 'ADMIN' },
        ]);
        mockUserRepository.save.mockImplementationOnce((u) =>
          Promise.resolve({ id: 'new-admin-id', ...u }),
        );

        const superAdminActor = { id: 'super-id', roles: ['SUPERADMIN'] };
        const result = await service.create(
          {
            firstName: 'Nuevo',
            lastName: 'Admin',
            username: 'nuevo.admin',
            email: 'nuevo.admin@empresa.com',
            roleIds: ['role-admin-id'],
          },
          superAdminActor,
        );

        expect(result.user).toBeDefined();
        expect(result.temporaryPassword).toHaveLength(16);
        expect((result as any).invitationSent).toBeUndefined();
      });
    });

    describe('Casos negativos y transaccionales', () => {
      it('rollback transaccional si falla la inserción en BD nunca entrega contraseña', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([
          { id: 'role-id', name: 'CLIENTE' },
        ]);
        mockUserRepository.save.mockRejectedValueOnce(
          new Error('DB_FATAL_ERROR'),
        );

        await expect(
          service.create({
            firstName: 'Fallo',
            lastName: 'Transaccion',
            username: 'fallo.tx',
            email: 'fallo.tx@empresa.com',
            roleIds: ['role-id'],
          }),
        ).rejects.toThrow('DB_FATAL_ERROR');

        expect(mockPasswordResetTokenRepository.save).not.toHaveBeenCalled();
      });
    });
  });

  describe('BE-FIX/ALL-05: Inicio de sesión ERP por nombre de usuario con transición de cuentas existentes', () => {
    it('debe rechazar colisiones de username insensibles a mayúsculas (Fernando, fernando, FERNANDO)', async () => {
      const existingUser = {
        id: 'user-fernando-id',
        username: 'fernando',
        email: 'fernando@empresa.com',
      };

      mockQueryBuilder.where.mockImplementation(function (
        this: any,
        sql: string,
      ) {
        this._lastSql = sql;
        return this;
      });
      mockQueryBuilder.getOne.mockImplementation(function (this: any) {
        if (String(this._lastSql || '').includes('LOWER(user.username)')) {
          return Promise.resolve(existingUser);
        }
        return Promise.resolve(null);
      });

      const variations = ['Fernando', 'fernando', 'FERNANDO'];

      for (const variant of variations) {
        await expect(
          service.create({
            firstName: 'Fernando',
            lastName: 'Gómez',
            username: variant,
            email: `fernando.${variant.toLowerCase()}@empresa.com`,
            roleIds: ['role-id'],
          }),
        ).rejects.toThrow(ConflictException);
      }
    });

    it('debe manejar constraint de PostgreSQL (error 23505) ante condiciones de carrera en username y email', async () => {
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-id', name: 'CLIENTE' },
      ]);

      const pgUsernameError: any = new Error(
        'duplicate key value violates unique constraint "UQ_users_lower_username"',
      );
      pgUsernameError.code = '23505';
      pgUsernameError.constraint = 'UQ_users_lower_username';
      pgUsernameError.detail = 'Key (lower(username))=(carlos) already exists.';
      mockUserRepository.save.mockRejectedValueOnce(pgUsernameError);

      try {
        await service.create({
          firstName: 'Carlos',
          lastName: 'Pérez',
          username: 'carlos',
          email: 'carlos.unique@empresa.com',
          roleIds: ['role-id'],
        });
        fail('Debió lanzar USERNAME_ALREADY_EXISTS');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err.getResponse()).toMatchObject({
          code: 'USERNAME_ALREADY_EXISTS',
        });
      }

      const pgEmailError: any = new Error(
        'duplicate key value violates unique constraint "UQ_97672ac88f789774dd47f7c8be3"',
      );
      pgEmailError.code = '23505';
      pgEmailError.constraint = 'UQ_97672ac88f789774dd47f7c8be3';
      mockUserRepository.save.mockRejectedValueOnce(pgEmailError);

      try {
        await service.create({
          firstName: 'Carlos',
          lastName: 'Pérez',
          username: 'carlos.emaildup',
          email: 'carlos.unique@empresa.com',
          roleIds: ['role-id'],
        });
        fail('Debió lanzar EMAIL_ALREADY_EXISTS');
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        expect(err.getResponse()).toMatchObject({
          code: 'EMAIL_ALREADY_EXISTS',
        });
      }
    });

    it('debe persistir el username normalizado en minúsculas en alta exitosa sin usar correo', async () => {
      let savedUser: any = null;
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-id', name: 'CLIENTE' },
      ]);
      mockUserRepository.save.mockImplementationOnce((u) => {
        savedUser = { id: 'new-id', ...u };
        return Promise.resolve(savedUser);
      });

      const result = await service.create({
        firstName: 'Mario',
        lastName: 'Bros',
        username: '  Mario.Bros  ',
        email: 'mario.bros@empresa.com',
        roleIds: ['role-id'],
      });

      expect(savedUser.username).toBe('mario.bros');
      expect(result.user.username).toBe('mario.bros');
      expect(result.temporaryPassword).toHaveLength(16);
      expect((result.user as any).passwordHash).toBeUndefined();
    });
  });

  describe('BE-FIX/EQP01-02: Literalidad de _, soft-deleted, atomicidad y concurrencia', () => {
    it('usa LOWER(user.username) = :username con _ literal sin generar falso conflicto contra userA1', async () => {
      const existingUsers = [
        { id: 'u-a1', username: 'usera1', deletedAt: null },
      ];
      const whereCalls: Array<{ sql: string; params: any }> = [];

      mockQueryBuilder.where.mockImplementation(function (
        this: any,
        sql: string,
        params: any,
      ) {
        whereCalls.push({ sql, params });
        this._lastSql = sql;
        this._lastParams = params;
        return this;
      });
      mockQueryBuilder.getOne.mockImplementation(function (this: any) {
        if (String(this._lastSql || '').includes('LOWER(user.username)')) {
          const found = existingUsers.find(
            (u) => u.username === this._lastParams?.username,
          );
          return Promise.resolve(found ?? null);
        }
        return Promise.resolve(null);
      });

      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-id', name: 'EMPLEADO' },
      ]);
      mockUserRepository.save.mockImplementationOnce((u) =>
        Promise.resolve({ id: 'u-underscore', ...u }),
      );

      const res = await service.create({
        firstName: 'User',
        lastName: 'Uno',
        username: 'user_1',
        email: 'user_1@empresa.com',
        roleIds: ['role-id'],
      });

      expect(res.user.username).toBe('user_1');
      expect(whereCalls).toContainEqual({
        sql: 'LOWER(user.username) = :username',
        params: { username: 'user_1' },
      });
      expect(mockQueryBuilder.withDeleted).toHaveBeenCalled();
    });

    it('rechaza duplicados soft-deleted de email y username sin reactivar silenciosamente', async () => {
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'deleted-email-id',
        email: 'baja@empresa.com',
        deletedAt: new Date('2026-01-01T00:00:00.000Z'),
      });

      await expect(
        service.create({
          firstName: 'Baja',
          lastName: 'Email',
          username: 'nuevo.usuario',
          email: 'baja@empresa.com',
          roleIds: ['role-id'],
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'EMAIL_ALREADY_EXISTS' }),
      });

      mockQueryBuilder.getOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'deleted-username-id',
          username: 'usuario.baja',
          deletedAt: new Date('2026-01-01T00:00:00.000Z'),
        });

      await expect(
        service.create({
          firstName: 'Baja',
          lastName: 'Username',
          username: 'usuario.baja',
          email: 'nuevo@empresa.com',
          roleIds: ['role-id'],
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'USERNAME_ALREADY_EXISTS' }),
      });

      expect(mockUserRepository.save).not.toHaveBeenCalled();
    });

    it('concurrencia: dos altas simultáneas con mismo username producen 1 éxito y 1 ConflictException USERNAME_ALREADY_EXISTS', async () => {
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-id', name: 'EMPLEADO' },
      ]);

      let persisted = false;
      mockUserRepository.save.mockImplementation(async (u) => {
        if (!persisted) {
          persisted = true;
          return { id: 'concurrent-user-1', ...u };
        }
        const pgErr: any = new Error('duplicate key');
        pgErr.code = '23505';
        pgErr.constraint = 'UQ_users_lower_username';
        throw pgErr;
      });

      const payload = {
        firstName: 'Ana',
        lastName: 'Concurrencia',
        username: 'ana.concurrente',
        email: 'ana.c@empresa.com',
        roleIds: ['role-id'],
      };

      const results = await Promise.allSettled([
        service.create(payload),
        service.create(payload),
      ]);

      const fulfilled = results.filter(
        (r): r is PromiseFulfilledResult<any> => r.status === 'fulfilled',
      );
      const rejected = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(ConflictException);
      expect(rejected[0].reason.getResponse()).toMatchObject({
        code: 'USERNAME_ALREADY_EXISTS',
      });
    });

    it('atomicidad y ausencia de correo: fallo al insertar permisos revierte transacción y servicio sin MailService crea usuario sin error', async () => {
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-id', name: 'EMPLEADO' },
      ]);
      mockUserRepository.save.mockImplementationOnce((u) =>
        Promise.resolve({ id: 'tx-user-1', ...u }),
      );
      mockUserModulePermissionRepository.save.mockRejectedValueOnce(
        new Error('UMP_INSERT_FAILED'),
      );

      await expect(
        service.create({
          firstName: 'Rollback',
          lastName: 'Permiso',
          username: 'rollback.perm',
          email: 'rollback@empresa.com',
          roleIds: ['role-id'],
          modulePermissions: ['dashboard'],
        }),
      ).rejects.toThrow('UMP_INSERT_FAILED');

      const serviceWithoutMail = new UsersService(
        mockUserRepository as any,
        mockRoleRepository as any,
        mockPasswordResetTokenRepository as any,
        mockUserModulePermissionRepository as any,
        mockDataSource as any,
        mockRefreshTokenService as any,
      );

      mockUserRepository.save.mockImplementationOnce((u) =>
        Promise.resolve({ id: 'no-mail-user-1', ...u }),
      );
      const noMailRes = await serviceWithoutMail.create({
        firstName: 'Sin',
        lastName: 'Correo',
        username: 'sin.correo',
        email: 'sinc@empresa.com',
        roleIds: ['role-id'],
      });
      expect(noMailRes.user.username).toBe('sin.correo');
      expect(noMailRes.temporaryPassword).toHaveLength(16);
    });

    it('rechaza BadRequestException si username se envía vacío tras normalizar (sin fallback al correo)', async () => {
      await expect(
        service.create({
          firstName: 'Vacio',
          lastName: 'User',
          username: '   ',
          email: 'fallback.attempt@empresa.com',
          roleIds: ['role-id'],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('BE-FIX/EQP01-05: Edición, listado, detalle y baja de empleados', () => {
    it('update normaliza username, permite omitirlo o conservar el mismo, y rechaza colisiones activas o soft-deleted', async () => {
      const baseUser = {
        id: 'user-uuid-1',
        username: 'ana.g',
        firstName: 'Ana',
        lastName: 'G',
        email: 'ana@empresa.com',
        phone: '7000-0000',
        passwordHash: '$2b$10$preserved',
        mustChangePassword: true,
        failedLoginAttempts: 2,
        isBlocked: false,
        lockedUntil: null,
        isActive: true,
        deletedAt: null,
        tokenVersion: 1,
        roles: [{ id: 'role-1', name: 'EMPLEADO' }],
        modulePermissions: [],
      } as unknown as User;

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      mockUserRepository.save.mockImplementation((u) => Promise.resolve(u));
      mockQueryBuilder.getOne.mockResolvedValue(null);

      const updated = await service.update('user-uuid-1', {
        username: '  Ana.Actualizada  ',
        phone: '',
      });

      expect(updated.username).toBe('ana.actualizada');
      expect(updated.phone).toBeNull();
      expect((updated as any).passwordHash).toBeUndefined();
      expect(mockUserRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          passwordHash: '$2b$10$preserved',
          mustChangePassword: true,
          failedLoginAttempts: 2,
        }),
      );
      expect(updated.mustChangePassword).toBe(true);
      expect(updated.failedLoginAttempts).toBe(2);

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      const sameUsernameRes = await service.update('user-uuid-1', {
        username: '  ANA.G ',
      });
      expect(sameUsernameRes.username).toBe('ana.g');

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      mockQueryBuilder.getOne.mockResolvedValueOnce({
        id: 'other-deleted-user',
        username: 'duplicado',
        deletedAt: new Date(),
      });
      await expect(
        service.update('user-uuid-1', { username: 'duplicado' }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'USERNAME_ALREADY_EXISTS' }),
      });

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      mockQueryBuilder.getOne.mockResolvedValue(null);
      mockUserRepository.save.mockRejectedValueOnce({
        code: '23505',
        detail: 'Key (lower(username))=(ocupado) already exists.',
      });
      await expect(
        service.update('user-uuid-1', { username: 'ocupado' }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'USERNAME_ALREADY_EXISTS' }),
      });

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      mockUserRepository.save.mockRejectedValueOnce({
        code: '23505',
        detail: 'Key (lower(email))=(dup@empresa.com) already exists.',
      });
      await expect(
        service.update('user-uuid-1', { email: 'dup@empresa.com' }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'EMAIL_ALREADY_EXISTS' }),
      });
    });

    it('update maneja valores null inesperados sin lanzar error de .trim()', async () => {
      const baseUser = {
        id: 'user-uuid-2',
        username: 'carlos.r',
        firstName: 'Carlos',
        lastName: 'R',
        email: 'carlos@empresa.com',
        phone: '7111-2222',
        isActive: true,
        roles: [{ id: 'role-1', name: 'EMPLEADO' }],
        modulePermissions: [],
      } as unknown as User;

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      await expect(
        service.update('user-uuid-2', { firstName: null as any }),
      ).rejects.toThrow(BadRequestException);

      mockUserRepository.findOne.mockResolvedValue({ ...baseUser });
      await expect(
        service.update('user-uuid-2', { username: null as any }),
      ).rejects.toThrow(BadRequestException);
    });

    it('findAll busca en username y nombre completo escapando % y _, filtra roleId vía EXISTS y ordena con tiebreaker id DESC', async () => {
      mockQueryBuilder.getManyAndCount.mockResolvedValueOnce([
        [
          {
            id: 'u-1',
            username: 'maria_pos',
            firstName: 'Maria',
            lastName: 'Lopez',
            email: 'maria@empresa.com',
            roles: [
              { id: 'r-1', name: 'CAJERO' },
              { id: 'r-2', name: 'EMPLEADO' },
            ],
            modulePermissions: [
              { moduleCode: 'pos' },
              { moduleCode: 'orders' },
            ],
          },
        ],
        1,
      ]);

      const result = await service.findAll(1, 150, {
        search: 'maria_100%',
        roleId: 'r-1',
        isActive: true,
      });

      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining(
          "LOWER(user.username) LIKE :search ESCAPE '\\'",
        ),
        expect.objectContaining({ search: '%maria\\_100\\%%' }),
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining("CONCAT(user.firstName, ' ', user.lastName)"),
        expect.objectContaining({ search: '%maria\\_100\\%%' }),
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        expect.stringContaining('EXISTS (SELECT 1 FROM user_roles'),
        { roleId: 'r-1' },
      );
      expect(mockQueryBuilder.andWhere).toHaveBeenCalledWith(
        'user.isActive = :isActive',
        { isActive: true },
      );
      expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith(
        'user.createdAt',
        'DESC',
      );
      expect(mockQueryBuilder.addOrderBy).toHaveBeenCalledWith(
        'user.id',
        'DESC',
      );
      expect(mockQueryBuilder.take).toHaveBeenCalledWith(100);
      expect(result.users[0].roles).toHaveLength(2);
      expect(result.users[0].modulePermissions).toEqual(['pos', 'orders']);
      expect(result.meta).toEqual({
        total: 1,
        page: 1,
        limit: 100,
        totalPages: 1,
      });
    });

    it('findOne retorna códigos de permisos/módulos y lanza NotFoundException si no existe o está soft-deleted', async () => {
      mockUserRepository.findOne.mockResolvedValueOnce(null);
      await expect(service.findOne('missing-id')).rejects.toThrow(
        NotFoundException,
      );

      mockUserRepository.findOne.mockResolvedValueOnce({
        id: 'deleted-id',
        deletedAt: new Date(),
      });
      await expect(service.findOne('deleted-id')).rejects.toThrow(
        NotFoundException,
      );

      mockUserRepository.findOne.mockResolvedValueOnce({
        id: 'valid-id',
        username: 'valid.user',
        deletedAt: null,
        roles: [
          {
            id: 'r-1',
            name: 'ADMIN',
            permissions: [{ code: 'users.read' }, { code: 'users.update' }],
          },
        ],
        modulePermissions: [{ moduleCode: 'users' }],
      });
      const found = await service.findOne('valid-id');
      expect(found.permissions).toEqual(['users.read', 'users.update']);
      expect(found.modulePermissions).toEqual(['users']);
    });

    it('remove ejecuta baja lógica transaccional revocando sesiones con manager, incrementando tokenVersion y revirtiendo si falla', async () => {
      const targetUser = {
        id: 'emp-delete-1',
        isActive: true,
        tokenVersion: 3,
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
      } as unknown as User;

      mockUserRepository.findOne.mockResolvedValue({ ...targetUser });
      mockUserRepository.save.mockImplementationOnce((u) => Promise.resolve(u));
      mockUserRepository.softRemove.mockImplementationOnce((u) =>
        Promise.resolve({ ...u, deletedAt: new Date() }),
      );

      const deleted = await service.remove('emp-delete-1');
      expect(deleted.isActive).toBe(false);
      expect(deleted.tokenVersion).toBe(4);
      expect(mockRefreshTokenService.revokeAllUserTokens).toHaveBeenCalledWith(
        'emp-delete-1',
        mockEntityManager,
      );

      mockUserRepository.findOne.mockResolvedValue({
        id: 'already-deleted',
        deletedAt: new Date(),
      });
      await expect(service.remove('already-deleted')).rejects.toThrow(
        NotFoundException,
      );

      mockUserRepository.findOne.mockResolvedValue({
        id: 'emp-rollback',
        isActive: true,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ name: 'EMPLEADO' }],
      });
      mockUserRepository.save.mockResolvedValueOnce({ id: 'emp-rollback' });
      mockUserRepository.softRemove.mockResolvedValueOnce({
        id: 'emp-rollback',
      });
      mockRefreshTokenService.revokeAllUserTokens.mockRejectedValueOnce(
        new Error('DB revoke failure'),
      );
      await expect(service.remove('emp-rollback')).rejects.toThrow(
        'DB revoke failure',
      );
    });
  });

  describe('BE-FIX/EQP01-06: Jerarquía unificada, paridad PATCH/PUT, sesiones y serialización de SUPERADMIN', () => {
    it('aplica jerarquía actor vs objetivo en todas las mutaciones y rechaza actor ordinario o inactivo con 403', async () => {
      const superTarget = {
        id: 'super-target-1',
        username: 'super.root',
        firstName: 'Root',
        lastName: 'Admin',
        email: 'root@empresa.com',
        isActive: true,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ id: 'role-super', name: 'SUPERADMIN' }],
        modulePermissions: [],
      } as unknown as User;

      const adminTarget = {
        id: 'admin-target-1',
        username: 'admin.sub',
        firstName: 'Sub',
        lastName: 'Admin',
        email: 'subadmin@empresa.com',
        isActive: true,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ id: 'role-admin', name: 'ADMIN' }],
        modulePermissions: [],
      } as unknown as User;

      const empTarget = {
        id: 'emp-target-1',
        username: 'emp.uno',
        firstName: 'Emp',
        lastName: 'Uno',
        email: 'emp@empresa.com',
        isActive: true,
        tokenVersion: 1,
        deletedAt: null,
        roles: [{ id: 'role-emp', name: 'EMPLEADO' }],
        modulePermissions: [],
      } as unknown as User;

      const adminActor = {
        id: 'actor-admin',
        roles: ['ADMIN'],
        isActive: true,
      };
      const superActor = {
        id: 'actor-super',
        roles: ['SUPERADMIN'],
        isActive: true,
      };
      const teamEmployeeActor = {
        id: 'actor-team',
        roles: ['EMPLEADO'],
        modulePermissions: ['team'],
        isActive: true,
      };
      const inactiveAdminActor = {
        id: 'actor-inactive',
        roles: ['ADMIN'],
        isActive: false,
      };

      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-super', name: 'SUPERADMIN' },
      ]);
      mockQueryBuilder.getOne.mockResolvedValue(null);

      await expect(
        service.create(
          {
            firstName: 'Escalar',
            lastName: 'Super',
            username: 'escalar.super',
            email: 'escalar@empresa.com',
            roleIds: ['role-super'],
          },
          adminActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.create(
          {
            firstName: 'Emp',
            lastName: 'Team',
            username: 'emp.team',
            email: 'empteam@empresa.com',
            roleIds: ['role-emp'],
          },
          teamEmployeeActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(
          'emp-target-1',
          { firstName: 'Hack' },
          inactiveAdminActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      mockUserRepository.findOne.mockResolvedValue(superTarget);
      await expect(
        service.update('super-target-1', { firstName: 'Mod' }, adminActor),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update('super-target-1', { isActive: false }, adminActor),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.remove('super-target-1', adminActor),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.assignRoles(
          'super-target-1',
          { roleIds: ['role-emp'] },
          adminActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      mockQueryRunner.manager.findOne.mockImplementation(
        async (_entity: any, opts: any) => {
          if (opts?.relations?.includes('roles')) {
            return { roles: superTarget.roles };
          }
          return { ...superTarget };
        },
      );
      await expect(
        service.generateTemporaryPassword('super-target-1', adminActor),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.unlockUser('super-target-1', adminActor),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.unlockAndResetPassword('super-target-1', adminActor),
      ).rejects.toThrow(ForbiddenException);

      const originalManagerFindOne = (mockEntityManager as any).findOne;
      (mockEntityManager as any).findOne = jest
        .fn()
        .mockResolvedValue(superTarget);
      try {
        await expect(
          service.replaceUserModulePermissions(
            'super-target-1',
            { modulePermissions: ['pos'] },
            adminActor,
          ),
        ).rejects.toThrow(ForbiddenException);
      } finally {
        (mockEntityManager as any).findOne = originalManagerFindOne;
      }

      mockUserRepository.findOne.mockResolvedValue(adminTarget);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-emp', name: 'EMPLEADO' },
      ]);
      await expect(
        service.assignRoles(
          'admin-target-1',
          { roleIds: ['role-emp'] },
          teamEmployeeActor,
        ),
      ).rejects.toThrow(ForbiddenException);

      mockRoleRepository.findBy.mockResolvedValue([]);
      await expect(
        service.assignRoles(
          'admin-target-1',
          { roleIds: ['role-missing'] },
          superActor,
        ),
      ).rejects.toThrow(NotFoundException);

      mockUserRepository.findOne.mockResolvedValue(empTarget);
      mockUserRepository.save.mockImplementation((u) => Promise.resolve(u));
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-admin', name: 'ADMIN' },
      ]);
      const promotedBySuper = await service.update(
        'emp-target-1',
        { roleIds: ['role-admin'] },
        superActor,
      );
      expect(promotedBySuper.roles[0].name).toBe('ADMIN');
    });

    it('mantiene paridad entre PATCH y PUT para modulePermissions, rechaza privilegiados y solo invalida sesiones ante cambios reales', async () => {
      const adminTarget = {
        id: 'admin-target-mod',
        isActive: true,
        deletedAt: null,
        tokenVersion: 3,
        roles: [{ id: 'role-admin', name: 'ADMIN' }],
        modulePermissions: [],
      } as unknown as User;

      mockUserRepository.findOne.mockResolvedValue(adminTarget);
      await expect(
        service.update(
          'admin-target-mod',
          { modulePermissions: ['dashboard'] },
          { id: 'super-1', roles: ['SUPERADMIN'] },
        ),
      ).rejects.toThrow(ForbiddenException);

      const ordinaryUser = {
        id: 'emp-mod-1',
        firstName: 'Emp',
        lastName: 'Mod',
        email: 'empmod@empresa.com',
        username: 'emp.mod',
        isActive: true,
        deletedAt: null,
        tokenVersion: 5,
        roles: [{ id: 'role-emp', name: 'EMPLEADO' }],
        modulePermissions: [{ moduleCode: 'dashboard' }],
      } as unknown as User;

      mockUserRepository.findOne.mockResolvedValue({ ...ordinaryUser });

      await expect(
        service.update(
          'emp-mod-1',
          { modulePermissions: null as any },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(BadRequestException);

      await service.update(
        'emp-mod-1',
        { modulePermissions: [' dashboard '] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );
      expect(mockUserModulePermissionRepository.delete).not.toHaveBeenCalled();
      expect(
        mockRefreshTokenService.revokeAllUserTokens,
      ).not.toHaveBeenCalled();
      expect(mockUserRepository.save).not.toHaveBeenCalled();

      await service.assignRoles(
        'emp-mod-1',
        { roleIds: ['role-emp'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );
      expect(
        mockRefreshTokenService.revokeAllUserTokens,
      ).not.toHaveBeenCalled();

      const insertQb = {
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        orIgnore: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ identifiers: [] }),
      };
      const origCreateQb = (mockEntityManager as any).createQueryBuilder;
      const origUpdate = (mockEntityManager as any).update;
      (mockEntityManager as any).createQueryBuilder = jest.fn(() => ({
        insert: jest.fn(() => insertQb),
      }));
      (mockEntityManager as any).update = jest
        .fn()
        .mockResolvedValue({ affected: 1 });

      try {
        mockUserRepository.findOne.mockResolvedValue({
          ...ordinaryUser,
          tokenVersion: 5,
        });
        await service.update(
          'emp-mod-1',
          { modulePermissions: ['orders'] },
          { id: 'admin-1', roles: ['ADMIN'] },
        );

        expect(mockUserModulePermissionRepository.delete).toHaveBeenCalled();
        expect(insertQb.orIgnore).toHaveBeenCalled();
        expect((mockEntityManager as any).update).toHaveBeenCalledWith(
          User,
          { id: 'emp-mod-1' },
          { tokenVersion: 6 },
        );
        expect(mockUserRepository.save).not.toHaveBeenCalled();
        expect(
          mockRefreshTokenService.revokeAllUserTokens,
        ).toHaveBeenCalledWith('emp-mod-1', mockEntityManager);
      } finally {
        (mockEntityManager as any).createQueryBuilder = origCreateQb;
        (mockEntityManager as any).update = origUpdate;
      }
    });

    it('serializa cambios simultáneos sobre SUPERADMIN distintos mediante pg_advisory_xact_lock y devuelve 409 al segundo', async () => {
      const activeSuperadmins = new Map<string, any>([
        [
          'super-a',
          {
            id: 'super-a',
            isActive: true,
            deletedAt: null,
            tokenVersion: 1,
            roles: [{ id: 'role-super', name: 'SUPERADMIN' }],
          },
        ],
        [
          'super-b',
          {
            id: 'super-b',
            isActive: true,
            deletedAt: null,
            tokenVersion: 1,
            roles: [{ id: 'role-super', name: 'SUPERADMIN' }],
          },
        ],
      ]);

      let advisoryChain: Promise<void> = Promise.resolve();
      const advisoryCalls: any[][] = [];

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        let releaseLock!: () => void;
        const prev = advisoryChain;
        const gate = new Promise<void>((resolve) => {
          releaseLock = resolve;
        });
        advisoryChain = prev.then(() => gate);

        const txManager = {
          query: jest.fn(async (sql: string, params?: any[]) => {
            advisoryCalls.push([sql, params]);
            await prev;
            return [{ pg_advisory_xact_lock: '' }];
          }),
          getRepository: jest.fn((entity: any) => {
            if (entity === User) {
              return {
                findOne: jest.fn(async (opts: any) => {
                  const id = opts?.where?.id;
                  const found = activeSuperadmins.get(id);
                  if (!found) return null;
                  if (opts?.where?.isActive === true && !found.isActive)
                    return null;
                  return { ...found };
                }),
                createQueryBuilder: jest.fn(() => ({
                  innerJoin: jest.fn().mockReturnThis(),
                  where: jest.fn().mockReturnThis(),
                  getCount: jest.fn(
                    async () =>
                      Array.from(activeSuperadmins.values()).filter(
                        (u) => u.isActive && !u.deletedAt,
                      ).length,
                  ),
                })),
                save: jest.fn(async (u: any) => {
                  await new Promise((r) => setTimeout(r, 15));
                  activeSuperadmins.set(u.id, { ...u });
                  return u;
                }),
                softRemove: jest.fn(async (u: any) => {
                  const deleted = { ...u, deletedAt: new Date() };
                  activeSuperadmins.set(u.id, deleted);
                  return deleted;
                }),
              };
            }
            if (entity === Role) return mockRoleRepository;
            return null;
          }),
        };

        try {
          return await cb(txManager);
        } finally {
          releaseLock();
        }
      });

      const actorSuper = {
        id: 'actor-super',
        roles: ['SUPERADMIN'],
        isActive: true,
      };
      const results = await Promise.allSettled([
        service.remove('super-a', actorSuper),
        service.update('super-b', { isActive: false }, actorSuper),
      ]);

      expect(advisoryCalls.length).toBe(2);
      expect(advisoryCalls[0][0]).toContain('pg_advisory_xact_lock');

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(ConflictException);
      expect(
        Array.from(activeSuperadmins.values()).filter(
          (u) => u.isActive && !u.deletedAt,
        ),
      ).toHaveLength(1);

      mockDataSource.transaction.mockImplementation((cb: any) =>
        cb(mockEntityManager),
      );
    });
  });

  describe('BE-FIX/EQP01-07: Concurrencia de unicidad en alta y edición (username/email)', () => {
    it('altas simultáneas con mismo username (distintas mayúsculas) o mismo email preservan unicidad y devuelven 409', async () => {
      const committedUsers: any[] = [];
      const claimedUsernames = new Set<string>();
      const claimedEmails = new Set<string>();

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const txUserRepo = {
          createQueryBuilder: jest.fn(() => {
            let params: Record<string, string> = {};
            const qb: any = {
              withDeleted: jest.fn().mockReturnThis(),
              where: jest.fn((_sql: string, p: Record<string, string>) => {
                params = p;
                return qb;
              }),
              getOne: jest.fn(async () => {
                if (params.email) {
                  return (
                    committedUsers.find(
                      (u) => u.email.toLowerCase() === params.email,
                    ) || null
                  );
                }
                if (params.username) {
                  return (
                    committedUsers.find(
                      (u) => u.username.toLowerCase() === params.username,
                    ) || null
                  );
                }
                return null;
              }),
            };
            return qb;
          }),
          create: jest.fn((data: any) => ({ ...data })),
          save: jest.fn(async (entity: any) => {
            await new Promise((r) => setTimeout(r, 10));
            const lowerUser = entity.username.toLowerCase();
            const lowerEmail = entity.email.toLowerCase();
            if (claimedUsernames.has(lowerUser)) {
              throw Object.assign(new Error('duplicate key value'), {
                code: '23505',
                constraint: 'uq_users_lower_username',
              });
            }
            if (claimedEmails.has(lowerEmail)) {
              throw Object.assign(new Error('duplicate key value'), {
                code: '23505',
                constraint: 'uq_97672ac88f789774dd47f7c8be3',
              });
            }
            claimedUsernames.add(lowerUser);
            claimedEmails.add(lowerEmail);
            const saved = {
              id: `created-${committedUsers.length + 1}`,
              ...entity,
            };
            committedUsers.push(saved);
            return saved;
          }),
        };

        return cb({
          getRepository: (entity: any) => {
            if (entity === User) return txUserRepo;
            if (entity === Role) return mockRoleRepository;
            if (entity === UserModulePermission)
              return mockUserModulePermissionRepository;
            return null;
          },
        });
      });

      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-emp', name: 'EMPLEADO' },
      ]);
      const adminActor = { id: 'admin-1', roles: ['ADMIN'], isActive: true };

      const createUsernameRace = await Promise.allSettled([
        service.create(
          {
            firstName: 'Uno',
            lastName: 'User',
            username: 'Caja.Uno',
            email: 'caja1@empresa.com',
            roleIds: ['role-emp'],
          },
          adminActor,
        ),
        service.create(
          {
            firstName: 'Dos',
            lastName: 'User',
            username: 'caja.uno',
            email: 'caja2@empresa.com',
            roleIds: ['role-emp'],
          },
          adminActor,
        ),
      ]);

      expect(
        createUsernameRace.filter((r) => r.status === 'fulfilled'),
      ).toHaveLength(1);
      const userRaceRejected = createUsernameRace.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(userRaceRejected).toHaveLength(1);
      expect(userRaceRejected[0].reason).toBeInstanceOf(ConflictException);
      expect(userRaceRejected[0].reason.response.code).toBe(
        'USERNAME_ALREADY_EXISTS',
      );
      expect(committedUsers).toHaveLength(1);

      const createEmailRace = await Promise.allSettled([
        service.create(
          {
            firstName: 'Tres',
            lastName: 'User',
            username: 'caja.tres',
            email: 'Dup.Mail@Empresa.com',
            roleIds: ['role-emp'],
          },
          adminActor,
        ),
        service.create(
          {
            firstName: 'Cuatro',
            lastName: 'User',
            username: 'caja.cuatro',
            email: 'dup.mail@empresa.com',
            roleIds: ['role-emp'],
          },
          adminActor,
        ),
      ]);

      expect(
        createEmailRace.filter((r) => r.status === 'fulfilled'),
      ).toHaveLength(1);
      const emailRaceRejected = createEmailRace.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(emailRaceRejected).toHaveLength(1);
      expect(emailRaceRejected[0].reason).toBeInstanceOf(ConflictException);
      expect(emailRaceRejected[0].reason.response.code).toBe(
        'EMAIL_ALREADY_EXISTS',
      );
      expect(committedUsers).toHaveLength(2);

      mockDataSource.transaction.mockImplementation((cb: any) =>
        cb(mockEntityManager),
      );
    });

    it('ediciones simultáneas compitiendo por el mismo username o email devuelven 409 al segundo sin corromper registros', async () => {
      const usersMap = new Map<string, any>([
        [
          'u-1',
          {
            id: 'u-1',
            firstName: 'Uno',
            lastName: 'Uno',
            username: 'uno.orig',
            email: 'uno@empresa.com',
            isActive: true,
            deletedAt: null,
            roles: [{ id: 'role-emp', name: 'EMPLEADO', permissions: [] }],
            modulePermissions: [],
          },
        ],
        [
          'u-2',
          {
            id: 'u-2',
            firstName: 'Dos',
            lastName: 'Dos',
            username: 'dos.orig',
            email: 'dos@empresa.com',
            isActive: true,
            deletedAt: null,
            roles: [{ id: 'role-emp', name: 'EMPLEADO', permissions: [] }],
            modulePermissions: [],
          },
        ],
      ]);

      mockDataSource.transaction.mockImplementation(async (cb: any) => {
        const txUserRepo = {
          findOne: jest.fn(async (opts: any) => {
            const found = usersMap.get(opts?.where?.id);
            return found ? { ...found } : null;
          }),
          createQueryBuilder: jest.fn(() => {
            let params: Record<string, string> = {};
            const qb: any = {
              withDeleted: jest.fn().mockReturnThis(),
              where: jest.fn((_sql: string, p: Record<string, string>) => {
                params = p;
                return qb;
              }),
              getOne: jest.fn(async () => {
                for (const u of usersMap.values()) {
                  if (
                    params.username &&
                    u.username.toLowerCase() === params.username
                  ) {
                    return u;
                  }
                  if (params.email && u.email.toLowerCase() === params.email) {
                    return u;
                  }
                }
                return null;
              }),
            };
            return qb;
          }),
          save: jest.fn(async (entity: any) => {
            await new Promise((r) => setTimeout(r, 10));
            for (const u of usersMap.values()) {
              if (
                u.id !== entity.id &&
                u.username.toLowerCase() === entity.username.toLowerCase()
              ) {
                throw Object.assign(new Error('duplicate key value'), {
                  code: '23505',
                  constraint: 'uq_users_lower_username',
                });
              }
              if (
                u.id !== entity.id &&
                u.email.toLowerCase() === entity.email.toLowerCase()
              ) {
                throw Object.assign(new Error('duplicate key value'), {
                  code: '23505',
                  constraint: 'uq_97672ac88f789774dd47f7c8be3',
                });
              }
            }
            usersMap.set(entity.id, { ...entity });
            return entity;
          }),
        };

        return cb({
          getRepository: (entity: any) => {
            if (entity === User) return txUserRepo;
            if (entity === Role) return mockRoleRepository;
            return null;
          },
        });
      });

      const adminActor = { id: 'admin-1', roles: ['ADMIN'], isActive: true };
      const updateRace = await Promise.allSettled([
        service.update('u-1', { username: 'Alias.Comun' }, adminActor),
        service.update('u-2', { username: 'alias.comun' }, adminActor),
      ]);

      expect(updateRace.filter((r) => r.status === 'fulfilled')).toHaveLength(
        1,
      );
      const rejected = updateRace.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      expect(rejected).toHaveLength(1);
      expect(rejected[0].reason).toBeInstanceOf(ConflictException);
      expect(rejected[0].reason.response.code).toBe('USERNAME_ALREADY_EXISTS');

      const finalUsernames = Array.from(usersMap.values()).map((u) =>
        u.username.toLowerCase(),
      );
      expect(new Set(finalUsernames).size).toBe(2);

      mockDataSource.transaction.mockImplementation((cb: any) =>
        cb(mockEntityManager),
      );
    });
  });
});
