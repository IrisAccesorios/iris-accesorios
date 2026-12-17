import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ExecutionContext,
  HttpStatus,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AuthorizationService } from '../auth/services/authorization.service';
import { ResponseInterceptor } from '../../common/interceptors/response.interceptor';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';

describe('RolesController (BE-FIX/EQP01-06)', () => {
  const validRoleId = 'a2b16384-c113-49cd-b5d6-8c4d5865dec1';
  const empRoleId = 'b3b16384-c113-49cd-b5d6-8c4d5865dec2';
  const validPermissionId = 'c4b16384-c113-49cd-b5d6-8c4d5865dec3';

  const mockRolesList = [
    {
      id: validRoleId,
      name: 'SUPERADMIN',
      description: 'Super Administrador',
      isSystem: true,
      createdAt: new Date('2026-08-26T00:00:00.000Z'),
      updatedAt: new Date('2026-08-26T00:00:00.000Z'),
      userCount: 1,
      permissionCount: 20,
      permissions: [
        { id: validPermissionId, code: 'users:read', description: 'Leer' },
      ],
    },
    {
      id: empRoleId,
      name: 'EMPLEADO',
      description: 'Empleado ERP',
      isSystem: true,
      createdAt: new Date('2026-08-26T00:00:00.000Z'),
      updatedAt: new Date('2026-08-26T00:00:00.000Z'),
      userCount: 3,
      permissionCount: 2,
      permissions: [],
    },
  ];

  const createTestApp = async () => {
    const rolesServiceMock = {
      findAll: jest.fn().mockResolvedValue(mockRolesList),
      create: jest.fn().mockResolvedValue(mockRolesList[1]),
      update: jest.fn().mockResolvedValue(mockRolesList[1]),
      remove: jest.fn().mockResolvedValue(undefined),
    };

    const authService = new AuthorizationService();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [RolesController],
      providers: [
        { provide: RolesService, useValue: rolesServiceMock },
        { provide: AuthorizationService, useValue: authService },
        PermissionsGuard,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          const req = ctx.switchToHttp().getRequest();
          const actorHeader = req.headers['x-test-actor'];
          if (!actorHeader) {
            throw new UnauthorizedException('Token ausente');
          }
          const parsed = JSON.parse(String(actorHeader));
          if (parsed.isActive === false) {
            throw new UnauthorizedException('Usuario inactivo');
          }
          const resolvedPerms = Array.from(
            authService.resolvePermissions(
              parsed.roles,
              parsed.modulePermissions,
            ),
          );
          req.user = {
            id: parsed.id || 'actor-1',
            userId: parsed.id || 'actor-1',
            roles: parsed.roles,
            modulePermissions: parsed.modulePermissions || [],
            permissions: resolvedPerms,
            isActive: parsed.isActive !== false,
            mustChangePassword: false,
          };
          return true;
        },
      })
      .compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.BAD_REQUEST,
        exceptionFactory: () =>
          new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'Invalid',
          }),
      }),
    );
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    return { app, rolesServiceMock };
  };

  it('GET /roles permite ADMIN, SUPERADMIN y usuario ordinario con módulo team devolviendo IDs válidos', async () => {
    const { app } = await createTestApp();
    try {
      for (const actor of [
        { id: 'admin-1', roles: ['ADMIN'], modulePermissions: [] },
        { id: 'super-1', roles: ['SUPERADMIN'], modulePermissions: [] },
        { id: 'emp-team', roles: ['EMPLEADO'], modulePermissions: ['team'] },
      ]) {
        const res = await request(app.getHttpServer())
          .get('/api/v1/roles')
          .set('x-test-actor', JSON.stringify(actor))
          .expect(200);

        expect(res.body.data.data).toHaveLength(2);
        expect(res.body.data.data[0].id).toBe(validRoleId);
        expect(res.body.data.data[1].id).toBe(empRoleId);
      }
    } finally {
      await app.close();
    }
  });

  it('GET /roles rechaza con 403 a usuario sin módulo team y con 401 sin autenticación o inactivo', async () => {
    const { app } = await createTestApp();
    try {
      await request(app.getHttpServer()).get('/api/v1/roles').expect(401);

      await request(app.getHttpServer())
        .get('/api/v1/roles')
        .set(
          'x-test-actor',
          JSON.stringify({
            id: 'inactive-1',
            roles: ['ADMIN'],
            isActive: false,
          }),
        )
        .expect(401);

      await request(app.getHttpServer())
        .get('/api/v1/roles')
        .set(
          'x-test-actor',
          JSON.stringify({
            id: 'emp-pos',
            roles: ['EMPLEADO'],
            modulePermissions: ['pos'],
          }),
        )
        .expect(403);
    } finally {
      await app.close();
    }
  });

  it('bloquea con 403 escrituras sobre /roles para usuario con módulo team (solo lectura)', async () => {
    const { app, rolesServiceMock } = await createTestApp();
    try {
      const teamActor = JSON.stringify({
        id: 'emp-team',
        roles: ['EMPLEADO'],
        modulePermissions: ['team'],
      });

      await request(app.getHttpServer())
        .post('/api/v1/roles')
        .set('x-test-actor', teamActor)
        .send({ name: 'CAJERO', permissionIds: [validPermissionId] })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`/api/v1/roles/${empRoleId}`)
        .set('x-test-actor', teamActor)
        .send({ name: 'CAJERO_2', permissionIds: [validPermissionId] })
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/api/v1/roles/${empRoleId}`)
        .set('x-test-actor', teamActor)
        .expect(403);

      expect(rolesServiceMock.create).not.toHaveBeenCalled();
      expect(rolesServiceMock.update).not.toHaveBeenCalled();
      expect(rolesServiceMock.remove).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
