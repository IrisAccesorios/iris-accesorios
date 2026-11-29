import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Reflector } from '@nestjs/core';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { User } from './entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { UserModulePermission } from './entities/user-module-permission.entity';
import { RefreshTokenService } from '../auth/services/refresh-token.service';
import { MailService } from '../mail/services/mail.service';
import { ReplaceUserModulePermissionsDto } from './dto/replace-user-module-permissions.dto';
import { ModuleCode, VALID_MODULE_CODES } from './enums/module-code.enum';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../auth/decorators/permissions.decorator';

describe('Gestión de Permisos de Módulo de Equipo (BE-EQP02-05)', () => {
  let service: UsersService;
  let controller: UsersController;
  let mockUserRepository: any;
  let mockRoleRepository: any;
  let mockPasswordResetTokenRepository: any;
  let mockUserModulePermissionRepository: any;
  let mockEntityManager: any;
  let mockInsertQueryBuilder: any;
  let mockDataSource: any;
  let mockRefreshTokenService: any;

  beforeEach(async () => {
    mockUserRepository = {
      findOne: jest.fn(),
      save: jest.fn((u) => Promise.resolve(u)),
    };

    mockRoleRepository = {
      findBy: jest.fn(),
    };

    mockPasswordResetTokenRepository = {
      create: jest.fn((d) => d),
      save: jest.fn((d) => Promise.resolve(d)),
    };

    mockUserModulePermissionRepository = {
      create: jest.fn((d) => d),
      save: jest.fn((d) => Promise.resolve(d)),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    mockInsertQueryBuilder = {
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      orIgnore: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ identifiers: [] }),
    };

    mockEntityManager = {
      findOne: jest.fn(),
      save: jest.fn((entity, data) => Promise.resolve(data || entity)),
      create: jest.fn((entity, data) => data),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(() => ({
        insert: jest.fn(() => mockInsertQueryBuilder),
      })),
    };

    mockDataSource = {
      transaction: jest.fn((cb) => cb(mockEntityManager)),
    };

    mockRefreshTokenService = {
      revokeAllUserTokens: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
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
          useValue: mockRefreshTokenService,
        },
        {
          provide: MailService,
          useValue: {
            sendUserInvitationEmail: jest.fn().mockResolvedValue({ status: 'sent' }),
            sendPasswordResetEmail: jest.fn().mockResolvedValue({ status: 'sent' }),
          },
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    controller = module.get<UsersController>(UsersController);
  });

  describe('1. Validación de DTO (ReplaceUserModulePermissionsDto)', () => {
    it('acepta lista de módulos canónicos válida', async () => {
      const dto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: ['dashboard', 'suppliers', 'orders'],
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('acepta arreglo vacío para revocación total', async () => {
      const dto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: [],
      });
      const errors = await validate(dto);
      expect(errors.length).toBe(0);
    });

    it('rechaza código de módulo inválido no perteneciente al catálogo', async () => {
      const dto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: ['dashboard', 'modulo_inexistente'],
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].constraints?.isIn).toBeDefined();
    });

    it('rechaza permisos atómicos sueltos como users:create', async () => {
      const dto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: ['users:create', 'providers:delete'],
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('rechaza valores no arreglos', async () => {
      const dto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: 'dashboard',
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    });
  });

  describe('2. Consulta de Catálogo y Permisos de Módulo', () => {
    it('retorna los 11 módulos canónicos con código, etiqueta y descripción', () => {
      const catalog = service.getModulePermissionsCatalog();
      expect(catalog).toHaveLength(11);
      const codes = catalog.map((c) => c.code);
      VALID_MODULE_CODES.forEach((canonicalCode) => {
        expect(codes).toContain(canonicalCode);
      });
    });

    it('retorna 404 NotFoundException si el usuario consultado no existe', async () => {
      mockUserRepository.findOne.mockResolvedValue(null);
      await expect(
        service.getUserModulePermissions('uuid-inexistente'),
      ).rejects.toThrow(NotFoundException);
    });

    it('para usuario común sin módulos asignados, retorna enabled: false en los 11 módulos', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-uuid-1',
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [],
      });

      const result = await service.getUserModulePermissions('user-uuid-1');
      expect(result.userId).toBe('user-uuid-1');
      expect(result.isPrivileged).toBe(false);
      expect(result.assignedModules).toEqual([]);
      expect(result.modules).toHaveLength(11);
      result.modules.forEach((mod) => {
        expect(mod.enabled).toBe(false);
      });
    });

    it('para usuario común con permisos asignados, marca enabled: true únicamente en los seleccionados', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'user-uuid-2',
        roles: [{ name: 'VENDEDOR' }],
        modulePermissions: [
          { moduleCode: ModuleCode.POS },
          { moduleCode: ModuleCode.ORDERS },
        ],
      });

      const result = await service.getUserModulePermissions('user-uuid-2');
      expect(result.assignedModules).toEqual(['orders', 'pos']);
      const posMod = result.modules.find((m) => m.moduleCode === 'pos');
      const ordersMod = result.modules.find((m) => m.moduleCode === 'orders');
      const dashMod = result.modules.find((m) => m.moduleCode === 'dashboard');

      expect(posMod?.enabled).toBe(true);
      expect(ordersMod?.enabled).toBe(true);
      expect(dashMod?.enabled).toBe(false);
    });

    it('para cuenta privilegiada (ADMIN/SUPERADMIN), retorna enabled: true en todos los módulos y flag isPrivileged', async () => {
      mockUserRepository.findOne.mockResolvedValue({
        id: 'admin-uuid',
        roles: [{ name: 'ADMIN' }],
        modulePermissions: [],
      });

      const result = await service.getUserModulePermissions('admin-uuid');
      expect(result.isPrivileged).toBe(true);
      expect(result.modules.every((m) => m.enabled)).toBe(true);
    });
  });

  describe('3. Reemplazo Atómico e Idempotente (replaceUserModulePermissions)', () => {
    it('utiliza bloqueo pesimista FOR UPDATE en la transacción', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 1,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['dashboard'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      // FOR UPDATE lock
      expect(mockEntityManager.findOne).toHaveBeenCalledWith(
        User,
        expect.objectContaining({
          lock: { mode: 'pessimistic_write' },
        }),
      );
    });

    it('rechaza con 403 ForbiddenException cualquier intento de modificar permisos de un ADMIN o SUPERADMIN', async () => {
      const privilegedUser = {
        id: 'admin-target-uuid',
        roles: [{ name: 'ADMIN' }],
        modulePermissions: [],
      };
      mockEntityManager.findOne.mockResolvedValue(privilegedUser);

      await expect(
        service.replaceUserModulePermissions(
          'admin-target-uuid',
          { modulePermissions: ['dashboard'] },
          { id: 'actor-superadmin', roles: ['SUPERADMIN'] },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rechaza con 404 NotFoundException si el usuario destino no existe', async () => {
      mockEntityManager.findOne.mockResolvedValue(null);

      await expect(
        service.replaceUserModulePermissions(
          'user-uuid-missing',
          { modulePermissions: ['dashboard'] },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(NotFoundException);
    });

    it('deduplica módulos y garantiza idempotencia en ejecuciones repetidas sin mutaciones innecesarias', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 1,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [{ moduleCode: ModuleCode.DASHBOARD }],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      const res1 = await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['dashboard', 'dashboard', 'orders'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(res1.assignedModules).toEqual(['dashboard', 'orders']);
      expect(res1.diff.added).toEqual(['orders']);
      expect(res1.diff.removed).toEqual([]);
      expect(res1.diff.unchanged).toBe(false);

      targetUser.modulePermissions = [
        { moduleCode: ModuleCode.DASHBOARD } as any,
        { moduleCode: ModuleCode.ORDERS } as any,
      ];
      targetUser.tokenVersion = 2;
      jest.clearAllMocks();

      const res2 = await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['orders', 'dashboard'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(res2.assignedModules).toEqual(['dashboard', 'orders']);
      expect(res2.diff.added).toEqual([]);
      expect(res2.diff.removed).toEqual([]);
      expect(res2.diff.unchanged).toBe(true);
      expect(mockEntityManager.delete).not.toHaveBeenCalled();
      expect(mockEntityManager.update).not.toHaveBeenCalled();
      expect(mockEntityManager.save).not.toHaveBeenCalledWith(User, expect.anything());
    });

    it('realiza reemplazo parcial agregando y retirando módulos sin invocar save(User) ni desvincular con user_id null', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 1,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: ModuleCode.CMS },
          { moduleCode: ModuleCode.DASHBOARD },
          { moduleCode: ModuleCode.PRODUCTS },
        ],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      const result = await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['dashboard', 'orders', 'sales'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(result.assignedModules).toEqual(['dashboard', 'orders', 'sales']);
      expect(result.diff.added).toEqual(['orders', 'sales']);
      expect(result.diff.removed).toEqual(['cms', 'products']);

      expect(mockEntityManager.delete).toHaveBeenCalledWith(
        UserModulePermission,
        expect.objectContaining({
          userId: 'user-uuid-1',
          moduleCode: expect.anything(),
        }),
      );

      expect(mockInsertQueryBuilder.into).toHaveBeenCalledWith(UserModulePermission);
      expect(mockInsertQueryBuilder.values).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ userId: 'user-uuid-1', moduleCode: 'orders' }),
          expect.objectContaining({ userId: 'user-uuid-1', moduleCode: 'sales' }),
        ]),
      );
      const insertedRows = mockInsertQueryBuilder.values.mock.calls[0][0];
      insertedRows.forEach((row: any) => {
        expect(row.userId).toBe('user-uuid-1');
        expect(row.userId).toBeDefined();
        expect(row.userId).not.toBeNull();
      });

      expect(mockEntityManager.update).toHaveBeenCalledWith(
        User,
        { id: 'user-uuid-1' },
        { tokenVersion: 2 },
      );
      expect(mockEntityManager.save).not.toHaveBeenCalledWith(User, expect.anything());
    });

    it('incrementa tokenVersion cuando hay cambios efectivos e invalida sesiones activas', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 3,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [{ moduleCode: ModuleCode.DASHBOARD }],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      const result = await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['orders'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(targetUser.tokenVersion).toBe(4);
      expect(result.diff.added).toEqual(['orders']);
      expect(result.diff.removed).toEqual(['dashboard']);
      expect(mockEntityManager.delete).toHaveBeenCalled();
      expect(mockEntityManager.update).toHaveBeenCalledWith(
        User,
        { id: 'user-uuid-1' },
        { tokenVersion: 4 },
      );
      expect(mockEntityManager.save).not.toHaveBeenCalledWith(
        User,
        expect.anything(),
      );
    });

    it('NO incrementa tokenVersion si el payload coincide exactamente con los permisos vigentes', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 5,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [{ moduleCode: ModuleCode.DASHBOARD }],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['dashboard'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(targetUser.tokenVersion).toBe(5);
    });

    it('revoca completamente los permisos cuando el payload es [] e incrementa tokenVersion', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 2,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: ModuleCode.DASHBOARD },
          { moduleCode: ModuleCode.SALES },
        ],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      const result = await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: [] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );

      expect(result.assignedModules).toEqual([]);
      expect(result.diff.removed).toEqual(['dashboard', 'sales']);
      expect(targetUser.tokenVersion).toBe(3);
      expect(mockEntityManager.delete).toHaveBeenCalledWith(
        UserModulePermission,
        expect.objectContaining({
          userId: 'user-uuid-1',
          moduleCode: expect.anything(),
        }),
      );
      expect(mockInsertQueryBuilder.execute).not.toHaveBeenCalled();
      expect(mockEntityManager.update).toHaveBeenCalledWith(
        User,
        { id: 'user-uuid-1' },
        { tokenVersion: 3 },
      );
      expect(mockEntityManager.save).not.toHaveBeenCalledWith(User, expect.anything());
    });
  });

  describe('4. Seguridad y Metadatos de Endpoints (UsersController)', () => {
    const reflector = new Reflector();

    it('PUT /users/:id/module-permissions exige estrictamente roles ADMIN y SUPERADMIN', () => {
      const roles = reflector.get<string[]>(
        ROLES_KEY,
        UsersController.prototype.replaceUserModulePermissions,
      );
      expect(roles).toBeDefined();
      expect(roles).toEqual(['ADMIN', 'SUPERADMIN']);
    });

    it('GET /users/module-permissions/catalog exige permiso users:read', () => {
      const permissions = reflector.get<string[]>(
        PERMISSIONS_KEY,
        UsersController.prototype.getModulePermissionsCatalog,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('users:read');
    });

    it('GET /users/:id/module-permissions exige permiso users:read', () => {
      const permissions = reflector.get<string[]>(
        PERMISSIONS_KEY,
        UsersController.prototype.getUserModulePermissions,
      );
      expect(permissions).toBeDefined();
      expect(permissions).toContain('users:read');
    });

    it('controlador delega correctamente la llamada a getModulePermissionsCatalog', () => {
      const res = controller.getModulePermissionsCatalog();
      expect(res.status).toBe('success');
      expect(res.data).toHaveLength(11);
    });
  });

  describe('BE-FIX/EQP01-06: Normalización, revocación condicional, concurrencia y propagación de errores FK', () => {
    it('rechaza null explícito en DTO y servicio y normaliza espacios antes de deduplicar', async () => {
      const nullDto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: null,
      });
      const nullErrors = await validate(nullDto);
      expect(nullErrors.length).toBeGreaterThan(0);

      const spaceDto = plainToInstance(ReplaceUserModulePermissionsDto, {
        modulePermissions: [' orders ', 'orders', ' pos '],
      });
      const spaceErrors = await validate(spaceDto);
      expect(spaceErrors).toHaveLength(0);
      expect(spaceDto.modulePermissions).toEqual(['orders', 'pos']);

      await expect(
        service.replaceUserModulePermissions(
          'user-uuid-1',
          { modulePermissions: null as any },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('invoca revokeAllUserTokens cuando hay cambios efectivos y lo omite cuando diff está vacío', async () => {
      const targetUser = {
        id: 'user-uuid-1',
        tokenVersion: 4,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [{ moduleCode: ModuleCode.DASHBOARD }],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['dashboard'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );
      expect(targetUser.tokenVersion).toBe(4);
      expect(mockRefreshTokenService.revokeAllUserTokens).not.toHaveBeenCalled();

      await service.replaceUserModulePermissions(
        'user-uuid-1',
        { modulePermissions: ['dashboard', 'pos'] },
        { id: 'admin-1', roles: ['ADMIN'] },
      );
      expect(targetUser.tokenVersion).toBe(5);
      expect(mockRefreshTokenService.revokeAllUserTokens).toHaveBeenCalledWith(
        'user-uuid-1',
        mockEntityManager,
      );
    });

    it('soporta inserciones concurrentes sin error de duplicado y propaga errores FK sin silenciarlos', async () => {
      const targetUser = {
        id: 'user-uuid-concurrent',
        tokenVersion: 1,
        roles: [{ name: 'EMPLEADO' }],
        modulePermissions: [],
      };
      mockEntityManager.findOne.mockResolvedValue(targetUser);

      const [resA, resB] = await Promise.all([
        service.replaceUserModulePermissions(
          'user-uuid-concurrent',
          { modulePermissions: ['pos', 'orders'] },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
        service.replaceUserModulePermissions(
          'user-uuid-concurrent',
          { modulePermissions: ['pos', 'orders'] },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ]);

      expect(resA.assignedModules).toEqual(['orders', 'pos']);
      expect(resB.assignedModules).toEqual(['orders', 'pos']);
      expect(mockInsertQueryBuilder.orIgnore).toHaveBeenCalled();

      mockInsertQueryBuilder.execute.mockRejectedValueOnce({
        code: '23503',
        message: 'insert or update on table "user_module_permissions" violates foreign key constraint',
      });

      await expect(
        service.replaceUserModulePermissions(
          'user-uuid-concurrent',
          { modulePermissions: ['sales'] },
          { id: 'admin-1', roles: ['ADMIN'] },
        ),
      ).rejects.toMatchObject({ code: '23503' });
    });

    it('getUserModulePermissions diferencia permisos asignados de efectivos y respeta visualRoles e isPrivileged', async () => {
      mockUserRepository.findOne.mockResolvedValueOnce({
        id: 'super-view-id',
        deletedAt: null,
        roles: [{ name: 'SUPERADMIN' }],
        modulePermissions: [],
      });

      const superView = await service.getUserModulePermissions('super-view-id');
      expect(superView.visualRoles).toEqual(['SUPERADMIN']);
      expect(superView.isPrivileged).toBe(true);
      expect(superView.assignedModules).toEqual([]);
      expect(superView.modules.every((m) => m.enabled)).toBe(true);

      mockUserRepository.findOne.mockResolvedValueOnce({
        id: 'emp-view-id',
        deletedAt: null,
        roles: [{ name: 'VENDEDOR' }, { name: 'EMPLEADO' }],
        modulePermissions: [
          { moduleCode: ModuleCode.SALES },
          { moduleCode: ModuleCode.DASHBOARD },
        ],
      });

      const empView = await service.getUserModulePermissions('emp-view-id');
      expect(empView.visualRoles).toEqual(['VENDEDOR', 'EMPLEADO']);
      expect(empView.isPrivileged).toBe(false);
      expect(empView.assignedModules).toEqual(['dashboard', 'sales']);
      expect(
        empView.modules.filter((m) => m.enabled).map((m) => m.moduleCode),
      ).toEqual(['dashboard', 'sales']);
    });
  });
});
