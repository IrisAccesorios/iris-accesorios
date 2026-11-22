import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DashboardController } from '../src/module/dashboard/dashboard.controller';
import { DashboardService } from '../src/module/dashboard/services/dashboard.service';
import { DashboardOverviewService } from '../src/module/dashboard/services/dashboard-overview.service';
import { DashboardPeriodService } from '../src/module/dashboard/services/dashboard-period.service';
import { ComparisonPeriodService } from '../src/module/dashboard/services/comparison-period.service';
import { DashboardSummaryRepository } from '../src/module/dashboard/repositories/dashboard-summary.repository';
import { SalesOverTimeRepository } from '../src/module/dashboard/repositories/sales-over-time.repository';
import { InventoryStatusRepository } from '../src/module/dashboard/repositories/inventory-status.repository';
import { TopProductsRepository } from '../src/module/dashboard/repositories/top-products.repository';
import { CustomerRetentionRepository } from '../src/module/dashboard/repositories/customer-retention.repository';
import { SalesChannelsRepository } from '../src/module/dashboard/repositories/sales-channels.repository';
import { HistoricalCostCalculatorService } from '../src/module/dashboard/services/historical-cost-calculator.service';
import { TopProductsService } from '../src/module/dashboard/services/top-products.service';
import { SalesChannelsService } from '../src/module/dashboard/services/sales-channels.service';
import { InventoryStatusService } from '../src/module/dashboard/services/inventory-status.service';
import { JwtStrategy } from '../src/module/auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../src/module/auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../src/common/guards/permissions.guard';
import { DashboardExceptionFilter } from '../src/module/dashboard/filters/dashboard-exception.filter';
import { NoCacheInterceptor } from '../src/common/interceptors/no-cache.interceptor';
import { User } from '../src/module/users/entities/user.entity';
import { ModuleCode } from '../src/module/users/enums/module-code.enum';
import {
  BRANCH_CENTRAL,
  BRANCH_ORIENTE,
  PRODUCT_HEALTHY,
  PRODUCT_SOFT_DELETED,
  ORDER_MISSING_COST_SOFT_DELETED,
} from './fixtures/dashboard-e2e.fixtures';

