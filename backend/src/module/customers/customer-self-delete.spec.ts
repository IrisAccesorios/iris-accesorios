import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  HttpStatus,
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { CustomersController } from './controllers/customers.controller';
import { CustomersService } from './customers.service';
import { Customer } from './entities/customer.entity';
import { CustomerAddress } from './entities/customer-address.entity';
import { CustomerFavorite } from './entities/customer-favorite.entity';
import { EcommerceAuthSession } from './entities/ecommerce-auth-session.entity';
import { Order } from '../orders/entities/order.entity';
import { OrderStatus } from '../orders/enums/order-status.enum';
import { LocationsService } from '../locations/locations.service';
import { HashService } from '../auth/services/hash.service';
import { CustomerJwtAuthGuard } from './guards/customer-jwt-auth.guard';
import { CustomerJwtStrategy } from './strategies/customer-jwt.strategy';
import { REFRESH_TOKEN_COOKIE_NAME } from './constants/ecommerce-auth.constant';
import { PartialUniqueCustomerEmailDuiActive1795800000000 } from '../../database/migrations/1795800000000-PartialUniqueCustomerEmailDuiActive';

describe('FE-06 — Auto-baja de cuenta de cliente Ecommerce', () => {
  const activeCustomerId = '11111111-1111-4111-8111-111111111111';
  const rawPassword = 'PasswordSegura2026!';
  let realPasswordHash: string;
  let app: INestApplication;
  let service: CustomersService;
  let jwtStrategy: CustomerJwtStrategy;
  let currentAuthCustomer: { id: string; email: string } | null;

  let customerState: Customer;
  let ordersStore: Array<{
    id: string;
    customerId: string;
    status: OrderStatus;
  }>;
  let sessionsStore: Array<{
    id: string;
    customerId: string;
    refreshTokenHash: string;
    expiresAt: Date;
    revokedAt: Date | null;
  }>;
  let favoritesStore: Array<{
    id: string;
    customerId: string;
    productId: string;
  }>;
  let customerRepository: any;
  let sessionRepository: any;
  let txManager: any;

  beforeAll(async () => {
    realPasswordHash = await bcrypt.hash(rawPassword, 4);
  });

  beforeEach(async () => {
    currentAuthCustomer = {
      id: activeCustomerId,
      email: 'cliente.baja@iris.sv',
    };

    customerState = Object.assign(new Customer(), {
      id: activeCustomerId,
      fullName: 'Lucía Morales',
      email: 'cliente.baja@iris.sv',
      dui: '01234567-8',
      phone: '+50371234567',
      passwordHash: realPasswordHash,
      credentialVersion: 2,
      isActive: true,
      deletedAt: null,
      totalOrders: 1,
      totalSpent: 45.0,
      createdAt: new Date('2026-06-01T10:00:00.000Z'),
      updatedAt: new Date('2026-06-01T10:00:00.000Z'),
    });

    ordersStore = [
      {
        id: 'ord-delivered-1',
        customerId: activeCustomerId,
        status: OrderStatus.DELIVERED,
      },
    ];

    sessionsStore = [
      {
        id: 'sess-1',
        customerId: activeCustomerId,
        refreshTokenHash: 'hash-1',
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: null,
      },
      {
        id: 'sess-2',
        customerId: activeCustomerId,
        refreshTokenHash: 'hash-2',
        expiresAt: new Date(Date.now() + 3600_000),
        revokedAt: null,
      },
    ];

    favoritesStore = [
      {
        id: 'fav-1',
        customerId: activeCustomerId,
        productId: 'prod-1',
      },
    ];

    txManager = {
      findOne: jest.fn(async (entityClass: any, options: any) => {
        if (entityClass === Customer) {
          expect(options.lock).toEqual({ mode: 'pessimistic_write' });
          if (
            customerState.id === options.where.id &&
            customerState.deletedAt === null
          ) {
            return customerState;
          }
          return null;
        }
        return null;
      }),
      count: jest.fn(async (entityClass: any, options: any) => {
        if (entityClass === Order) {
          const allowedValues: OrderStatus[] =
            options.where.status?._value ?? [];
          return ordersStore.filter(
            (o) =>
              o.customerId === options.where.customerId &&
              allowedValues.includes(o.status),
          ).length;
        }
        return 0;
      }),
      save: jest.fn(async (entityClass: any, entity: any) => {
        if (entityClass === Customer) {
          customerState = entity;
        }
        return entity;
      }),
      update: jest.fn(async (entityClass: any, criteria: any, partial: any) => {
        if (entityClass === EcommerceAuthSession) {
          for (const s of sessionsStore) {
            if (s.customerId === criteria.customerId && s.revokedAt === null) {
              s.revokedAt = partial.revokedAt;
            }
          }
        }
        return { affected: sessionsStore.length };
      }),
      delete: jest.fn(async (entityClass: any, criteria: any) => {
        if (entityClass === CustomerFavorite) {
          favoritesStore = favoritesStore.filter(
            (f) => f.customerId !== criteria.customerId,
          );
        }
        return { affected: 1 };
      }),
      getRepository: jest.fn((entityClass: any) => {
        if (entityClass === EcommerceAuthSession) {
          return {
            findOne: jest.fn(
              async ({ where }: any) =>
                sessionsStore.find(
                  (s) =>
                    s.refreshTokenHash === where.refreshTokenHash ||
                    s.id === where.id,
                ) ?? null,
            ),
          };
        }
        if (entityClass === Customer) {
          return {
            findOne: jest.fn(async ({ where }: any) =>
              customerState.id === where.id ? customerState : null,
            ),
          };
        }
        return {};
      }),
    };

    customerRepository = {
      findOne: jest.fn(async ({ where }: any) => {
        if (where.id && where.id === customerState.id) {
          return customerState;
        }
        if (
          where.email &&
          where.email === customerState.email &&
          customerState.deletedAt === null
        ) {
          return customerState;
        }
        return null;
      }),
      createQueryBuilder: jest.fn(() => {
        const filters: string[] = [];
        const params: Record<string, any> = {};
        const qb: any = {
          where: jest.fn((sql: string, p?: any) => {
            filters.push(sql);
            Object.assign(params, p || {});
            return qb;
          }),
          andWhere: jest.fn((sql: string, p?: any) => {
            filters.push(sql);
            Object.assign(params, p || {});
            return qb;
          }),
          getOne: jest.fn(async () => {
            if (customerState.deletedAt !== null) {
              return null;
            }
            if (
              params.email &&
              params.email === customerState.email.toLowerCase()
            ) {
              return customerState;
            }
            if (params.dui && params.dui === customerState.dui) {
              return customerState;
            }
            return null;
          }),
        };
        return qb;
      }),
      manager: {
        transaction: jest.fn(async (cb: any) => cb(txManager)),
      },
    };

    sessionRepository = {
      findOne: jest.fn(
        async ({ where }: any) =>
          sessionsStore.find(
            (s) =>
              s.refreshTokenHash === where.refreshTokenHash &&
              s.revokedAt === null,
          ) ?? null,
      ),
      update: jest.fn(),
      manager: {
        transaction: jest.fn(async (cb: any) => cb(txManager)),
      },
    };

    const configMock = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_SECRET') return 'test_jwt_secret_32_chars_minimum!';
        if (key === 'JWT_REFRESH_SECRET')
          return 'test_refresh_secret_32_chars_min!';
        if (key === 'NODE_ENV') return 'test';
        return undefined;
      }),
    };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [CustomersController],
      providers: [
        CustomersService,
        CustomerJwtStrategy,
        HashService,
        { provide: getRepositoryToken(Customer), useValue: customerRepository },
        { provide: getRepositoryToken(CustomerAddress), useValue: {} },
        {
          provide: getRepositoryToken(EcommerceAuthSession),
          useValue: sessionRepository,
        },
        {
          provide: LocationsService,
          useValue: { validateDepartmentDistrict: jest.fn() },
        },
        {
          provide: JwtService,
          useValue: {
            signAsync: jest.fn().mockResolvedValue('signed-jwt'),
            decode: jest.fn().mockReturnValue({ ver: 2 }),
          },
        },
        { provide: ConfigService, useValue: configMock },
      ],
    })
      .overrideGuard(CustomerJwtAuthGuard)
      .useValue({
        canActivate: (ctx: any) => {
          if (!currentAuthCustomer) {
            throw new UnauthorizedException({
              code: 'UNAUTHORIZED',
              message: 'No autenticado',
            });
          }
          const req = ctx.switchToHttp().getRequest();
          req.user = currentAuthCustomer;
          return true;
        },
      })
      .compile();

    service = moduleRef.get<CustomersService>(CustomersService);
    jwtStrategy = moduleRef.get<CustomerJwtStrategy>(CustomerJwtStrategy);
    app = moduleRef.createNestApplication();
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
            details: errors.map((e) => e.property),
          }),
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  const client = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);

  it('ejecuta baja lógica con bcrypt.compare, bloquea fila, revoca sesiones, limpia cookie, preserva pedidos entregados e invalida JWT previo', async () => {
    const res = await client()
      .delete('/api/v1/customers/me')
      .send({ currentPassword: rawPassword })
      .expect(200);

    expect(res.headers['cache-control']).toBe('no-store');
    const setCookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(
      setCookies.some((cookie) => cookie.includes(REFRESH_TOKEN_COOKIE_NAME)),
    ).toBe(true);
    expect(res.body.success).toBe(true);

    expect(customerState.isActive).toBe(false);
    expect(customerState.deletedAt).toBeInstanceOf(Date);
    expect(customerState.credentialVersion).toBe(3);

    expect(sessionsStore.every((s) => s.revokedAt instanceof Date)).toBe(true);
    expect(favoritesStore).toHaveLength(0);
    expect(ordersStore).toHaveLength(1);
    expect(ordersStore[0].id).toBe('ord-delivered-1');

    await expect(
      jwtStrategy.validate({
        sub: activeCustomerId,
        type: 'access',
        ver: 2,
      }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      jwtStrategy.validate({
        sub: activeCustomerId,
        type: 'access',
        ver: 3,
      }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      service.validateCredentials('cliente.baja@iris.sv', rawPassword),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rechaza con 401 contraseña incorrecta y con 400 si el cliente intenta enviar customerId en el body', async () => {
    await client()
      .delete('/api/v1/customers/me')
      .send({
        currentPassword: rawPassword,
        customerId: '99999999-9999-4999-8999-999999999999',
      })
      .expect(400);

    await client()
      .delete('/api/v1/customers/me')
      .send({ currentPassword: 'ClaveIncorrecta999!' })
      .expect(401);

    expect(customerState.isActive).toBe(true);
    expect(customerState.deletedAt).toBeNull();
    expect(customerState.credentialVersion).toBe(2);
    expect(sessionsStore.every((s) => s.revokedAt === null)).toBe(true);
  });

  it('permite la baja lógica (200 OK) aunque existan pedidos activos (NEW, PENDING, ON_ROUTE, READY_FOR_PICKUP) sin cancelarlos', async () => {
    for (const activeStatus of [
      OrderStatus.NEW,
      OrderStatus.PENDING,
      OrderStatus.ON_ROUTE,
      OrderStatus.READY_FOR_PICKUP,
    ]) {
      customerState.isActive = true;
      customerState.deletedAt = null;
      sessionsStore = sessionsStore.map((s) => ({ ...s, revokedAt: null }));
      ordersStore = [
        {
          id: `ord-${activeStatus}`,
          customerId: activeCustomerId,
          status: activeStatus,
        },
      ];

      const res = await client()
        .delete('/api/v1/customers/me')
        .send({ currentPassword: rawPassword })
        .expect(200);

      expect(res.body.data?.deletedAt ?? res.body.deletedAt).toBeDefined();
      expect(customerState.isActive).toBe(false);
      expect(customerState.deletedAt).toBeInstanceOf(Date);
      expect(sessionsStore.every((s) => s.revokedAt instanceof Date)).toBe(
        true,
      );
      expect(ordersStore[0].status).toBe(activeStatus);
    }
  });

  it('política email/DUI: bloquea reutilización mientras está activa y permite reutilización tras baja lógica + migración reversible', async () => {
    await expect(
      service.validateUniqueness('cliente.baja@iris.sv', '99999999-9'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'EMAIL_ALREADY_EXISTS' }),
    });

    await expect(
      service.validateUniqueness('nuevo@iris.sv', '01234567-8'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'DUI_ALREADY_EXISTS' }),
    });

    await service.deleteMyAccount(activeCustomerId, rawPassword);

    await expect(
      service.validateUniqueness('cliente.baja@iris.sv', '01234567-8'),
    ).resolves.toBeUndefined();

    const executedSql: string[] = [];
    const qr = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
      }),
    };
    const migration = new PartialUniqueCustomerEmailDuiActive1795800000000();
    await migration.up(qr as any);
    expect(
      executedSql.some(
        (s) =>
          s.includes('UQ_customers_lower_email_active') &&
          s.includes('WHERE "deleted_at" IS NULL'),
      ),
    ).toBe(true);
    expect(
      executedSql.some(
        (s) =>
          s.includes('UQ_customers_dui_active') &&
          s.includes('WHERE "deleted_at" IS NULL'),
      ),
    ).toBe(true);

    executedSql.length = 0;
    await migration.down(qr as any);
    expect(
      executedSql.some((s) =>
        s.includes('DROP INDEX IF EXISTS "UQ_customers_lower_email_active"'),
      ),
    ).toBe(true);
    expect(
      executedSql.some((s) =>
        s.includes('DROP INDEX IF EXISTS "UQ_customers_dui_active"'),
      ),
    ).toBe(true);
  });
});
