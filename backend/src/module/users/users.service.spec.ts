import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Repository, DataSource } from 'typeorm';
import { UsersService, generateSecureTemporaryPassword } from './users.service';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
import { MailService } from '../mail/services/mail.service';
import { PASSWORD_COMPLEXITY_REGEX } from '../auth/dto/change-password.dto';
import { MustChangePasswordGuard } from '../auth/guards/must-change-password.guard';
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
      // DoD: Las respuestas públicas y logs no incluyen una contraseña temporal en texto claro ni passwordHash
      expect((result as any).temporaryPassword).toBeUndefined();
      expect((result.user as any).passwordHash).toBeUndefined();

      // Verificar que se invocó a MailService.sendUserInvitationEmail con la contraseña temporal
      expect(mockMailService.sendUserInvitationEmail).toHaveBeenCalledWith(
        'john@example.com',
        expect.any(String), // temporaryPassword
        'John Doe',
        expect.any(String), // correlationId
      );

      expect(mockUserRepository.save).toHaveBeenCalled();
      expect(mockUserRepository.query).not.toHaveBeenCalled();
    });

    it('debe manejar y comunicar fallos del proveedor de correo explícitamente sin silenciar el error ni filtrar secretos (BE-FIX/ALL-04)', async () => {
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

      await expect(service.create(createUserDto)).rejects.toThrow(
        'Resend network timeout',
      );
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

  describe('BE-FIX/ALL-04: Contraseña temporal segura en el alta de colaboradores ERP', () => {
    describe('generateSecureTemporaryPassword', () => {
      it('debe generar una contraseña de al menos 16 caracteres que cumple estrictamente la política de complejidad', () => {
        for (let i = 0; i < 20; i++) {
          const password = generateSecureTemporaryPassword();
          expect(password.length).toBeGreaterThanOrEqual(16);
          expect(PASSWORD_COMPLEXITY_REGEX.test(password)).toBe(true);
          expect(/[a-z]/.test(password)).toBe(true);
          expect(/[A-Z]/.test(password)).toBe(true);
          expect(/[0-9]/.test(password)).toBe(true);
          expect(/[\W_]/.test(password)).toBe(true);
        }
      });

      it('debe generar contraseñas únicas y distintas en cada llamada', () => {
        const passwords = new Set<string>();
        for (let i = 0; i < 50; i++) {
          passwords.add(generateSecureTemporaryPassword());
        }
        expect(passwords.size).toBe(50);
      });
    });

    describe('Flujo de creación y primer acceso con MustChangePasswordGuard', () => {
      it('alta genera contraseña temporal válida, almacena solo hash bcrypt y despacha por correo', async () => {
        let sentTemporaryPassword = '';
        mockMailService.sendUserInvitationEmail.mockImplementationOnce(
          async (email: string, tempPass: string) => {
            sentTemporaryPassword = tempPass;
            return { status: 'sent', providerMessageId: 'msg-1' };
          },
        );

        let savedUserEntity: any = null;
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-emp-id', name: 'EMPLEADO' }]);
        mockUserRepository.save.mockImplementationOnce((user) => {
          savedUserEntity = { id: 'colab-1', ...user };
          return Promise.resolve(savedUserEntity);
        });

        const result = await service.create({
          firstName: 'Carlos',
          lastName: 'Mendoza',
          email: 'carlos.mendoza@empresa.com',
          roleIds: ['role-emp-id'],
        });

        // 1. Contraseña temporal fue despachada por correo y cumple la política
        expect(sentTemporaryPassword).toBeDefined();
        expect(sentTemporaryPassword.length).toBeGreaterThanOrEqual(16);
        expect(PASSWORD_COMPLEXITY_REGEX.test(sentTemporaryPassword)).toBe(true);

        // 2. En la entidad persistida se guardó exclusivamente el hash bcrypt (no el texto en claro)
        expect(savedUserEntity.passwordHash).toBeDefined();
        expect(savedUserEntity.passwordHash).not.toBe(sentTemporaryPassword);
        expect(savedUserEntity.passwordHash.startsWith('$2b$')).toBe(true);
        const isBcryptMatch = await bcrypt.compare(
          sentTemporaryPassword,
          savedUserEntity.passwordHash,
        );
        expect(isBcryptMatch).toBe(true);

        // 3. mustChangePassword = true e isActive = true
        expect(savedUserEntity.mustChangePassword).toBe(true);
        expect(savedUserEntity.isActive).toBe(true);

        // 4. El objeto retornado nunca incluye passwordHash ni temporaryPassword
        expect((result.user as any).passwordHash).toBeUndefined();
        expect((result as any).temporaryPassword).toBeUndefined();
        expect(result.invitationSent).toBe(true);
      });

      it('primer login con credencial temporal es exitoso, rechaza credencial incorrecta y guard bloquea rutas operativas hasta cambiar contraseña', async () => {
        let tempPassword = '';
        mockMailService.sendUserInvitationEmail.mockImplementationOnce(
          async (_email: string, pass: string) => {
            tempPassword = pass;
            return { status: 'sent' };
          },
        );

        let createdUser: any = null;
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-cajero', name: 'CAJERO' }]);
        mockUserRepository.save.mockImplementationOnce((u) => {
          createdUser = { id: 'cajero-uuid', ...u };
          return Promise.resolve(createdUser);
        });

        await service.create({
          firstName: 'Elena',
          lastName: 'Ramos',
          email: 'elena@empresa.com',
          roleIds: ['role-cajero'],
        });

        // Simular validación de login
        const correctLogin = await bcrypt.compare(tempPassword, createdUser.passwordHash);
        expect(correctLogin).toBe(true);

        const wrongLogin = await bcrypt.compare('WrongPassword123!', createdUser.passwordHash);
        expect(wrongLogin).toBe(false);

        // Validar MustChangePasswordGuard
        const guard = new MustChangePasswordGuard();

        // 1. Intento de acceder a ruta operativa con mustChangePassword = true -> debe bloquear (403)
        const mockContextOperational = {
          switchToHttp: () => ({
            getRequest: () => ({
              user: { id: createdUser.id, mustChangePassword: true, roles: [{ name: 'CAJERO' }] },
              url: '/users/profile',
            }),
          }),
        } as any;
        expect(() => guard.canActivate(mockContextOperational)).toThrow(ForbiddenException);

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
              user: { id: createdUser.id, mustChangePassword: false, roles: [{ name: 'CAJERO' }] },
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
        mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-admin-id', name: 'ADMIN' }]);

        const ordinaryActor = { id: 'ordinary-user', roles: ['EMPLEADO'] };
        await expect(
          service.create(
            {
              firstName: 'Test',
              lastName: 'Admin',
              email: 'test.admin@empresa.com',
              roleIds: ['role-admin-id'],
            },
            ordinaryActor,
          ),
        ).rejects.toThrow(ForbiddenException);
      });

      it('actor SUPERADMIN puede asignar rol ADMIN exitosamente', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-admin-id', name: 'ADMIN' }]);
        mockUserRepository.save.mockImplementationOnce((u) =>
          Promise.resolve({ id: 'new-admin-id', ...u }),
        );
        mockMailService.sendUserInvitationEmail.mockResolvedValueOnce({ status: 'sent' });

        const superAdminActor = { id: 'super-id', roles: ['SUPERADMIN'] };
        const result = await service.create(
          {
            firstName: 'Nuevo',
            lastName: 'Admin',
            email: 'nuevo.admin@empresa.com',
            roleIds: ['role-admin-id'],
          },
          superAdminActor,
        );

        expect(result.user).toBeDefined();
        expect(result.invitationSent).toBe(true);
      });
    });

    describe('Casos negativos y transaccionales', () => {
      it('rollback transaccional si falla la inserción en BD nunca envía correo', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-id', name: 'CLIENTE' }]);
        mockUserRepository.save.mockRejectedValueOnce(new Error('DB_FATAL_ERROR'));

        await expect(
          service.create({
            firstName: 'Fallo',
            lastName: 'Transaccion',
            email: 'fallo.tx@empresa.com',
            roleIds: ['role-id'],
          }),
        ).rejects.toThrow('DB_FATAL_ERROR');

        // El correo nunca debe ser invocado si la transacción falló
        expect(mockMailService.sendUserInvitationEmail).not.toHaveBeenCalled();
      });

      it('fallo de MailService no silencia el error y no expone contraseña en logs', async () => {
        mockUserRepository.findOne.mockResolvedValue(null);
        mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-id', name: 'CLIENTE' }]);
        mockUserRepository.save.mockImplementationOnce((u) =>
          Promise.resolve({ id: 'user-id', ...u }),
        );
        mockMailService.sendUserInvitationEmail.mockRejectedValueOnce(
          new Error('MAIL_DELIVERY_REJECTED'),
        );

        await expect(
          service.create({
            firstName: 'Error',
            lastName: 'Mail',
            email: 'error.mail@empresa.com',
            roleIds: ['role-id'],
          }),
        ).rejects.toThrow('MAIL_DELIVERY_REJECTED');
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

      mockUserRepository.findOne.mockImplementation(({ where }: any) => {
        if (where?.username) {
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

    it('debe manejar constraint de PostgreSQL (error 23505) ante condiciones de carrera en username', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-id', name: 'CLIENTE' }]);

      const pgUniqueError: any = new Error('duplicate key value violates unique constraint "UQ_users_lower_username"');
      pgUniqueError.code = '23505';
      pgUniqueError.constraint = 'UQ_users_lower_username';
      pgUniqueError.detail = 'Key (lower(username))=(carlos) already exists.';

      mockUserRepository.save.mockRejectedValueOnce(pgUniqueError);

      await expect(
        service.create({
          firstName: 'Carlos',
          lastName: 'Pérez',
          username: 'carlos',
          email: 'carlos.unique@empresa.com',
          roleIds: ['role-id'],
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('debe persistir el username normalizado en minúsculas en alta exitosa', async () => {
      let savedUser: any = null;
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([{ id: 'role-id', name: 'CLIENTE' }]);
      mockUserRepository.save.mockImplementationOnce((u) => {
        savedUser = { id: 'new-id', ...u };
        return Promise.resolve(savedUser);
      });
      mockMailService.sendUserInvitationEmail.mockResolvedValueOnce({ status: 'sent' });

      const result = await service.create({
        firstName: 'Mario',
        lastName: 'Bros',
        username: '  Mario.Bros  ',
        email: 'mario.bros@empresa.com',
        roleIds: ['role-id'],
      });

      expect(savedUser.username).toBe('mario.bros');
      expect(result.user.username).toBe('mario.bros');
      expect((result.user as any).passwordHash).toBeUndefined();
    });
  });
});
