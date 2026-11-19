import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Repository, DataSource } from 'typeorm';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
import { MailService } from '../mail/services/mail.service';
import * as bcrypt from 'bcrypt';

describe('UsersService', () => {
  let service: UsersService;
  let userRepository: Repository<User>;
  let roleRepository: Repository<Role>;
  let passwordResetTokenRepository: any;
  let mailService: any;

  const mockQueryBuilder = {
    innerJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getCount: jest.fn(),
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

  const mockMailService = {
    sendUserInvitationEmail: jest.fn().mockResolvedValue({
      providerMessageId: 'resend_inv_123',
      status: 'accepted',
      acceptedAt: new Date(),
      correlationId: 'corr-123',
    }),
    sendPasswordResetEmail: jest.fn().mockResolvedValue({
      providerMessageId: 'resend_reset_123',
      status: 'accepted',
      acceptedAt: new Date(),
      correlationId: 'corr-123',
    }),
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

  const mockDataSource = {
    transaction: jest.fn((cb) => cb(mockEntityManager)),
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
        {
          provide: MailService,
          useValue: mockMailService,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    userRepository = module.get<Repository<User>>(getRepositoryToken(User));
    roleRepository = module.get<Repository<Role>>(getRepositoryToken(Role));
    passwordResetTokenRepository = module.get(
      getRepositoryToken(PasswordResetToken),
    );
    mailService = module.get<MailService>(MailService);

    jest.clearAllMocks();
  });

  describe('create', () => {
    it('debe crear un usuario exitosamente y despachar invitación por correo sin exponer contraseñas en claro (DoD)', async () => {
      const createUserDto = {
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
        roleIds: ['role-uuid'],
      };

      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-uuid', name: 'CLIENTE' },
      ]);
      mockUserRepository.save.mockImplementation((user) =>
        Promise.resolve({ id: 'new-user-uuid', ...user }),
      );
      mockUserRepository.query.mockResolvedValue([]);

      const result = await service.create(createUserDto);

      expect(result.user.email).toBe(createUserDto.email);
      expect(result.user.firstName).toBe(createUserDto.firstName);
      expect(result.user.lastName).toBe(createUserDto.lastName);
      expect(result.user.mustChangePassword).toBe(true);
      expect(result.invitationSent).toBe(true);
      // DoD: Las respuestas públicas y logs no incluyen una contraseña temporal en texto claro
      expect((result as any).temporaryPassword).toBeUndefined();

      // Verificar que se guardó token de invitación seguro en PasswordResetToken
      expect(mockPasswordResetTokenRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'new-user-uuid',
          used: false,
        }),
      );
      expect(mockPasswordResetTokenRepository.save).toHaveBeenCalled();

      // Verificar que se invocó a MailService.sendUserInvitationEmail
      expect(mockMailService.sendUserInvitationEmail).toHaveBeenCalledWith(
        'john@example.com',
        expect.any(String), // rawToken
        'John Doe',
        expect.any(String), // correlationId
      );

      expect(mockUserRepository.save).toHaveBeenCalled();
      expect(mockUserRepository.query).not.toHaveBeenCalled();
    });

    it('debe manejar fallos del proveedor de correo sin abortar la creación del usuario ni filtrar secretos (07.14)', async () => {
      const createUserDto = {
        firstName: 'Maria',
        lastName: 'Gomez',
        email: 'maria@example.com',
        roleIds: ['role-uuid'],
      };

      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-uuid', name: 'CLIENTE' },
      ]);
      mockUserRepository.save.mockImplementation((user) =>
        Promise.resolve({ id: 'maria-uuid', ...user }),
      );
      mockMailService.sendUserInvitationEmail.mockRejectedValueOnce(
        new Error('Resend network timeout'),
      );

      const result = await service.create(createUserDto);

      expect(result.user.email).toBe('maria@example.com');
      expect(result.invitationSent).toBe(false);
      expect((result as any).temporaryPassword).toBeUndefined();
    });

    it('debe lanzar ConflictException si el correo electrónico ya existe', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'existing-id',
      });

      await expect(
        service.create({
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          roleIds: ['role-uuid'],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe lanzar NotFoundException si algún rol especificado no existe', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([]); // No se encuentra el rol

      await expect(
        service.create({
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          roleIds: ['role-uuid'],
        }),
      ).rejects.toThrow(NotFoundException);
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

      mockUserRepository.findOne.mockImplementation(({ where }) => {
        if (where.id === 'user-uuid') return Promise.resolve(mockUser);
        if (where.email === 'duplicate@example.com')
          return Promise.resolve({ id: 'other-uuid' } as User);
        return Promise.resolve(null);
      });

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
      );
    });
  });

  describe('resendInvitation y generateTemporaryPassword (DoD)', () => {
    it('debe reenviar invitación invalidando tokens previos y despachando por correo sin exponer contraseñas', async () => {
      const mockUser = {
        id: 'user-uuid-inv',
        email: 'collaborator@company.com',
        firstName: 'Carlos',
        lastName: 'Ruiz',
        isBlocked: false,
        lockedUntil: null,
        roles: [{ id: 'role-1', name: 'VENDEDOR' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockUser);

      const result = await service.resendInvitation('user-uuid-inv');

      expect(result.invitationSent).toBe(true);
      expect((result as any).temporaryPassword).toBeUndefined();

      // Debe invalidar tokens previos
      expect(mockPasswordResetTokenRepository.update).toHaveBeenCalledWith(
        { userId: 'user-uuid-inv', used: false },
        { used: true },
      );

      // Debe guardar nuevo token seguro
      expect(mockPasswordResetTokenRepository.save).toHaveBeenCalled();

      // Debe despachar correo de invitación
      expect(mockMailService.sendUserInvitationEmail).toHaveBeenCalledWith(
        'collaborator@company.com',
        expect.any(String),
        'Carlos Ruiz',
        expect.any(String),
      );
    });

    it('DoD Criterio de Aceptación: Reenviar invitación NO cambia los permisos ni desbloquea cuentas por sí mismo', async () => {
      const lockDate = new Date(Date.now() + 30 * 60 * 1000);
      const mockBlockedUser = {
        id: 'blocked-user-id',
        email: 'blocked@company.com',
        firstName: 'Ana',
        lastName: 'Lopez',
        isBlocked: true,
        lockedUntil: lockDate,
        failedLoginAttempts: 3,
        roles: [{ id: 'role-2', name: 'EMPLEADO' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockBlockedUser);

      await service.resendInvitation('blocked-user-id');

      // Se preserva el bloqueo administrativo intacto
      expect(mockBlockedUser.isBlocked).toBe(true);
      expect(mockBlockedUser.lockedUntil).toEqual(lockDate);
      expect(mockBlockedUser.roles).toHaveLength(1);
      expect(mockBlockedUser.roles[0].name).toBe('EMPLEADO');
    });

    it('debe lanzar NotFoundException si el usuario a reenviar no existe', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);

      await expect(service.resendInvitation('non-existent-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('unlockAndResetPassword', () => {
    it('debe desbloquear administrativamente la cuenta y enviar enlace de restablecimiento seguro', async () => {
      const mockBlockedUser = {
        id: 'locked-id',
        email: 'locked@company.com',
        firstName: 'Roberto',
        lastName: 'Mendez',
        isBlocked: true,
        lockedUntil: new Date(),
        failedLoginAttempts: 5,
        isActive: true,
        roles: [{ id: 'role-admin', name: 'ADMIN' }],
      } as User;

      mockUserRepository.findOne.mockResolvedValue(mockBlockedUser);
      mockUserRepository.save.mockImplementation((u) => Promise.resolve(u));

      const result = await service.unlockAndResetPassword('locked-id');

      expect(result.user.isBlocked).toBe(false);
      expect(result.user.lockedUntil).toBeNull();
      expect(result.user.failedLoginAttempts).toBe(0);
      expect(result.user.mustChangePassword).toBe(true);
      expect(result.invitationSent).toBe(true);
      expect((result as any).temporaryPassword).toBeUndefined();

      // Debe enviar el correo de restablecimiento seguro
      expect(mockMailService.sendPasswordResetEmail).toHaveBeenCalledWith(
        'locked@company.com',
        expect.any(String),
        'Roberto Mendez',
        expect.any(String),
      );
    });

    it('debe lanzar NotFoundException si el usuario no existe', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);

      await expect(
        service.unlockAndResetPassword('invalid-id'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
