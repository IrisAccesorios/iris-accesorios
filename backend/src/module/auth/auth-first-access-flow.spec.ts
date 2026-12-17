import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { DataSource } from 'typeorm';
import request from 'supertest';
import * as crypto from 'crypto';
import { AuthController } from './controllers/auth.controller';
import { AuthService } from './services/auth.service';
import { HashService } from './services/hash.service';
import { RefreshTokenService } from './services/refresh-token.service';
import { AuthorizationService } from './services/authorization.service';
import { LocalStrategy } from './strategies/local.strategy';
import { JwtStrategy } from './strategies/jwt.strategy';
import { MustChangePasswordGuard } from './guards/must-change-password.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { RolesGuard } from './guards/roles.guard';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../roles/entities/role.entity';
import { Cart } from '../cart/entities/cart.entity';
import { RefreshToken } from '../users/entities/refresh-token.entity';
import { PasswordResetToken } from '../users/entities/password-reset-token.entity';
import { UserModulePermission } from '../users/entities/user-module-permission.entity';
import { ModuleCode } from '../users/enums/module-code.enum';

describe('BE-FIX/EQP01-04: Flujo completo de primer acceso y revocación de sesiones', () => {
  let app: INestApplication;

  const JWT_SECRET = 'eqp01_04_test_jwt_secret_minimum_32_characters';
  const adminRoleId = '11111111-1111-4111-8111-111111111111';
  const empRoleId = '22222222-2222-4222-8222-222222222222';
  const adminUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  let usersStore: any[];
  let refreshTokensStore: any[];
  let rolesStore: any[];
  let umpStore: any[];

  beforeAll(async () => {
    rolesStore = [
      { id: adminRoleId, name: 'ADMIN', description: 'Admin', permissions: [] },
      {
        id: empRoleId,
        name: 'EMPLEADO',
        description: 'Empleado',
        permissions: [],
      },
    ];
    usersStore = [
      {
        id: adminUserId,
        username: 'admin.root',
        firstName: 'Admin',
        lastName: 'Root',
        email: 'admin@empresa.local',
        passwordHash: 'admin-hash',
        isActive: true,
        isBlocked: false,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: 1,
        deletedAt: null,
        roles: [rolesStore[0]],
        modulePermissions: [],
      },
    ];
    refreshTokensStore = [];
    umpStore = [];

    const userRepoMock: any = {
      findOne: jest.fn(async (opts: any) => {
        const id = opts?.where?.id;
        const email = opts?.where?.email;
        const found = usersStore.find(
          (u) =>
            (id ? u.id === id : true) && (email ? u.email === email : true),
        );
        if (!found) return null;
        return {
          ...found,
          modulePermissions: umpStore.filter((m) => m.userId === found.id),
        };
      }),
      findOneBy: jest.fn(async (where: any) => {
        return usersStore.find((u) => !where?.id || u.id === where.id) ?? null;
      }),
      create: jest.fn((data: any) => ({ ...data })),
      save: jest.fn(async (entity: any) => {
        if (!entity.id) {
          entity.id = crypto.randomUUID();
          entity.createdAt = new Date();
          entity.updatedAt = new Date();
          entity.tokenVersion = entity.tokenVersion ?? 0;
          usersStore.push(entity);
        } else {
          const idx = usersStore.findIndex((u) => u.id === entity.id);
          if (idx >= 0) {
            usersStore[idx] = {
              ...usersStore[idx],
              ...entity,
              updatedAt: new Date(),
            };
          }
        }
        return entity;
      }),
      createQueryBuilder: jest.fn((_alias: string) => {
        const state: any = { params: {}, includeDeleted: false };
        const qb: any = {
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          addSelect: jest.fn().mockReturnThis(),
          setLock: jest.fn().mockReturnThis(),
          skip: jest.fn().mockReturnThis(),
          take: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          withDeleted: jest.fn(() => {
            state.includeDeleted = true;
            return qb;
          }),
          where: jest.fn((sql: string, params: any) => {
            state.sql = sql;
            state.params = params || {};
            return qb;
          }),
          getOne: jest.fn(async () => {
            const found = usersStore.find((u) => {
              if (!state.includeDeleted && u.deletedAt) return false;
              if (state.params.identifier) {
                return (
                  u.username.toLowerCase() === state.params.identifier ||
                  u.email.toLowerCase() === state.params.identifier
                );
              }
              if (state.params.email)
                return u.email.toLowerCase() === state.params.email;
              if (state.params.username)
                return u.username.toLowerCase() === state.params.username;
              if (state.params.userId) return u.id === state.params.userId;
              return false;
            });
            if (!found) return null;
            return {
              ...found,
              modulePermissions: umpStore.filter((m) => m.userId === found.id),
            };
          }),
          getManyAndCount: jest.fn(async () => [usersStore, usersStore.length]),
        };
        return qb;
      }),
    };

    const roleRepoMock: any = {
      findBy: jest.fn(async () => [rolesStore[1]]),
    };

    const umpRepoMock: any = {
      create: jest.fn((d: any) => ({ id: crypto.randomUUID(), ...d })),
      save: jest.fn(async (d: any) => {
        umpStore.push(d);
        return d;
      }),
    };

    const refreshRepoMock: any = {
      create: jest.fn((d: any) => ({ id: crypto.randomUUID(), ...d })),
      save: jest.fn(async (d: any) => {
        const idx = refreshTokensStore.findIndex(
          (r) => r.tokenHash === d.tokenHash,
        );
        if (idx >= 0) refreshTokensStore[idx] = d;
        else refreshTokensStore.push(d);
        return d;
      }),
      findOneBy: jest.fn(async ({ tokenHash }: any) => {
        return (
          refreshTokensStore.find((r) => r.tokenHash === tokenHash) ?? null
        );
      }),
      update: jest.fn(async (criteria: any, partial: any) => {
        for (const rt of refreshTokensStore) {
          if (
            rt.userId === criteria.userId &&
            rt.revoked === criteria.revoked
          ) {
            Object.assign(rt, partial);
          }
        }
        return { affected: 1 };
      }),
      createQueryBuilder: jest.fn(() => {
        let targetHash = '';
        const qb: any = {
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn((_sql: string, p: any) => {
            targetHash = p.tokenHash;
            return qb;
          }),
          getOne: jest.fn(
            async () =>
              refreshTokensStore.find((r) => r.tokenHash === targetHash) ??
              null,
          ),
        };
        return qb;
      }),
    };

    const resetRepoMock: any = {
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const entityManagerMock: any = {
      getRepository: jest.fn((entity: any) => {
        if (entity === User) return userRepoMock;
        if (entity === Role) return roleRepoMock;
        if (entity === UserModulePermission) return umpRepoMock;
        if (entity === RefreshToken) return refreshRepoMock;
        if (entity === PasswordResetToken) return resetRepoMock;
        return null;
      }),
    };

    const dataSourceMock: any = {
      transaction: jest.fn(async (cb: any) => cb(entityManagerMock)),
      createQueryRunner: jest.fn(() => ({
        connect: jest.fn(),
        startTransaction: jest.fn(),
        commitTransaction: jest.fn(),
        rollbackTransaction: jest.fn(),
        release: jest.fn(),
        manager: entityManagerMock,
      })),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        PassportModule,
        JwtModule.register({
          secret: JWT_SECRET,
          signOptions: { expiresIn: '15m' },
        }),
      ],
      controllers: [AuthController, UsersController],
      providers: [
        AuthService,
        UsersService,
        HashService,
        RefreshTokenService,
        AuthorizationService,
        LocalStrategy,
        JwtStrategy,
        MustChangePasswordGuard,
        PermissionsGuard,
        RolesGuard,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, def?: any) => {
              if (key === 'JWT_SECRET' || key === 'JWT_REFRESH_SECRET')
                return JWT_SECRET;
              if (key === 'JWT_EXPIRES_IN') return '15m';
              if (key === 'JWT_REFRESH_EXPIRES_IN') return '7d';
              return def;
            }),
          },
        },
        { provide: DataSource, useValue: dataSourceMock },
        { provide: getRepositoryToken(User), useValue: userRepoMock },
        { provide: getRepositoryToken(Role), useValue: roleRepoMock },
        { provide: getRepositoryToken(Cart), useValue: {} },
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: refreshRepoMock,
        },
        {
          provide: getRepositoryToken(PasswordResetToken),
          useValue: resetRepoMock,
        },
        {
          provide: getRepositoryToken(UserModulePermission),
          useValue: umpRepoMock,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('alta -> login temporal -> acceso ERP bloqueado -> cambio de clave -> nuevo login -> rechazo de tokens previos', async () => {
    const jwtService = app.get(JwtService);
    const adminToken = jwtService.sign({
      sub: adminUserId,
      email: 'admin@empresa.local',
      tokenVersion: 1,
    });

    // 1. Alta de integrante por ADMIN
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        firstName: 'Lucia',
        lastName: 'Vargas',
        username: 'lucia.vargas',
        email: 'lucia.vargas@empresa.local',
        roleIds: [empRoleId],
        modulePermissions: [ModuleCode.TEAM],
      })
      .expect(201);

    const tempPassword: string = createRes.body.temporaryPassword;
    expect(tempPassword).toHaveLength(16);

    // 2. Login inicial con username + clave temporal -> mustChangePassword = true
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'lucia.vargas', password: tempPassword })
      .expect(200);

    expect(loginRes.body.mustChangePassword).toBe(true);
    const initialAccessToken: string = loginRes.body.accessToken;
    const initialRefreshToken: string = loginRes.body.refreshToken;

    // 3. Usuario con mustChangePassword=true bloqueado en rutas operativas ERP (403)
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${initialAccessToken}`)
      .expect(403);

    // Pero perfil (GET /users/profile y GET /auth/me) sigue accesible para leer el flag
    const profileRes = await request(app.getHttpServer())
      .get('/api/v1/users/profile')
      .set('Authorization', `Bearer ${initialAccessToken}`)
      .expect(200);
    expect(profileRes.body.user.mustChangePassword).toBe(true);

    // 4. Cambio obligatorio de contraseña
    const finalPassword = 'Lucia#NewPass2026';
    await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${initialAccessToken}`)
      .send({ currentPassword: tempPassword, newPassword: finalPassword })
      .expect(200);

    // 5. Clave temporal ya no sirve y tokens previos (access y refresh) quedan rechazados (401)
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'lucia.vargas', password: tempPassword })
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${initialAccessToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: initialRefreshToken })
      .expect(401);

    // 6. Nuevo login con clave definitiva permite operar en ERP (mustChangePassword=false)
    const secondLoginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: 'lucia.vargas', password: finalPassword })
      .expect(200);

    expect(secondLoginRes.body.mustChangePassword).toBe(false);
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${secondLoginRes.body.accessToken}`)
      .expect(200);
  });
});
