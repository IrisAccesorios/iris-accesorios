import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  HttpStatus,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import * as bcrypt from 'bcrypt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ResponseInterceptor } from '../src/common/interceptors/response.interceptor';
import {
  AllExceptionsFilter,
  formatValidationErrors,
} from '../src/common/filters/all-exceptions.filter';
import { User } from '../src/module/users/entities/user.entity';
import { Role } from '../src/module/roles/entities/role.entity';
import { UserModulePermission } from '../src/module/users/entities/user-module-permission.entity';
import { RefreshToken } from '../src/module/users/entities/refresh-token.entity';
import { PasswordResetToken } from '../src/module/users/entities/password-reset-token.entity';
import { ModuleCode } from '../src/module/users/enums/module-code.enum';

describe('Users Team Module Integral Closure (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let userRepo: Repository<User>;
  let roleRepo: Repository<Role>;
  let umpRepo: Repository<UserModulePermission>;
  let refreshTokenRepo: Repository<RefreshToken>;
  let resetTokenRepo: Repository<PasswordResetToken>;

  const createdUserIds: string[] = [];
  const createdRoleIds: string[] = [];
  const prefix = `eqp08_${Date.now()}`;

  let superadminRole: Role;
  let adminRole: Role;
  let empleadoRole: Role;

  let superadminUser: User;
  let adminUser: User;
  let teamReadUser: User;
  let plainUser: User;

  let superadminToken: string;
  let adminToken: string;
  let teamReadToken: string;
  let plainToken: string;

  const actorPlainPassword = 'Actor#Password2026!';

  async function ensureRole(
    name: string,
    description: string,
    isSystem: boolean,
  ): Promise<Role> {
    const existing = await roleRepo.findOne({ where: { name } });
    if (existing) return existing;
    const saved = await roleRepo.save(
      roleRepo.create({ name, description, isSystem }),
    );
    createdRoleIds.push(saved.id);
    return saved;
  }

  async function createTestActor(
    username: string,
    email: string,
    roles: Role[],
    modulePermissions: ModuleCode[] = [],
  ): Promise<User> {
    const passwordHash = await bcrypt.hash(actorPlainPassword, 10);
    const saved = await userRepo.save(
      userRepo.create({
        firstName: 'Test',
        lastName: username,
        username,
        email,
        passwordHash,
        isActive: true,
        isBlocked: false,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 0,
        roles,
      }),
    );
    createdUserIds.push(saved.id);

    for (const moduleCode of modulePermissions) {
      await umpRepo.save(umpRepo.create({ userId: saved.id, moduleCode }));
    }
    return saved;
  }

  function getHttpClient() {
    return request(app.getHttpServer() as Parameters<typeof request>[0]);
  }

  function loginViaHttp(username: string, password: string) {
    return getHttpClient()
      .post('/api/v1/auth/login')
      .send({ username, password });
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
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

    dataSource = app.get(DataSource);
    userRepo = app.get(getRepositoryToken(User));
    roleRepo = app.get(getRepositoryToken(Role));
    umpRepo = app.get(getRepositoryToken(UserModulePermission));
    refreshTokenRepo = app.get(getRepositoryToken(RefreshToken));
    resetTokenRepo = app.get(getRepositoryToken(PasswordResetToken));

    superadminRole = await ensureRole(
      'SUPERADMIN',
      'Super Administrador',
      true,
    );
    adminRole = await ensureRole('ADMIN', 'Administrador', true);
    empleadoRole = await ensureRole('EMPLEADO', 'Empleado ERP', false);

    superadminUser = await createTestActor(
      `${prefix}.super`,
      `${prefix}.super@e2e.local`,
      [superadminRole],
    );
    adminUser = await createTestActor(
      `${prefix}.admin`,
      `${prefix}.admin@e2e.local`,
      [adminRole],
    );
    teamReadUser = await createTestActor(
      `${prefix}.team`,
      `${prefix}.team@e2e.local`,
      [empleadoRole],
      [ModuleCode.TEAM],
    );
    plainUser = await createTestActor(
      `${prefix}.plain`,
      `${prefix}.plain@e2e.local`,
      [empleadoRole],
      [],
    );

    superadminToken = (
      await loginViaHttp(superadminUser.username, actorPlainPassword)
    ).body.data.accessToken;
    adminToken = (await loginViaHttp(adminUser.username, actorPlainPassword))
      .body.data.accessToken;
    teamReadToken = (
      await loginViaHttp(teamReadUser.username, actorPlainPassword)
    ).body.data.accessToken;
    plainToken = (await loginViaHttp(plainUser.username, actorPlainPassword))
      .body.data.accessToken;
  });

  afterAll(async () => {
    for (const userId of createdUserIds) {
      await refreshTokenRepo.delete({ userId });
      await resetTokenRepo.delete({ userId });
      await umpRepo.delete({ userId });
      await dataSource.query('DELETE FROM "user_roles" WHERE "user_id" = $1', [
        userId,
      ]);
      await dataSource.query('DELETE FROM "users" WHERE "id" = $1', [userId]);
    }
    for (const roleId of createdRoleIds) {
      await dataSource.query('DELETE FROM "roles" WHERE "id" = $1', [roleId]);
    }
    if (app) {
      await app.close();
    }
  });

  it('flujo completo: alta por ADMIN -> login con temporaryPassword -> cambio obligatorio -> sesión previa revocada -> visible en GET /users', async () => {
    const createRes = await getHttpClient()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Camila',
        lastName: 'Vega',
        username: `  ${prefix}.Camila  `,
        email: `  ${prefix}.CAMILA@e2e.local  `,
        phone: '+503 7000-1122',
        roleIds: [empleadoRole.id],
        modulePermissions: ['pos', 'orders'],
      })
      .expect(201);

    expect(createRes.headers['cache-control']).toBe('no-store');
    expect(createRes.body.success).toBe(true);
    const createdUserId: string = createRes.body.data.data.id;
    createdUserIds.push(createdUserId);

    const tempPassword: string = createRes.body.data.temporaryPassword;
    expect(typeof tempPassword).toBe('string');
    expect(tempPassword.length).toBeGreaterThanOrEqual(16);
    expect(createRes.body.data.data.username).toBe(`${prefix}.camila`);
    expect(createRes.body.data.data.passwordHash).toBeUndefined();
    expect(createRes.body.data.invitationSent).toBeUndefined();

    const firstLoginRes = await loginViaHttp(
      `${prefix}.camila`,
      tempPassword,
    ).expect(200);
    const firstAccessToken: string = firstLoginRes.body.data.accessToken;
    const firstRefreshToken: string = firstLoginRes.body.data.refreshToken;
    expect(firstLoginRes.body.data.mustChangePassword).toBe(true);

    await getHttpClient()
      .get(`/api/v1/users/${createdUserId}`)
      .set('Authorization', `Bearer ${firstAccessToken}`)
      .expect(403);

    const nextPassword = 'NewStrong#Password2026!';
    await getHttpClient()
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${firstAccessToken}`)
      .send({
        currentPassword: tempPassword,
        newPassword: nextPassword,
      })
      .expect(200);

    await getHttpClient()
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefreshToken })
      .expect(401);

    await getHttpClient()
      .get('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${firstAccessToken}`)
      .expect(401);

    const secondLoginRes = await loginViaHttp(
      `${prefix}.camila`,
      nextPassword,
    ).expect(200);
    expect(secondLoginRes.body.data.mustChangePassword).toBe(false);

    const listRes = await getHttpClient()
      .get(
        `/api/v1/users?search=${encodeURIComponent(`${prefix}.camila`)}&page=1&limit=10`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(listRes.body.data.meta.total).toBeGreaterThanOrEqual(1);
    const listed = listRes.body.data.data.find(
      (u: { id: string }) => u.id === createdUserId,
    );
    expect(listed).toBeDefined();
    expect(listed.passwordHash).toBeUndefined();
    expect(listed.temporaryPassword).toBeUndefined();
  });

  it('valida 400, 403, 404, 409 concurrente, rollback y recuperación de clave perdida por regeneración sin duplicados', async () => {
    await getHttpClient()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Invalido',
        lastName: 'DTO',
        username: 'x',
        email: 'bad@e2e.local',
        roleIds: [empleadoRole.id],
        modulePermissions: ['Dashboard'],
      })
      .expect(400);

    const missingRoleRes = await getHttpClient()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Sin',
        lastName: 'RolDb',
        username: `${prefix}.norole`,
        email: `${prefix}.norole@e2e.local`,
        roleIds: ['00000000-0000-4000-8000-000000000099'],
      })
      .expect(404);
    expect(missingRoleRes.body.success).toBe(false);

    const persistedAfterRollback = await userRepo.findOne({
      where: { username: `${prefix}.norole` },
    });
    expect(persistedAfterRollback).toBeNull();

    await getHttpClient()
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${teamReadToken}`)
      .expect(200);

    await getHttpClient()
      .get('/api/v1/users/module-permissions/catalog')
      .set('Authorization', `Bearer ${teamReadToken}`)
      .expect(200);

    await getHttpClient()
      .get('/api/v1/roles')
      .set('Authorization', `Bearer ${plainToken}`)
      .expect(403);

    await getHttpClient()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${teamReadToken}`)
      .send({
        firstName: 'No',
        lastName: 'Permiso',
        username: `${prefix}.forbidden`,
        email: `${prefix}.forbidden@e2e.local`,
        roleIds: [empleadoRole.id],
      })
      .expect(403);

    await getHttpClient()
      .patch(`/api/v1/users/${superadminUser.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ firstName: 'Escalado' })
      .expect(403);

    const raceResponses = await Promise.all([
      getHttpClient()
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          firstName: 'Race',
          lastName: 'Uno',
          username: `${prefix}.RaceUser`,
          email: `${prefix}.race1@e2e.local`,
          roleIds: [empleadoRole.id],
        }),
      getHttpClient()
        .post('/api/v1/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          firstName: 'Race',
          lastName: 'Dos',
          username: `${prefix}.raceuser`,
          email: `${prefix}.race2@e2e.local`,
          roleIds: [empleadoRole.id],
        }),
    ]);

    const createdRace = raceResponses.filter((r) => r.status === 201);
    const conflictedRace = raceResponses.filter((r) => r.status === 409);
    expect(createdRace).toHaveLength(1);
    expect(conflictedRace).toHaveLength(1);
    expect(conflictedRace[0].body.error.code).toBe('USERNAME_ALREADY_EXISTS');

    const recoveredUserId: string = createdRace[0].body.data.data.id;
    const lostTempPassword: string = createdRace[0].body.data.temporaryPassword;
    createdUserIds.push(recoveredUserId);

    const regenRes = await getHttpClient()
      .post(`/api/v1/users/${recoveredUserId}/generate-temporary-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(regenRes.headers['cache-control']).toBe('no-store');
    const rotatedTempPassword: string = regenRes.body.data.temporaryPassword;
    expect(rotatedTempPassword).not.toBe(lostTempPassword);

    await loginViaHttp(`${prefix}.raceuser`, lostTempPassword).expect(401);
    await loginViaHttp(`${prefix}.raceuser`, rotatedTempPassword).expect(200);
  });

  it('reset, desbloqueo y baja sobre cuentas activas, bloqueadas, inactivas y eliminadas sin exponer credenciales', async () => {
    const createRes = await getHttpClient()
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${superadminToken}`)
      .send({
        firstName: 'Estado',
        lastName: 'Ciclo',
        username: `${prefix}.ciclo`,
        email: `${prefix}.ciclo@e2e.local`,
        roleIds: [empleadoRole.id],
        modulePermissions: ['dashboard'],
      })
      .expect(201);

    const targetId: string = createRes.body.data.data.id;
    createdUserIds.push(targetId);

    await userRepo.update(
      { id: targetId },
      { isBlocked: true, failedLoginAttempts: 5 },
    );

    const unlockRes = await getHttpClient()
      .patch(`/api/v1/users/${targetId}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(unlockRes.body.data.data.isBlocked).toBe(false);
    expect(unlockRes.body.data.data.failedLoginAttempts).toBe(0);
    expect(JSON.stringify(unlockRes.body)).not.toContain('passwordHash');

    await userRepo.update(
      { id: targetId },
      { isBlocked: true, failedLoginAttempts: 5 },
    );
    const unlockResetRes = await getHttpClient()
      .patch(`/api/v1/users/${targetId}/unlock-and-reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(unlockResetRes.headers['cache-control']).toBe('no-store');
    expect(typeof unlockResetRes.body.data.temporaryPassword).toBe('string');

    const patchRes = await getHttpClient()
      .patch(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ phone: '', isActive: false })
      .expect(200);
    expect(patchRes.body.data.data.isActive).toBe(false);
    expect(patchRes.body.data.data.phone).toBeNull();
    expect(JSON.stringify(patchRes.body)).not.toContain('passwordHash');

    const inactiveUnlockRes = await getHttpClient()
      .patch(`/api/v1/users/${targetId}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    expect(inactiveUnlockRes.body.error.code).toBe('USER_INACTIVE');

    await getHttpClient()
      .patch(`/api/v1/users/${targetId}/unlock-and-reset-password`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);

    const deleteRes = await getHttpClient()
      .delete(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
    expect(deleteRes.text).toBe('');

    await getHttpClient()
      .get(`/api/v1/users/${targetId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    await getHttpClient()
      .patch(`/api/v1/users/${targetId}/unlock`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
  });
});