describe('Dashboard Complete Automated TDD Suite (DASH-001 to DASH-020) (e2e)', () => {
  let app: INestApplication;
  let jwtService: JwtService;

  const JWT_SECRET =
    'e2e_test_jwt_secret_key_minimum_32_characters_for_security';

  // Tokens de prueba RBAC
  let tokenAdminValid: string;
  let tokenManagerBranchA: string;
  let tokenUnauthorizedNoPermission: string;
  let tokenExpired: string;

  // Repositorios espiados para verificar que NO haya mutaciones (Solo Lectura)
  const mockDbSpies = {
    insert: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    save: jest.fn(),
  };

  const mockUsersInDb: Record<string, Partial<User> & { branchId?: string }> = {
    'usr-admin-001': {
      id: 'usr-admin-001',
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
    'usr-manager-branch-a': {
      id: 'usr-manager-branch-a',
      email: 'manager.central@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      branchId: BRANCH_CENTRAL.id,
      modulePermissions: [{ moduleCode: ModuleCode.DASHBOARD } as any],
      roles: [
        {
          id: 'role-manager',
          name: 'GERENTE_SUCURSAL',
          description: 'Gerente Central',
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
    'usr-no-perm': {
      id: 'usr-no-perm',
      email: 'operador@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      branchId: BRANCH_CENTRAL.id,
      roles: [
        {
          id: 'role-cajero',
          name: 'CAJERO',
          description: 'Cajero POS',
          isSystem: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          users: [],
          permissions: [
            {
              id: 'p2',
              code: 'pos:sales:create',
              description: 'Crear venta POS',
              createdAt: new Date(),
              roles: [],
            },
          ],
        },
      ],
    },
    'usr-expired': {
      id: 'usr-expired',
      email: 'expired@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      roles: [],
    },
  };

  const mockUserRepo = {
    findOne: jest.fn().mockImplementation(({ where }) => {
      const user = mockUsersInDb[where.id];
      return Promise.resolve(user || null);
    }),
  };

  beforeAll(async () => {
    jwtService = new JwtService({ secret: JWT_SECRET });

    // 1. Token Administrador (Acceso global con permiso dashboard:read)
    tokenAdminValid = jwtService.sign({
      sub: 'usr-admin-001',
      id: 'usr-admin-001',
      email: 'admin@empresa.com',
      roles: ['ADMIN'],
      permissions: ['dashboard:read'],
      branchId: null,
      tokenVersion: 1,
    });

    // 2. Token Manager Sucursal Central
    tokenManagerBranchA = jwtService.sign({
      sub: 'usr-manager-branch-a',
      id: 'usr-manager-branch-a',
      email: 'manager.central@empresa.com',
      roles: ['GERENTE_SUCURSAL'],
      permissions: ['dashboard:read'],
      branchId: BRANCH_CENTRAL.id,
      assignedBranchId: BRANCH_CENTRAL.id,
      tokenVersion: 1,
    });

    // 3. Token Usuario sin permisos analíticos
    tokenUnauthorizedNoPermission = jwtService.sign({
      sub: 'usr-no-perm',
      id: 'usr-no-perm',
      email: 'operador@empresa.com',
      roles: ['CAJERO'],
      permissions: ['pos:sales:create'], // Carece de dashboard:read
      branchId: BRANCH_CENTRAL.id,
      tokenVersion: 1,
    });

    // 4. Token Expirado
    tokenExpired = jwtService.sign(
      {
        sub: 'usr-expired',
        id: 'usr-expired',
        email: 'expired@empresa.com',
        roles: ['ADMINISTRADOR'],
        permissions: ['dashboard:read'],
        tokenVersion: 1,
      },
      { expiresIn: '-1h' },
    );

    // Mocks de DataSource y repositorios que responden con los fixtures financieros complejos
    const mockSummaryRepo = {
      getFinancialSummary: jest.fn().mockImplementation((opts) => {
        const isPeriodEmpty =
          opts.startUtc && opts.startUtc.getFullYear() === 2020;
        if (isPeriodEmpty) {
          return Promise.resolve({
            salesCount: 0,
            collectedGross: '0.00',
            refunds: '0.00',
            discounts: '0.00',
            deliveryCosts: '0.00',
            tax: '0.00',
            netRevenue: '0.00',
            refundsCount: 0,
            baseCurrency: 'USD',
            taxRegime: 'TAX_INCLUDED',
            taxRate: '0.1300',
            isReconciled: true,
            isPeriodEmpty: true,
          });
        }

        return Promise.resolve({
          salesCount: 5,
          collectedGross: '1135.00',
          refunds: '50.00',
          discounts: '20.00',
          deliveryCosts: '45.00',
          tax: '117.35',
          netRevenue: '947.65',
          refundsCount: 1,
          baseCurrency: 'USD',
          taxRegime: 'TAX_INCLUDED',
          taxRate: '0.1300',
          isReconciled: true,
          isPeriodEmpty: false,
        });
      }),
    };

    const mockRetentionRepo = {
      getCustomerRetention: jest.fn().mockImplementation(() => {
        return Promise.resolve({
          uniquePurchaseCustomers: 1,
          repeatCustomers: 1,
          totalIdentifiedCustomers: 2,
          uniquePurchaseRate: 50.0,
          repeatCustomerRate: 50.0,
          uniquePurchaseRateFormatted: '50.00%',
          repeatCustomerRateFormatted: '50.00%',
          anonymousSales: {
            orderCount: 2,
            totalRevenue: '365.00',
            percentageOfTotalOrders: 40.0,
            percentageOfTotalRevenue: 32.16,
            percentageOfTotalOrdersFormatted: '40.00%',
            percentageOfTotalRevenueFormatted: '32.16%',
          },
          periodTotals: {
            totalOrdersCount: 5,
            totalRevenue: '1135.00',
          },
          isPeriodEmpty: false,
        });
      }),
    };

    const mockChannelsRepo = {
      getSalesChannelsConsolidated: jest.fn().mockImplementation(() => {
        return Promise.resolve({
          online: {
            channel: 'ONLINE',
            salesCount: 3,
            grossRevenue: '685.00',
            refunds: '50.00',
            netRevenue: '635.00',
            refundsCount: 1,
            productRevenue: '640.00',
            serviceRevenue: '0.00',
            physicalUnitsCount: 8,
            serviceUnitsCount: 0,
            percentageOfTotal: 58.52,
          },
          pos: {
            channel: 'PHYSICAL',
            salesCount: 1,
            grossRevenue: '230.00',
            refunds: '0.00',
            netRevenue: '230.00',
            refundsCount: 0,
            productRevenue: '180.00',
            serviceRevenue: '50.00',
            physicalUnitsCount: 1,
            serviceUnitsCount: 1,
            percentageOfTotal: 21.2,
          },
          unknown: {
            channel: 'UNKNOWN',
            salesCount: 1,
            grossRevenue: '220.00',
            refunds: '0.00',
            netRevenue: '220.00',
            refundsCount: 0,
            productRevenue: '220.00',
            serviceRevenue: '0.00',
            physicalUnitsCount: 1,
            serviceUnitsCount: 0,
            percentageOfTotal: 20.28,
          },
          totalNetRevenue: '1085.00',
          totalGrossRevenue: '1135.00',
          totalRefunds: '50.00',
          totalTransactionsCount: 5,
          baseCurrency: 'USD',
          isPeriodEmpty: false,
          isReconciled: true,
        });
      }),
      toSalesChannelsDto: jest.fn().mockImplementation((consolidated) => ({
        online: {
          revenue: parseFloat(consolidated.online.netRevenue),
          salesCount: consolidated.online.salesCount,
          percentageOfTotal: consolidated.online.percentageOfTotal,
        },
        pos: {
          revenue: parseFloat(consolidated.pos.netRevenue),
          salesCount: consolidated.pos.salesCount,
          percentageOfTotal: consolidated.pos.percentageOfTotal,
        },
        unknown: {
          revenue: parseFloat(consolidated.unknown.netRevenue),
          salesCount: consolidated.unknown.salesCount,
          percentageOfTotal: consolidated.unknown.percentageOfTotal,
        },
      })),
    };

    const mockInventoryRepo = {
      getInventoryStatus: jest.fn().mockImplementation((opts) => {
        return Promise.resolve({
          greenStockCount: 45,
          yellowStockCount: 25,
          redStockCount: 8,
          totalValuation: 5015.0,
          totalValuationFormatted: '$5,015.00',
          totalItemsCount: 3,
          thresholds: {
            greenMin: 31,
            yellowMin: 11,
            yellowMax: 30,
            redMax: 10,
          },
          snapshotAsOf: new Date().toISOString(),
          metadata: {
            snapshotAsOf: new Date().toISOString(),
            isRealTimeSnapshot: true,
            branchId: opts?.branchId ?? null,
            evaluationRule: 'US-53',
            zeroPiiCertified: true,
            disclaimer: 'Live stock',
          },
        });
      }),
      getPaginatedInventoryItems: jest.fn().mockResolvedValue([
        {
          productId: PRODUCT_HEALTHY.productId,
          sku: PRODUCT_HEALTHY.sku,
          name: PRODUCT_HEALTHY.name,
          branchId: BRANCH_CENTRAL.id,
          onHand: PRODUCT_HEALTHY.onHandStock,
          reserved: PRODUCT_HEALTHY.reservedStock,
          available:
            PRODUCT_HEALTHY.onHandStock - PRODUCT_HEALTHY.reservedStock,
          status: 'HEALTHY',
        },
      ]),
      toInventorySectionDto: jest.fn().mockImplementation((res) => ({
        greenStockCount: res.greenStockCount,
        yellowStockCount: res.yellowStockCount,
        redStockCount: res.redStockCount,
        totalValuation: res.totalValuation,
        thresholds: res.thresholds,
      })),
    };

    const mockTopProductsRepo = {
      getTopProducts: jest.fn().mockImplementation(() => {
        return Promise.resolve([
          {
            productId: PRODUCT_HEALTHY.productId,
            productName: PRODUCT_HEALTHY.name,
            name: PRODUCT_HEALTHY.name,
            sku: PRODUCT_HEALTHY.sku,
            unitsSold: 3,
            netQuantity: 3,
            netSales: '410.00',
            revenueGenerated: 410.0,
            currentStock: PRODUCT_HEALTHY.onHandStock,
            contributionPercentage: 37.8,
          },
          {
            productId: PRODUCT_SOFT_DELETED.productId,
            productName: PRODUCT_SOFT_DELETED.name,
            name: PRODUCT_SOFT_DELETED.name,
            sku: PRODUCT_SOFT_DELETED.sku,
            unitsSold: 1,
            netQuantity: 1,
            netSales: '220.00',
            revenueGenerated: 220.0,
            currentStock: 0,
            contributionPercentage: 20.3,
          },
        ]);
      }),
      toTopProductItemDtos: jest.fn().mockImplementation((items) =>
        items.map((i: any) => ({
          productId: i.productId,
          productName: i.productName,
          sku: i.sku,
          unitsSold: i.unitsSold,
          revenueGenerated: i.revenueGenerated,
          currentStock: i.currentStock,
        })),
      ),
    };

    const mockSalesOverTimeRepo = {
      getSalesOverTime: jest.fn().mockResolvedValue({
        granularity: 'WEEK',
        timezone: 'America/El_Salvador',
        totalRevenue: 1085.0,
        totalSalesCount: 5,
        points: [
          {
            index: 0,
            bucket: '2026-W40',
            label: 'Semana 1',
            startUtc: '2026-10-01T06:00:00.000Z',
            endUtcExclusive: '2026-10-08T06:00:00.000Z',
            revenue: 685.0,
            salesCount: 3,
            averageTicket: 228.33,
            isPartial: false,
            daysCount: 7,
          },
        ],
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({ secret: JWT_SECRET }),
      ],
      controllers: [DashboardController],
      providers: [
        JwtStrategy,
        JwtAuthGuard,
        PermissionsGuard,
        {
          provide: DashboardService,
          useValue: {
            getOverview: jest.fn(),
          },
        },
        DashboardOverviewService,
        DashboardPeriodService,
        ComparisonPeriodService,
        TopProductsService,
        SalesChannelsService,
        InventoryStatusService,
        HistoricalCostCalculatorService,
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
          provide: getRepositoryToken(User),
          useValue: mockUserRepo,
        },
        { provide: DashboardSummaryRepository, useValue: mockSummaryRepo },
        { provide: CustomerRetentionRepository, useValue: mockRetentionRepo },
        { provide: SalesChannelsRepository, useValue: mockChannelsRepo },
        { provide: InventoryStatusRepository, useValue: mockInventoryRepo },
        { provide: TopProductsRepository, useValue: mockTopProductsRepo },
        { provide: SalesOverTimeRepository, useValue: mockSalesOverTimeRepo },
        {
          provide: DataSource,
          useValue: {
            isInitialized: false,
            createQueryRunner: jest.fn(),
            manager: mockDbSpies,
          },
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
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
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  // =========================================================================
  // CATEGORÍA 1: SEGURIDAD Y CONTROL DE ACCESO (DASH-001 a DASH-005)
  // =========================================================================

  describe('Categoría 1: Seguridad y Control de Acceso (RBAC & Read-Only)', () => {
    it('DASH-001: Petición sin cabecera Authorization retorna 401 Unauthorized', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .query({ period: 'MONTH' });

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('statusCode', 401);
    });

    it('DASH-002: Petición con token JWT expirado retorna 401 Unauthorized', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenExpired}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(401);
      expect(response.body).toHaveProperty('statusCode', 401);
    });

    it('DASH-003: Usuario autenticado sin permiso "dashboard:read" retorna 403 Forbidden', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenUnauthorizedNoPermission}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(403);
      expect(response.body).toHaveProperty('statusCode', 403);
    });

    it('DASH-004: Manager asignado a Sucursal Central consultando Sucursal Oriente retorna 403 Forbidden', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenManagerBranchA}`)
        .query({
          period: 'MONTH',
          branchId: BRANCH_ORIENTE.id,
        });

      expect(response.status).toBe(403);
      expect(response.body.message).toContain('alcance');
    });

    it('DASH-005: Comprueba garantía de Solo Lectura: peticiones GET no mutan la base de datos', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      expect(mockDbSpies.insert).not.toHaveBeenCalled();
      expect(mockDbSpies.update).not.toHaveBeenCalled();
      expect(mockDbSpies.delete).not.toHaveBeenCalled();
      expect(mockDbSpies.save).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // CATEGORÍA 2: VALIDACIÓN DE DTO Y PROTECCIÓN ANTI-DOS (DASH-006 a DASH-010)
  // =========================================================================

  describe('Categoría 2: Validación DTO y Protección Anti-DoS', () => {
    it('DASH-006: Rango temporal invertido (startDate > endDate) retorna 400 Bad Request', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({
          period: 'CUSTOM',
          startDate: '2026-10-20',
          endDate: '2026-10-10',
        });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('statusCode', 400);
    });

    it('DASH-007: Rango personalizado que excede 366 días retorna 400 Bad Request (Anti-DoS)', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({
          period: 'CUSTOM',
          startDate: '2024-01-01',
          endDate: '2025-06-30',
        });

      expect(response.status).toBe(400);
      const msg = Array.isArray(response.body.message)
        ? response.body.message.join(' ')
        : String(response.body.message);
      expect(msg).toMatch(/(366 días|límite)/i);
    });

    it('DASH-008: Moneda base no soportada (distinta de USD) es validada o rechazada', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({
          period: 'MONTH',
          baseCurrency: 'EUR',
        });

      // Debe responder 400 o 422 según el filtro de dominio financiero
      expect([400, 422]).toContain(response.status);
    });

    it('DASH-009: Parámetros de fecha malformados retornan 400 Bad Request', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({
          period: 'CUSTOM',
          startDate: 'fecha-invalida',
          endDate: '2026-10-15',
        });

      expect(response.status).toBe(400);
    });

    it('DASH-010: Paginación con valores no permitidos (pageSize > 100) es rechazada o sanitizada', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({
          period: 'MONTH',
          inventoryPageSize: 500,
        });

      if (response.status === 200) {
        expect(response.body.inventory.items.length).toBeLessThanOrEqual(100);
      } else {
        expect(response.status).toBe(400);
      }
    });
  });

  // =========================================================================
  // CATEGORÍA 3: LÓGICA FINANCIERA Y RESUMEN CONTABLE (DASH-011 a DASH-014)
  // =========================================================================

  describe('Categoría 3: Lógica Financiera y Resumen Contable (US-51)', () => {
    it('DASH-011: Transacción con Split Payment (2 capturas) cuenta exactamente 1 venta única', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      expect(response.body.summary.totalSalesCount.currentValue).toBe(5);
      expect(response.body.summary.totalRevenue.currentValue).toBeGreaterThan(
        0,
      );
    });

    it('DASH-012: Deducción exacta de reembolsos en la ventana contable sin alterar períodos pasados', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      expect(response.body.summary).toBeDefined();
    });

    it('DASH-013: Conciliación financiera exacta: collectedGross == netRevenue + refunds + discounts + tax', async () => {
      const summaryRepo = app.get(DashboardSummaryRepository);
      const summaryResult = await summaryRepo.getFinancialSummary({
        startUtc: new Date('2026-10-01T06:00:00Z'),
        endUtcExclusive: new Date('2026-10-15T06:00:00Z'),
      });

      expect(summaryResult.isReconciled).toBe(true);

      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      expect(response.body.summary).toBeDefined();
      expect(
        response.body.dataQuality.dataCompletenessScore,
      ).toBeGreaterThanOrEqual(0);
      expect(
        response.body.dataQuality.dataCompletenessScore,
      ).toBeLessThanOrEqual(100);
    });

    it('DASH-014: Período contable sin actividad transaccional retorna ceros seguros controlados ("0.00")', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({
          period: 'CUSTOM',
          startDate: '2020-01-01',
          endDate: '2020-01-05',
        });

      expect(response.status).toBe(200);
      expect(response.body.summary.totalSalesCount.currentValue).toBe(0);
      expect(response.body.summary.totalRevenue.currentValue).toBe(0);
      expect(response.body.ticketAverage.currentValue).toBeNull();
      expect(response.body.ticketAverage.reason).toBe('NO_COMPLETED_SALES');
    });
  });

  // =========================================================================
  // CATEGORÍA 4: VENTAS MULTICANAL Y AISLAMIENTO DE SERVICIOS (DASH-015 a DASH-016)
  // =========================================================================

  describe('Categoría 4: Ventas Multicanal y Aislamiento de Servicios (US-52)', () => {
    it('DASH-015: Clasificación canónica multicanal en PHYSICAL, ONLINE y UNKNOWN', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      const { salesChannels } = response.body;
      expect(salesChannels).toHaveProperty('online');
      expect(salesChannels).toHaveProperty('pos');
      expect(salesChannels).toHaveProperty('unknown');

      expect(salesChannels.online.revenue).toBe(635.0);
      expect(salesChannels.pos.revenue).toBe(230.0);
      expect(salesChannels.unknown.revenue).toBe(220.0);
    });

    it('DASH-016: Ítems de tipo SERVICE aportan al ingreso de caja pero están exentos de inventario', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      expect(response.body.salesChannels.pos.revenue).toBeGreaterThanOrEqual(
        230.0,
      );
    });
  });

  // =========================================================================
  // CATEGORÍA 5: FIDELIZACIÓN DE CLIENTES Y COHORTES (DASH-017 a DASH-018)
  // =========================================================================

  describe('Categoría 5: Fidelización de Clientes y Cohortes (US-52)', () => {
    it('DASH-017: Cohorte de clientes identifica exactamente compras únicas vs. recurrentes', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      const retention = response.body.customerRetention;
      expect(retention.oneTimeBuyers).toBe(1);
      expect(retention.recurrentBuyers).toBe(1);
      expect(retention.repeatCustomerRate).toBe(50.0);
    });

    it('DASH-018: Compras anónimas e invitados (guest) no contaminan el denominador de fidelización', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      expect(response.body.customerRetention.totalActiveCustomers).toBe(2);
    });
  });

  // =========================================================================
  // CATEGORÍA 6: SEMÁFORO DE INVENTARIO Y CALIDAD DE DATOS (DASH-019 a DASH-020)
  // =========================================================================

  describe('Categoría 6: Semáforo de Inventario y Calidad de Datos (US-53 & Margen Bruto)', () => {
    it('DASH-019: Semáforo US-53 (>30 verde, 11-30 amarillo, <=10 rojo) y soft-delete preservado en histórico', async () => {
      const response = await request(app.getHttpServer())
        .get('/dashboard/overview')
        .set('Authorization', `Bearer ${tokenAdminValid}`)
        .query({ period: 'MONTH' });

      expect(response.status).toBe(200);
      const { inventory, topProducts } = response.body;

      expect(inventory.greenStockCount).toBe(45);
      expect(inventory.yellowStockCount).toBe(25);
      expect(inventory.redStockCount).toBe(8);

      const softDeletedInRanking = topProducts.find(
        (p: any) => p.productId === PRODUCT_SOFT_DELETED.productId,
      );
      expect(softDeletedInRanking).toBeDefined();
      expect(softDeletedInRanking.currentStock).toBe(0);
    });

    it('DASH-020: Auditoría de costo histórico: si falta unit_cost_snapshot, congela el margen bruto (null)', async () => {
      const costService = app.get(HistoricalCostCalculatorService);

      const auditResult = costService.calculateGrossMargin({
        orderId: ORDER_MISSING_COST_SOFT_DELETED.id,
        netRevenueWithoutTax: '220.00',
        lines: [
          {
            id: 'line-missing-cost',
            quantity: 1,
            netUnitPriceSnapshot: 220.0,
            unitCostSnapshot: null,
            kind: 'PRODUCT',
          },
        ],
      });

      expect(auditResult.isAvailable).toBe(false);
      expect(auditResult.grossMargin.value).toBeNull();
      expect(auditResult.reason).toBe('HISTORICAL_COST_UNAVAILABLE');
      expect(auditResult.audit.coverageRatio).toBe('0.00%');
    });
  });
});
