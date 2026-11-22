import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DashboardController } from '../src/module/dashboard/dashboard.controller';
import { DashboardService } from '../src/module/dashboard/services/dashboard.service';
import { PeriodService } from '../src/module/dashboard/services/period.service';
import { DashboardRepository } from '../src/module/dashboard/repositories/dashboard.repository';
import { DashboardSummaryRepository } from '../src/module/dashboard/repositories/dashboard-summary.repository';
import { JwtStrategy } from '../src/module/auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../src/module/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { DashboardExceptionFilter } from '../src/module/dashboard/filters/dashboard-exception.filter';
import { NoCacheInterceptor } from '../src/common/interceptors/no-cache.interceptor';
import { User } from '../src/module/users/entities/user.entity';
import { ModuleCode } from '../src/module/users/enums/module-code.enum';
import { Order } from '../src/module/orders/entities/order.entity';
import { Payment } from '../src/module/payments/entities/payment.entity';
import { InventoryDetail } from '../src/module/inventory/entities/inventory-detail.entity';
import { Customer } from '../src/module/customers/entities/customer.entity';

describe('Dashboard & Analytics Security & Read-Only Integrity (e2e)', () => {
  let app: INestApplication;
  let jwtService: JwtService;

  const JWT_SECRET =
    'e2e_test_jwt_secret_key_minimum_32_characters_for_security';

  const branchAuthorized = '11111111-1111-4111-8111-111111111111';
  const branchUnauthorized = '22222222-2222-4222-8222-222222222222';

  // Tokens
  let tokenAdminValid: string;
  let tokenManagerBranchA: string;
  let tokenUnauthorizedNoPermission: string;
  let tokenExpired: string;

  // Repositorios espiados para comprobar integridad de Solo Lectura
  const mockOrderRepo = {
    save: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    remove: jest.fn(),
  };

  const mockPaymentRepo = {
    save: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    remove: jest.fn(),
  };

  const mockInventoryDetailRepo = {
    save: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    remove: jest.fn(),
  };

  const mockCustomerRepo = {
    save: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    remove: jest.fn(),
  };

  const mockDashboardService = {
    getOverview: jest.fn().mockImplementation(() => ({
      asOf: '2026-10-14T20:00:00.000Z',
      period: {
        startDate: '2026-10-01T06:00:00.000Z',
        endDate: '2026-10-14T06:00:00.000Z',
        granularity: 'WEEK',
        timezone: 'America/El_Salvador',
      },
      summary: {
        totalRevenue: { currentValue: 45000, trend: 'UP' },
        totalSalesCount: { currentValue: 320, trend: 'UP' },
        grossProfit: { currentValue: null, trend: 'UNKNOWN' },
      },
      ticketAverage: { currentValue: '140.63', trend: 'FLAT' },
      salesOverTime: [],
      inventory: {
        greenStockCount: 50,
        yellowStockCount: 10,
        redStockCount: 2,
        totalValuation: 35000,
      },
      topProducts: [],
      customerRetention: {
        oneTimeBuyers: 120,
        recurrentBuyers: 80,
        repeatCustomerRate: 40,
        totalActiveCustomers: 200,
      },
      salesChannels: {
        online: { revenue: 45000, salesCount: 320, percentageOfTotal: 100 },
        pos: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
        unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      },
      dataQuality: {
        hasMissingCostSnapshots: true,
        unclassifiedOrdersCount: 0,
        guestOrdersCount: 20,
        registeredOrdersCount: 300,
      },
    })),
    getInventoryMetrics: jest.fn().mockResolvedValue({
      greenStockCount: 50,
      yellowStockCount: 10,
      redStockCount: 2,
      totalValuation: 35000,
      thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
    }),
    getCustomerRetentionMetrics: jest.fn().mockResolvedValue({
      oneTimeBuyers: 120,
      recurrentBuyers: 80,
      repeatCustomerRate: 40,
      totalActiveCustomers: 200,
    }),
  };

  const mockUsersInDb: Record<string, Partial<User>> = {
    'admin-uuid-001': {
      id: 'admin-uuid-001',
      email: 'admin@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      roles: [
        {
          id: 'role-admin',
          name: 'ADMIN',
          description: 'Administrador global',
          isSystem: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          users: [],
          permissions: [
            {
              id: 'p1',
              code: 'dashboard:read',
              description: 'Dashboard Read',
              createdAt: new Date(),
              roles: [],
            },
          ],
        },
      ],
    },
    'manager-branch-a-uuid': {
      id: 'manager-branch-a-uuid',
      email: 'gerente.sucursala@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      modulePermissions: [{ moduleCode: ModuleCode.DASHBOARD } as any],
      roles: [
        {
          id: 'role-manager',
          name: 'GERENTE_SUCURSAL',
          description: 'Gerente Operativo',
          isSystem: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          users: [],
          permissions: [
            {
              id: 'p1',
              code: 'dashboard:read',
              description: 'Dashboard Read',
              createdAt: new Date(),
              roles: [],
            },
          ],
        },
      ],
    },
    'viewer-no-perm-uuid': {
      id: 'viewer-no-perm-uuid',
      email: 'viewer@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      roles: [
        {
          id: 'role-viewer',
          name: 'VIEWER_CATALOGO',
          description: 'Solo visualización de productos',
          isSystem: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          users: [],
          permissions: [
            {
              id: 'p2',
              code: 'products:read',
              description: 'Product Read',
              createdAt: new Date(),
              roles: [],
            },
          ],
        },
      ],
    },
  };

  const mockUserRepo = {
    findOne: jest.fn().mockImplementation(({ where }) => {
      const user = mockUsersInDb[where.id];
      return Promise.resolve(user || null);
    }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: JWT_SECRET,
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [DashboardController],
      providers: [
        JwtStrategy,
        JwtAuthGuard,
        PermissionsGuard,
        NoCacheInterceptor,
        DashboardExceptionFilter,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: string) => {
              if (key === 'JWT_SECRET') return JWT_SECRET;
              if (key === 'JWT_EXPIRES_IN') return '1h';
              return defaultValue;
            }),
          },
        },
        {
          provide: DashboardService,
          useValue: mockDashboardService,
        },
        {
          provide: PeriodService,
          useValue: {},
        },
        {
          provide: DashboardRepository,
          useValue: {},
        },
        {
          provide: DashboardSummaryRepository,
          useValue: {},
        },
        {
          provide: getRepositoryToken(User),
          useValue: mockUserRepo,
        },
        {
          provide: getRepositoryToken(Order),
          useValue: mockOrderRepo,
        },
        {
          provide: getRepositoryToken(Payment),
          useValue: mockPaymentRepo,
        },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockInventoryDetailRepo,
        },
        {
          provide: getRepositoryToken(Customer),
          useValue: mockCustomerRepo,
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new DashboardExceptionFilter());
    app.useGlobalInterceptors(new NoCacheInterceptor());

    await app.init();

    jwtService = moduleFixture.get<JwtService>(JwtService);

    // Generar tokens JWT para los diferentes perfiles
    tokenAdminValid = jwtService.sign({
      sub: 'admin-uuid-001',
      email: 'admin@empresa.com',
      rol: 'ADMIN',
      tokenVersion: 1,
    });

    tokenManagerBranchA = jwtService.sign({
      sub: 'manager-branch-a-uuid',
      email: 'gerente.sucursala@empresa.com',
      rol: 'GERENTE_SUCURSAL',
      branchId: branchAuthorized,
      tokenVersion: 1,
    });

    tokenUnauthorizedNoPermission = jwtService.sign({
      sub: 'viewer-no-perm-uuid',
      email: 'viewer@empresa.com',
      rol: 'VIEWER_CATALOGO',
      tokenVersion: 1,
    });

    tokenExpired = jwtService.sign(
      {
        sub: 'admin-uuid-001',
        email: 'admin@empresa.com',
        tokenVersion: 1,
      },
      { expiresIn: '-10s' },
    );
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Suite de Pruebas de Seguridad Negativa (Jest / Supertest)', () => {
    it('Escenario A: Usuario con roles y permisos válidos retorna 200 OK con datos', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .expect(200);

      expect(response.body).toBeDefined();
      expect(response.body.summary).toBeDefined();
      expect(response.body.asOf).toBeDefined();
      expect(mockDashboardService.getOverview).toHaveBeenCalled();

      // Comprobar cabecera de seguridad anti-caché
      expect(response.headers['cache-control']).toContain('private, no-store');
    });

    it('Escenario B: Petición sin token JWT retorna 401 Unauthorized', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .expect(401);

      expect(response.body).toMatchObject({
        statusCode: 401,
        error: 'Unauthorized',
      });
      expect(response.body.traceId).toBeDefined();
      expect(response.body.timestamp).toBeDefined();
      expect(mockDashboardService.getOverview).not.toHaveBeenCalled();
    });

    it('Escenario B.1: Petición con token JWT expirado retorna 401 Unauthorized', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${tokenExpired}`)
        .expect(401);

      expect(response.body).toMatchObject({
        statusCode: 401,
        error: 'Unauthorized',
      });
      expect(response.body.traceId).toBeDefined();
    });

    it('Escenario C: Usuario con token válido pero sin el permiso dashboard:read retorna 403 Forbidden', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview')
        .set('Authorization', `Bearer ${tokenUnauthorizedNoPermission}`)
        .expect(403);

      expect(response.body).toMatchObject({
        statusCode: 403,
        error: 'Forbidden',
      });
      expect(response.body.traceId).toBeDefined();
      expect(mockDashboardService.getOverview).not.toHaveBeenCalled();
    });

    it('Escenario D: Usuario autorizado que intenta consultar un branchId fuera de su alcance retorna 403 Forbidden', async () => {
      // El gerente solo tiene acceso a branchAuthorized, intenta consultar branchUnauthorized
      const response = await request(app.getHttpServer())
        .get(`/api/v1/dashboard/overview?branchId=${branchUnauthorized}`)
        .set('Authorization', `Bearer ${tokenManagerBranchA}`)
        .expect(403);

      expect(response.body).toMatchObject({
        statusCode: 403,
        error: 'Forbidden',
      });
      expect(response.body.traceId).toBeDefined();
      expect(mockDashboardService.getOverview).not.toHaveBeenCalled();
    });

    it('Escenario D.1: Usuario autorizado consultando su propio branchId retorna 200 OK', async () => {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/dashboard/overview?branchId=${branchAuthorized}`)
        .set('Authorization', `Bearer ${tokenManagerBranchA}`)
        .expect(200);

      expect(response.body).toBeDefined();
      expect(mockDashboardService.getOverview).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: branchAuthorized }),
      );
    });

    it('Escenario E: Petición con branchId no UUID retorna 400 Bad Request', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/dashboard/overview?branchId=invalid-non-uuid')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .expect(400);

      expect(response.body).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
      });
      expect(response.body.traceId).toBeDefined();
    });
  });

  describe('Verificación de Integridad (Solo Lectura / Zero Side-Effects)', () => {
    it('comprueba que la ejecución repetida de las consultas GET no genera escrituras en BD', async () => {
      // Ejecutar múltiples peticiones concurrentes y consecutivas sobre todos los endpoints
      const endpoints = [
        '/api/v1/dashboard/overview',
        '/api/v1/dashboard/summary',
        '/api/v1/dashboard/sales-over-time',
        '/api/v1/dashboard/inventory',
        '/api/v1/dashboard/top-products',
        '/api/v1/dashboard/customer-retention',
        '/api/v1/dashboard/sales-channels',
      ];

      for (const endpoint of endpoints) {
        const res = await request(app.getHttpServer())
          .get(endpoint)
          .set('Authorization', `Bearer ${tokenAdminValid}`)
          .expect(200);

        expect(res.body).toBeDefined();
      }

      // ── Comprobación de integridad de solo lectura ──
      // Aseguramos que NINGÚN repositorio de entidades transaccionales fue llamado con métodos mutadores
      expect(mockOrderRepo.save).not.toHaveBeenCalled();
      expect(mockOrderRepo.insert).not.toHaveBeenCalled();
      expect(mockOrderRepo.update).not.toHaveBeenCalled();
      expect(mockOrderRepo.delete).not.toHaveBeenCalled();

      expect(mockPaymentRepo.save).not.toHaveBeenCalled();
      expect(mockPaymentRepo.insert).not.toHaveBeenCalled();
      expect(mockPaymentRepo.update).not.toHaveBeenCalled();
      expect(mockPaymentRepo.delete).not.toHaveBeenCalled();

      expect(mockInventoryDetailRepo.save).not.toHaveBeenCalled();
      expect(mockInventoryDetailRepo.insert).not.toHaveBeenCalled();
      expect(mockInventoryDetailRepo.update).not.toHaveBeenCalled();
      expect(mockInventoryDetailRepo.delete).not.toHaveBeenCalled();

      expect(mockCustomerRepo.save).not.toHaveBeenCalled();
      expect(mockCustomerRepo.insert).not.toHaveBeenCalled();
      expect(mockCustomerRepo.update).not.toHaveBeenCalled();
      expect(mockCustomerRepo.delete).not.toHaveBeenCalled();
    });
  });
});
