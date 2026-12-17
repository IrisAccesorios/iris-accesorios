import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { CreateUserDto } from './dto/create-user.dto';
import { ResponseInterceptor } from '../../common/interceptors/response.interceptor';
import {
  AllExceptionsFilter,
  formatValidationErrors,
} from '../../common/filters/all-exceptions.filter';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { RolesController } from '../roles/roles.controller';
import { RolesService } from '../roles/roles.service';

describe('UsersController', () => {
  let controller: UsersController;
  let service: any;

  beforeEach(async () => {
    service = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      assignRoles: jest.fn(),
      replaceModulePermissions: jest.fn(),
      replaceUserModulePermissions: jest.fn(),
      getModulePermissionsCatalog: jest.fn(),
      generateTemporaryPassword: jest.fn(),
      unlockUser: jest.fn(),
      unlockAndResetPassword: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: service,
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
  });

  describe('POST /users (create)', () => {
    const mockCreateDto: CreateUserDto = {
      firstName: 'Ana',
      lastName: 'Gutiérrez',
      username: 'ana.gutierrez',
      email: 'ana.gutierrez@empresa.com',
      roleIds: ['a2b16384-c113-49cd-b5d6-8c4d5865dec1'],
      modulePermissions: ['dashboard', 'orders'],
    };

    const mockSavedUser = {
      id: 'user-uuid-1',
      username: 'ana.gutierrez',
      firstName: 'Ana',
      lastName: 'Gutiérrez',
      email: 'ana.gutierrez@empresa.com',
      phone: null,
      isActive: true,
      isBlocked: false,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordHash: '$2b$10$never-exposed-hash',
      createdAt: new Date('2026-08-26T12:00:00.000Z'),
      updatedAt: new Date('2026-08-26T12:00:00.000Z'),
      roles: [{ id: 'role-1', name: 'EMPLEADO', description: 'Empleado ERP' }],
      modulePermissions: ['dashboard', 'orders'],
    };

    it('debe crear un usuario exitosamente y retornar temporaryPassword hermano de data sin invitationSent ni passwordHash', async () => {
      service.create.mockResolvedValue({
        user: mockSavedUser,
        temporaryPassword: 'Temp#Password1234',
      });

      const mockReq = {
        user: { id: 'admin-id', roles: ['ADMIN'] },
      };

      const result = await controller.create(mockReq, mockCreateDto);

      expect(service.create).toHaveBeenCalledWith(mockCreateDto, mockReq.user);
      expect(result.status).toBe('success');
      expect(result.message).toBe('Usuario creado exitosamente');
      expect(result.temporaryPassword).toBe('Temp#Password1234');
      expect((result as any).invitationSent).toBeUndefined();
      expect(result.data).toBeDefined();
      expect(result.data.id).toBe('user-uuid-1');
      expect(result.data.username).toBe('ana.gutierrez');
      expect(result.data.email).toBe('ana.gutierrez@empresa.com');
      expect(result.data.mustChangePassword).toBe(true);
      expect((result.data as any).passwordHash).toBeUndefined();
      expect((result.data as any).password).toBeUndefined();
      expect((result.data as any).temporaryPassword).toBeUndefined();
    });

    it('contrato HTTP 201 con ResponseInterceptor, Cache-Control: no-store y cero fugas en otros endpoints', async () => {
      const rolesMetadata = Reflect.getMetadata(
        ROLES_KEY,
        UsersController.prototype.create,
      );
      expect(rolesMetadata).toEqual(['ADMIN', 'SUPERADMIN']);

      const guardsMetadata = Reflect.getMetadata(
        '__guards__',
        UsersController.prototype.create,
      );
      expect(guardsMetadata).toEqual([JwtAuthGuard, RolesGuard]);

      const mockRolesService = {
        findAll: jest.fn().mockResolvedValue([
          {
            id: 'role-1',
            name: 'EMPLEADO',
            description: 'Empleado ERP',
            isSystem: false,
            createdAt: new Date('2026-08-26T12:00:00.000Z'),
            updatedAt: new Date('2026-08-26T12:00:00.000Z'),
            userCount: 1,
            permissionCount: 0,
            permissions: [],
            temporaryPassword: 'leak-attempt-password',
            passwordHash: '$2b$10$leak-attempt-hash',
          },
        ]),
      };

      service.create.mockResolvedValue({
        user: mockSavedUser,
        temporaryPassword: 'Temp#Password9876',
      });
      service.findAll.mockResolvedValue({
        users: [
          { ...mockSavedUser, temporaryPassword: 'leak-attempt-password' },
        ],
        meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
      });
      service.findOne.mockResolvedValue({
        ...mockSavedUser,
        temporaryPassword: 'leak-attempt-password',
      });
      service.update.mockResolvedValue({
        ...mockSavedUser,
        temporaryPassword: 'leak-attempt-password',
      });
      service.assignRoles.mockResolvedValue({
        ...mockSavedUser,
        temporaryPassword: 'leak-attempt-password',
      });

      const appModule: TestingModule = await Test.createTestingModule({
        controllers: [UsersController, RolesController],
        providers: [
          { provide: UsersService, useValue: service },
          { provide: RolesService, useValue: mockRolesService },
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: (ctx: any) => {
            const req = ctx.switchToHttp().getRequest();
            req.user = {
              id: 'admin-id',
              userId: 'admin-id',
              email: 'admin@empresa.com',
              roles: ['ADMIN'],
            };
            return true;
          },
        })
        .overrideGuard(RolesGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(PermissionsGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const app = appModule.createNestApplication();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          errorHttpStatusCode: HttpStatus.BAD_REQUEST,
          exceptionFactory: (errors) =>
            new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Los datos enviados no son válidos',
              details: formatValidationErrors(errors),
            }),
        }),
      );
      app.useGlobalInterceptors(new ResponseInterceptor());
      app.useGlobalFilters(new AllExceptionsFilter());
      await app.init();

      try {
        const createRes = await request(app.getHttpServer())
          .post('/api/v1/users')
          .send(mockCreateDto)
          .expect(201);

        expect(createRes.headers['cache-control']).toBe('no-store');
        expect(createRes.body.success).toBe(true);
        expect(createRes.body.data.status).toBe('success');
        expect(createRes.body.data.message).toBe('Usuario creado exitosamente');
        expect(createRes.body.data.temporaryPassword).toBe('Temp#Password9876');
        expect(createRes.body.data.invitationSent).toBeUndefined();
        expect(createRes.body.data.data.username).toBe('ana.gutierrez');
        expect(createRes.body.data.data.temporaryPassword).toBeUndefined();
        expect(createRes.body.data.data.passwordHash).toBeUndefined();

        const badReqRes = await request(app.getHttpServer())
          .post('/api/v1/users')
          .send({
            ...mockCreateDto,
            roleIds: [],
            modulePermissions: ['Dashboard'],
            unknownField: 'rejected',
          })
          .expect(400);
        expect(badReqRes.body.error.code).toBe('VALIDATION_ERROR');

        service.create.mockRejectedValueOnce(
          new ConflictException({
            code: 'USERNAME_ALREADY_EXISTS',
            message: 'El nombre de usuario ya está registrado',
          }),
        );
        const dupUserRes = await request(app.getHttpServer())
          .post('/api/v1/users')
          .send(mockCreateDto)
          .expect(409);
        expect(dupUserRes.body.error.code).toBe('USERNAME_ALREADY_EXISTS');

        service.create.mockRejectedValueOnce(
          new NotFoundException(
            'Uno o más roles especificados no fueron encontrados',
          ),
        );
        await request(app.getHttpServer())
          .post('/api/v1/users')
          .send(mockCreateDto)
          .expect(404);

        const userUuid = 'd3b07384-d113-49cd-a5d6-8c4d5865dec9';
        const getListRes = await request(app.getHttpServer())
          .get('/api/v1/users')
          .expect(200);
        const getOneRes = await request(app.getHttpServer())
          .get(`/api/v1/users/${userUuid}`)
          .expect(200);
        const profileRes = await request(app.getHttpServer())
          .get('/api/v1/users/profile')
          .expect(200);
        const patchRes = await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}`)
          .send({ firstName: 'Ana Maria' })
          .expect(200);
        const rolesRes = await request(app.getHttpServer())
          .get('/api/v1/roles')
          .expect(200);

        for (const res of [
          getListRes,
          getOneRes,
          profileRes,
          patchRes,
          rolesRes,
        ]) {
          const serialized = JSON.stringify(res.body);
          expect(serialized).not.toContain('temporaryPassword');
          expect(serialized).not.toContain('passwordHash');
          expect(serialized).not.toContain('leak-attempt-password');
          expect(serialized).not.toContain('never-exposed-hash');
        }

        // BE-FIX/EQP01-03: regeneración, desbloqueo y eliminación de resend-invitation
        service.generateTemporaryPassword.mockResolvedValueOnce({
          user: mockSavedUser,
          temporaryPassword: 'Rotated#Password11',
        });
        const regenRes = await request(app.getHttpServer())
          .post(`/api/v1/users/${userUuid}/generate-temporary-password`)
          .expect(200);
        expect(regenRes.headers['cache-control']).toBe('no-store');
        expect(regenRes.body.data.temporaryPassword).toBe('Rotated#Password11');
        expect(regenRes.body.data.data.passwordHash).toBeUndefined();
        expect(regenRes.body.data.data.temporaryPassword).toBeUndefined();

        service.unlockAndResetPassword.mockResolvedValueOnce({
          user: { ...mockSavedUser, isBlocked: false, failedLoginAttempts: 0 },
          temporaryPassword: 'UnlockReset#Pass22',
        });
        const unlockResetRes = await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}/unlock-and-reset-password`)
          .expect(200);
        expect(unlockResetRes.headers['cache-control']).toBe('no-store');
        expect(unlockResetRes.body.data.temporaryPassword).toBe(
          'UnlockReset#Pass22',
        );
        expect(unlockResetRes.body.data.data.passwordHash).toBeUndefined();

        service.unlockUser.mockResolvedValueOnce({
          ...mockSavedUser,
          isBlocked: false,
          failedLoginAttempts: 0,
        });
        const unlockRes = await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}/unlock`)
          .expect(200);
        expect(unlockRes.body.data.temporaryPassword).toBeUndefined();
        expect(JSON.stringify(unlockRes.body)).not.toContain('passwordHash');

        await request(app.getHttpServer())
          .post(`/api/v1/users/${userUuid}/resend-invitation`)
          .expect(404);

        await request(app.getHttpServer())
          .post('/api/v1/users/invalid-uuid/generate-temporary-password')
          .expect(400);

        service.unlockUser.mockRejectedValueOnce(
          new ConflictException({
            code: 'USER_INACTIVE',
            message: 'Cuenta inactiva',
          }),
        );
        const inactiveUnlockRes = await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}/unlock`)
          .expect(409);
        expect(inactiveUnlockRes.body.error.code).toBe('USER_INACTIVE');

        service.generateTemporaryPassword.mockRejectedValueOnce(
          new NotFoundException('Usuario no encontrado'),
        );
        await request(app.getHttpServer())
          .post(`/api/v1/users/${userUuid}/generate-temporary-password`)
          .expect(404);

        service.generateTemporaryPassword.mockRejectedValueOnce(
          new ForbiddenException('Sin permisos'),
        );
        await request(app.getHttpServer())
          .post(`/api/v1/users/${userUuid}/generate-temporary-password`)
          .expect(403);
      } finally {
        await app.close();
      }
    });

    it('debe propagar ConflictException si el correo ya existe', async () => {
      service.create.mockRejectedValue(
        new ConflictException('El correo electrónico ya está registrado'),
      );

      const mockReq = { user: { id: 'admin-id', roles: ['ADMIN'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('debe propagar ForbiddenException si el actor no tiene privilegios para asignar roles administrativos', async () => {
      service.create.mockRejectedValue(
        new ForbiddenException('Operación denegada'),
      );

      const mockReq = { user: { id: 'ordinary-id', roles: ['EMPLEADO'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('debe propagar NotFoundException si los roles especificados no existen', async () => {
      service.create.mockRejectedValue(
        new NotFoundException(
          'Uno o más roles especificados no fueron encontrados',
        ),
      );

      const mockReq = { user: { id: 'admin-id', roles: ['ADMIN'] } };

      await expect(controller.create(mockReq, mockCreateDto)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('BE-FIX/EQP01-05: Contrato HTTP PATCH, GET y DELETE /users', () => {
    const userUuid = 'd3b07384-d113-49cd-a5d6-8c4d5865dec9';
    const roleUuid = 'a2b16384-c113-49cd-b5d6-8c4d5865dec1';

    const buildApp = async () => {
      const appModule: TestingModule = await Test.createTestingModule({
        controllers: [UsersController],
        providers: [{ provide: UsersService, useValue: service }],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: (ctx: any) => {
            const req = ctx.switchToHttp().getRequest();
            req.user = {
              id: 'admin-id',
              userId: 'admin-id',
              email: 'admin@empresa.com',
              roles: ['ADMIN'],
            };
            return true;
          },
        })
        .overrideGuard(RolesGuard)
        .useValue({ canActivate: () => true })
        .overrideGuard(PermissionsGuard)
        .useValue({ canActivate: () => true })
        .compile();

      const app = appModule.createNestApplication();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          errorHttpStatusCode: HttpStatus.BAD_REQUEST,
          exceptionFactory: (errors) =>
            new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Error de validación en los datos enviados',
              details: formatValidationErrors(errors),
            }),
        }),
      );
      app.useGlobalInterceptors(new ResponseInterceptor());
      app.useGlobalFilters(new AllExceptionsFilter());
      await app.init();
      return app;
    };

    it('valida PATCH /users/:id (parcial, limpieza de phone, rechazo de null y campos sensibles, 409)', async () => {
      const app = await buildApp();
      try {
        service.update.mockResolvedValueOnce({
          id: userUuid,
          username: 'nuevo.alias',
          firstName: 'Ana',
          lastName: 'Gutiérrez',
          email: 'ana@empresa.com',
          phone: null,
          isActive: true,
          isBlocked: false,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
          passwordHash: '$2b$10$secret-hash',
          createdAt: new Date('2026-08-26T12:00:00.000Z'),
          updatedAt: new Date('2026-08-27T12:00:00.000Z'),
          roles: [{ id: roleUuid, name: 'EMPLEADO', description: 'Empleado' }],
          modulePermissions: ['orders'],
        });

        const patchOk = await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}`)
          .send({ username: '  Nuevo.Alias  ', phone: '   ' })
          .expect(200);
        expect(service.update).toHaveBeenCalledWith(
          userUuid,
          expect.objectContaining({ username: 'nuevo.alias', phone: null }),
          expect.objectContaining({ id: 'admin-id', roles: ['ADMIN'] }),
        );
        expect(patchOk.body.data.data.username).toBe('nuevo.alias');
        expect(patchOk.body.data.data.phone).toBeNull();
        expect(patchOk.body.data.data.passwordHash).toBeUndefined();

        await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}`)
          .send({ firstName: null })
          .expect(400);

        for (const sensitivePayload of [
          { passwordHash: 'x' },
          { mustChangePassword: false },
          { isBlocked: false },
          { failedLoginAttempts: 0 },
        ]) {
          await request(app.getHttpServer())
            .patch(`/api/v1/users/${userUuid}`)
            .send(sensitivePayload)
            .expect(400);
        }

        service.update.mockRejectedValueOnce(
          new ConflictException({
            code: 'USERNAME_ALREADY_EXISTS',
            message: 'El nombre de usuario ya está en uso',
          }),
        );
        const dupUsernameRes = await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}`)
          .send({ username: 'ocupado' })
          .expect(409);
        expect(dupUsernameRes.body.error.code).toBe('USERNAME_ALREADY_EXISTS');
      } finally {
        await app.close();
      }
    });

    it('valida GET /users, GET /users/:id y DELETE /users/:id (204 sin cuerpo, 404 y 409)', async () => {
      const app = await buildApp();
      try {
        service.findAll.mockResolvedValueOnce({
          users: [
            {
              id: userUuid,
              username: 'ana.gutierrez',
              firstName: 'Ana',
              lastName: 'Gutiérrez',
              email: 'ana@empresa.com',
              phone: '7777-8888',
              isActive: true,
              isBlocked: false,
              mustChangePassword: true,
              failedLoginAttempts: 0,
              lockedUntil: null,
              passwordHash: '$2b$10$hidden',
              roles: [
                { id: roleUuid, name: 'EMPLEADO', description: 'Empleado' },
              ],
              modulePermissions: ['pos', 'orders'],
            },
          ],
          meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
        });

        const listRes = await request(app.getHttpServer())
          .get(`/api/v1/users?search=ana&roleId=${roleUuid}&page=1&limit=10`)
          .expect(200);
        expect(Array.isArray(listRes.body.data.data)).toBe(true);
        expect(listRes.body.data.data[0].modulePermissions).toEqual([
          'pos',
          'orders',
        ]);
        expect(listRes.body.data.meta).toEqual({
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        });
        expect(JSON.stringify(listRes.body)).not.toContain('passwordHash');

        await request(app.getHttpServer())
          .get('/api/v1/users?limit=101')
          .expect(400);

        service.findOne.mockResolvedValueOnce({
          id: userUuid,
          username: 'ana.gutierrez',
          firstName: 'Ana',
          lastName: 'Gutiérrez',
          email: 'ana@empresa.com',
          isActive: true,
          isBlocked: false,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          passwordHash: '$2b$10$hidden',
          roles: [{ id: roleUuid, name: 'EMPLEADO', description: 'Empleado' }],
          modulePermissions: ['pos'],
          permissions: ['users.read'],
        });
        const detailRes = await request(app.getHttpServer())
          .get(`/api/v1/users/${userUuid}`)
          .expect(200);
        expect(detailRes.body.data.data.modulePermissions).toEqual(['pos']);
        expect(detailRes.body.data.data.permissions).toEqual(['users.read']);
        expect(JSON.stringify(detailRes.body)).not.toContain('passwordHash');

        service.findOne.mockRejectedValueOnce(
          new NotFoundException('Usuario no encontrado'),
        );
        await request(app.getHttpServer())
          .get(`/api/v1/users/${userUuid}`)
          .expect(404);

        service.remove.mockResolvedValueOnce({ id: userUuid, isActive: false });
        const delRes = await request(app.getHttpServer())
          .delete(`/api/v1/users/${userUuid}`)
          .expect(204);
        expect(delRes.text).toBe('');

        service.remove.mockRejectedValueOnce(
          new ConflictException(
            'No se puede eliminar al último SUPERADMIN activo',
          ),
        );
        await request(app.getHttpServer())
          .delete(`/api/v1/users/${userUuid}`)
          .expect(409);
      } finally {
        await app.close();
      }
    });
  });

  describe('BE-FIX/EQP01-06: Guardias reales (catálogo, TEAM solo lectura y jerarquía)', () => {
    const userUuid = 'd3b07384-d113-49cd-a5d6-8c4d5865dec9';
    const roleUuid = 'a2b16384-c113-49cd-b5d6-8c4d5865dec1';

    const buildGuardedUsersApp = async () => {
      const {
        AuthorizationService,
      } = require('../auth/services/authorization.service');
      const { UnauthorizedException } = require('@nestjs/common');
      const authService = new AuthorizationService();

      const appModule: TestingModule = await Test.createTestingModule({
        controllers: [UsersController],
        providers: [
          { provide: UsersService, useValue: service },
          { provide: AuthorizationService, useValue: authService },
          RolesGuard,
          PermissionsGuard,
        ],
      })
        .overrideGuard(JwtAuthGuard)
        .useValue({
          canActivate: (ctx: any) => {
            const req = ctx.switchToHttp().getRequest();
            const rawActor = req.headers['x-test-actor'];
            if (!rawActor) {
              throw new UnauthorizedException('No autenticado');
            }
            const parsed = JSON.parse(String(rawActor));
            if (parsed.isActive === false) {
              throw new UnauthorizedException('Usuario inactivo');
            }
            req.user = {
              id: parsed.id || 'actor-1',
              userId: parsed.id || 'actor-1',
              roles: parsed.roles,
              modulePermissions: parsed.modulePermissions || [],
              permissions: Array.from(
                authService.resolvePermissions(
                  parsed.roles,
                  parsed.modulePermissions,
                ),
              ),
              isActive: parsed.isActive !== false,
              mustChangePassword: false,
            };
            return true;
          },
        })
        .compile();

      const app = appModule.createNestApplication();
      app.setGlobalPrefix('api/v1');
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          errorHttpStatusCode: HttpStatus.BAD_REQUEST,
          exceptionFactory: (errors) =>
            new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Error de validación en los datos enviados',
              details: formatValidationErrors(errors),
            }),
        }),
      );
      app.useGlobalInterceptors(new ResponseInterceptor());
      app.useGlobalFilters(new AllExceptionsFilter());
      await app.init();
      return app;
    };

    it('GET /users/module-permissions/catalog permite ADMIN y usuario ordinario con team, rechaza sin team (403) y sin auth/inactivo (401)', async () => {
      service.getModulePermissionsCatalog.mockReturnValue([
        { code: 'dashboard', label: 'Dashboard', description: 'KPIs' },
        { code: 'team', label: 'Equipo', description: 'Equipo' },
      ]);
      const app = await buildGuardedUsersApp();
      try {
        for (const actor of [
          { id: 'admin-1', roles: ['ADMIN'], modulePermissions: [] },
          { id: 'emp-team', roles: ['EMPLEADO'], modulePermissions: ['team'] },
        ]) {
          const okRes = await request(app.getHttpServer())
            .get('/api/v1/users/module-permissions/catalog')
            .set('x-test-actor', JSON.stringify(actor))
            .expect(200);
          expect(okRes.body.data.data.map((m: any) => m.code)).toEqual([
            'dashboard',
            'team',
          ]);
        }

        await request(app.getHttpServer())
          .get('/api/v1/users/module-permissions/catalog')
          .set(
            'x-test-actor',
            JSON.stringify({
              id: 'emp-pos',
              roles: ['EMPLEADO'],
              modulePermissions: ['pos'],
            }),
          )
          .expect(403);

        await request(app.getHttpServer())
          .get('/api/v1/users/module-permissions/catalog')
          .expect(401);

        await request(app.getHttpServer())
          .get('/api/v1/users/module-permissions/catalog')
          .set(
            'x-test-actor',
            JSON.stringify({
              id: 'inactive-1',
              roles: ['ADMIN'],
              isActive: false,
            }),
          )
          .expect(401);
      } finally {
        await app.close();
      }
    });

    it('usuario ordinario con módulo team recibe 403 en todas las rutas de escritura de Equipo', async () => {
      const app = await buildGuardedUsersApp();
      try {
        const teamActor = JSON.stringify({
          id: 'emp-team',
          roles: ['EMPLEADO'],
          modulePermissions: ['team'],
        });

        await request(app.getHttpServer())
          .post('/api/v1/users')
          .set('x-test-actor', teamActor)
          .send({
            firstName: 'Test',
            lastName: 'User',
            username: 'test.user',
            email: 'test.user@empresa.com',
            roleIds: [roleUuid],
          })
          .expect(403);

        await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}`)
          .set('x-test-actor', teamActor)
          .send({ firstName: 'Otro' })
          .expect(403);

        await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}/roles`)
          .set('x-test-actor', teamActor)
          .send({ roleIds: [roleUuid] })
          .expect(403);

        await request(app.getHttpServer())
          .put(`/api/v1/users/${userUuid}/module-permissions`)
          .set('x-test-actor', teamActor)
          .send({ modulePermissions: ['pos'] })
          .expect(403);

        await request(app.getHttpServer())
          .delete(`/api/v1/users/${userUuid}`)
          .set('x-test-actor', teamActor)
          .expect(403);

        await request(app.getHttpServer())
          .post(`/api/v1/users/${userUuid}/generate-temporary-password`)
          .set('x-test-actor', teamActor)
          .expect(403);

        await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}/unlock`)
          .set('x-test-actor', teamActor)
          .expect(403);

        await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}/unlock-and-reset-password`)
          .set('x-test-actor', teamActor)
          .expect(403);

        expect(service.create).not.toHaveBeenCalled();
        expect(service.update).not.toHaveBeenCalled();
        expect(service.assignRoles).not.toHaveBeenCalled();
        expect(service.replaceUserModulePermissions).not.toHaveBeenCalled();
        expect(service.remove).not.toHaveBeenCalled();

        service.update.mockRejectedValueOnce(
          new ForbiddenException('Operación denegada sobre SUPERADMIN'),
        );
        await request(app.getHttpServer())
          .patch(`/api/v1/users/${userUuid}`)
          .set(
            'x-test-actor',
            JSON.stringify({
              id: 'admin-1',
              roles: ['ADMIN'],
              modulePermissions: [],
            }),
          )
          .send({ firstName: 'Intento' })
          .expect(403);
      } finally {
        await app.close();
      }
    });
  });
});
