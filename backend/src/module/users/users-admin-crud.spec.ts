import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  ConflictException,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { Repository, DataSource } from 'typeorm';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UserResponseDto } from './dto/user-response.dto';

describe('Alta y Edición Administrativa de Integrantes (BE-EQP02-04)', () => {
  let service: UsersService;
  let mockUserRepository: any;
  let mockRoleRepository: any;
  let mockPasswordResetTokenRepository: any;
  let mockUserModulePermissionRepository: any;
  let mockDataSource: any;
  let mockQueryBuilder: any;

  beforeEach(async () => {
    mockQueryBuilder = {
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getCount: jest.fn().mockResolvedValue(1),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };

    mockUserRepository = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => mockQueryBuilder),
      save: jest.fn((u) => Promise.resolve({ id: 'user-uuid-1', ...u })),
      create: jest.fn((u) => ({ ...u })),
      softRemove: jest.fn((u) => Promise.resolve(u)),
    };

    mockRoleRepository = {
      findBy: jest.fn(),
    };

    mockPasswordResetTokenRepository = {
      create: jest.fn((d) => ({ id: 'token-uuid', ...d })),
      save: jest.fn((d) => Promise.resolve(d)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    mockUserModulePermissionRepository = {
      create: jest.fn((d) => ({ id: 'ump-uuid', ...d })),
      save: jest.fn((d) => Promise.resolve({ id: 'ump-uuid', ...d })),
      find: jest.fn().mockResolvedValue([]),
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

    mockDataSource = {
      transaction: jest.fn((cb) => cb(mockEntityManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: mockUserRepository },
        { provide: getRepositoryToken(Role), useValue: mockRoleRepository },
        {
          provide: getRepositoryToken(PasswordResetToken),
          useValue: mockPasswordResetTokenRepository,
        },
        {
          provide: getRepositoryToken(UserModulePermission),
          useValue: mockUserModulePermissionRepository,
        },
        { provide: DataSource, useValue: mockDataSource },
        {
          provide: RefreshTokenService,
          useValue: {
            revokeAllUserTokens: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('1. Validaciones y Sanitización de DTOs', () => {
    it('normaliza email con trim y lowercase, y valida phone compatible con formato E.164', async () => {
      const dto = plainToInstance(CreateUserDto, {
        firstName: '  Carlos  ',
        lastName: '  López  ',
        username: '  Carlos.Lopez  ',
        email: '  Carlos.Lopez@EMPRESA.LOCAL  ',
        phone: '  +503 7123-4567  ',
        roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
        modulePermissions: ['dashboard', 'suppliers'],
      });

      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.username).toBe('carlos.lopez');
      expect(dto.email).toBe('carlos.lopez@empresa.local');
      expect(dto.firstName).toBe('Carlos');
      expect(dto.lastName).toBe('López');
      expect(dto.phone).toBe('+503 7123-4567');
    });

    it('rechaza username inválido con caracteres especiales no permitidos o longitud menor a 3', async () => {
      const dtoShort = plainToInstance(CreateUserDto, {
        firstName: 'Carlos',
        lastName: 'López',
        username: 'ab',
        email: 'carlos@empresa.local',
        roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
      });
      const errorsShort = await validate(dtoShort);
      expect(errorsShort.some((e) => e.property === 'username')).toBe(true);

      const dtoSpecial = plainToInstance(CreateUserDto, {
        firstName: 'Carlos',
        lastName: 'López',
        username: 'carlos@invalid!',
        email: 'carlos@empresa.local',
        roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
      });
      const errorsSpecial = await validate(dtoSpecial);
      expect(errorsSpecial.some((e) => e.property === 'username')).toBe(true);
    });

    it('rechaza module_code inválido fuera del catálogo canónico de 11 módulos', async () => {
      const dto = plainToInstance(CreateUserDto, {
        firstName: 'Carlos',
        lastName: 'López',
        email: 'carlos@empresa.local',
        roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
        modulePermissions: ['dashboard', 'modulo_inexistente'],
      });

      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      const permError = errors.find((e) => e.property === 'modulePermissions');
      expect(permError).toBeDefined();
    });

    it('rechaza teléfono malformado con caracteres no permitidos', async () => {
      const dto = plainToInstance(CreateUserDto, {
        firstName: 'Carlos',
        lastName: 'López',
        email: 'carlos@empresa.local',
        phone: 'numero-invalido-letras',
        roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
      });

      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      const phoneError = errors.find((e) => e.property === 'phone');
      expect(phoneError).toBeDefined();
    });
  });

  describe('2. Alta Transaccional (create) y Prevención de Escalamiento', () => {
    it('crea usuario con teléfono, rol visual y módulos deduplicados cuando el actor es ADMIN', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-emp-uuid', name: 'EMPLEADO' },
      ]);

      const adminActor = { id: 'admin-id', roles: ['ADMIN'] };
      const result = await service.create(
        {
          firstName: 'Laura',
          lastName: 'Méndez',
          username: 'laura.mendez',
          email: 'laura@tienda.local',
          phone: '+503 2222-3333',
          roleIds: ['role-emp-uuid'],
          modulePermissions: ['dashboard', 'suppliers', 'dashboard'],
        },
        adminActor,
      );

      expect(mockUserRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'laura@tienda.local',
          phone: '+503 2222-3333',
          isActive: true,
          mustChangePassword: true,
        }),
      );
      expect(mockUserModulePermissionRepository.save).toHaveBeenCalledTimes(2);
      expect(result.user).toBeDefined();
      expect((result.user as any).modulePermissions).toEqual([
        'dashboard',
        'suppliers',
      ]);
    });

    it('ejecuta rollback integral de la transacción si falla la inserción de permisos de módulo', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-emp-uuid', name: 'EMPLEADO' },
      ]);
      mockUserModulePermissionRepository.save.mockRejectedValueOnce(
        new Error('Fallo crítico en base de datos'),
      );

      const adminActor = { id: 'admin-id', roles: ['ADMIN'] };
      await expect(
        service.create(
          {
            firstName: 'Laura',
            lastName: 'Méndez',
            username: 'laura.fail',
            email: 'laura.fail@tienda.local',
            roleIds: ['role-emp-uuid'],
            modulePermissions: ['dashboard'],
          },
          adminActor,
        ),
      ).rejects.toThrow('Fallo crítico en base de datos');
    });

    it('lanza 403 Forbidden si un operador no administrativo intenta asignar rol ADMIN o SUPERADMIN', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-admin-uuid', name: 'ADMIN' },
      ]);

      const commonUserActor = { id: 'user-id', roles: ['EMPLEADO'] };
      await expect(
        service.create(
          {
            firstName: 'Escalador',
            lastName: 'Hacker',
            username: 'escalador.hacker',
            email: 'escalador@tienda.local',
            roleIds: ['role-admin-uuid'],
          },
          commonUserActor,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lanza 409 Conflict si el email ya existe tras normalización', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'existing-user-uuid',
        email: 'repetido@tienda.local',
      });

      await expect(
        service.create(
          {
            firstName: 'Duplicado',
            lastName: 'User',
            username: 'duplicado.user',
            email: '  REPETIDO@tienda.local  ',
            roleIds: ['role-uuid'],
          },
          { roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('lanza 409 Conflict USERNAME_ALREADY_EXISTS si el username ya existe tras normalización', async () => {
      mockUserRepository.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: 'existing-username-uuid',
          username: 'duplicado.user',
        });

      await expect(
        service.create(
          {
            firstName: 'Otro',
            lastName: 'User',
            username: '  Duplicado.User  ',
            email: 'nuevo.unico@tienda.local',
            roleIds: ['role-uuid'],
          },
          { roles: ['ADMIN'] },
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'USERNAME_ALREADY_EXISTS' }),
      });
    });

    it('rechaza 400 BadRequestException si roleIds llega vacío en alta directa', async () => {
      await expect(
        service.create(
          {
            firstName: 'Sin',
            lastName: 'Rol',
            username: 'sin.rol',
            email: 'sin.rol@tienda.local',
            roleIds: [],
          },
          { roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('3. Semántica PATCH (update) y Aislamiento de Permisos', () => {
    it('conserva permisos existentes cuando modulePermissions es undefined en el payload', async () => {
      // Semántica PATCH: undefined no muta los permisos actuales
      const existingUser = {
        id: 'user-uuid-1',
        email: 'carlos@tienda.local',
        firstName: 'Carlos',
        lastName: 'López',
        isActive: true,
        roles: [{ id: 'role-emp-uuid', name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: 'dashboard' },
          { moduleCode: 'suppliers' },
        ],
      };

      mockUserRepository.findOne.mockResolvedValue(existingUser);

      await service.update(
        'user-uuid-1',
        { firstName: 'Carlos Modificado' },
        { roles: ['ADMIN'] },
      );

      expect(mockUserModulePermissionRepository.delete).not.toHaveBeenCalled();
      expect(mockUserModulePermissionRepository.save).not.toHaveBeenCalled();
    });

    it('revoca todos los permisos asignados cuando modulePermissions es un arreglo vacío []', async () => {
      // Semántica PATCH: [] revoca explícitamente todos los permisos de módulo
      const existingUser = {
        id: 'user-uuid-1',
        email: 'carlos@tienda.local',
        isActive: true,
        roles: [{ id: 'role-emp-uuid', name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: 'dashboard' },
          { moduleCode: 'suppliers' },
        ],
      };

      mockUserRepository.findOne.mockResolvedValue(existingUser);

      await service.update(
        'user-uuid-1',
        { modulePermissions: [] },
        { roles: ['ADMIN'] },
      );

      expect(mockUserModulePermissionRepository.delete).toHaveBeenCalled();
    });

    it('cambiar el rol visual (EMPLEADO <-> VENDEDOR) no altera los modulePermissions existentes', async () => {
      const existingUser = {
        id: 'user-uuid-1',
        email: 'carlos@tienda.local',
        isActive: true,
        roles: [{ id: 'role-emp-uuid', name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: 'dashboard' },
          { moduleCode: 'suppliers' },
        ],
      };

      mockUserRepository.findOne.mockResolvedValue(existingUser);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-vend-uuid', name: 'VENDEDOR' },
      ]);

      await service.update(
        'user-uuid-1',
        { roleIds: ['role-vend-uuid'] },
        { roles: ['ADMIN'] },
      );

      expect(mockUserModulePermissionRepository.delete).not.toHaveBeenCalled();
      expect(mockUserModulePermissionRepository.save).not.toHaveBeenCalled();
    });

    it('protege al último SUPERADMIN activo contra degradación de rol o desactivación y bloquea ADMIN sobre SUPERADMIN con 403', async () => {
      const superUser = {
        id: 'super-uuid-1',
        isActive: true,
        roles: [{ id: 'super-role-id', name: 'SUPERADMIN' }],
      };

      mockUserRepository.findOne.mockResolvedValue(superUser);
      mockQueryBuilder.getCount.mockResolvedValue(1);
      mockRoleRepository.findBy.mockResolvedValue([
        { id: 'role-emp-uuid', name: 'EMPLEADO' },
      ]);

      await expect(
        service.update(
          'super-uuid-1',
          { roleIds: ['role-emp-uuid'] },
          { roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(
          'super-uuid-1',
          { isActive: false },
          { roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(
          'super-uuid-1',
          { roleIds: ['role-emp-uuid'] },
          { roles: ['SUPERADMIN'] },
        ),
      ).rejects.toThrow(ConflictException);

      await expect(
        service.update(
          'super-uuid-1',
          { isActive: false },
          { roles: ['SUPERADMIN'] },
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('4. Seguridad y Filtrado de Respuesta (DTO)', () => {
    it('UserResponseDto excluye estrictamente passwordHash, tokenVersion y campos sensibles', () => {
      const internalUser = {
        id: 'uuid-safe',
        username: 'ana.rivas',
        firstName: 'Ana',
        lastName: 'Rivas',
        email: 'ana@tienda.local',
        phone: '+503 7000-8888',
        passwordHash: '$2b$10$supersecretcryptohashneverexposed',
        tokenVersion: 7,
        failedLoginAttempts: 1,
        lockedUntil: null,
        isActive: true,
        isBlocked: false,
        mustChangePassword: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        roles: [{ id: 'role-1', name: 'EMPLEADO', description: null }],
        modulePermissions: ['dashboard', 'orders'],
      };

      const serialized = plainToInstance(UserResponseDto, internalUser, {
        excludeExtraneousValues: true,
      });

      expect(serialized.id).toBe('uuid-safe');
      expect(serialized.username).toBe('ana.rivas');
      expect(serialized.phone).toBe('+503 7000-8888');
      expect(serialized.modulePermissions).toEqual(['dashboard', 'orders']);
      expect((serialized as any).passwordHash).toBeUndefined();
      expect((serialized as any).password).toBeUndefined();
      expect((serialized as any).tokenVersion).toBeUndefined();

      const jsonStr = JSON.stringify(serialized);
      expect(jsonStr).not.toContain('supersecretcryptohashneverexposed');
      expect(jsonStr).not.toContain('tokenVersion');
    });
  });
});
