import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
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
import {
  BRANCH_CENTRAL,
  PRODUCT_HEALTHY,
  PRODUCT_SOFT_DELETED,
} from './fixtures/dashboard-e2e.fixtures';

export interface BenchmarkMetrics {
  endpoint: string;
  targetSlaMs: number;
  totalRequests: number;
  concurrency: number;
  successCount: number;
  errorCount: number;
  minMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  avgMs: number;
  rps: number;
  slaCompliant: boolean;
}

describe('Dashboard Performance Benchmarking & p95 SLA Verification (Load Test)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let adminToken: string;

  const JWT_SECRET = 'benchmark_suite_jwt_secret_key_minimum_32_characters';

  const mockUsersInDb: Record<string, Partial<User> & { branchId?: string }> = {
    'usr-benchmark-admin': {
      id: 'usr-benchmark-admin',
      email: 'sre-admin@empresa.com',
      isActive: true,
      isBlocked: false,
      lockedUntil: null,
      tokenVersion: 1,
      roles: [
        {
          id: 'role-admin',
          name: 'ADMIN',
          description: 'SRE Administrator',
          isSystem: true,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          users: [],
          permissions: [
            {
              id: 'p1',
              code: 'dashboard:read',
              description: 'Dashboard Read Access',
              createdAt: new Date(),
              roles: [],
            },
          ],
        },
      ],
    },
  };

  const mockSummaryRepo = {
    getFinancialSummary: jest.fn().mockImplementation(() =>
      Promise.resolve({
        salesCount: 154,
        collectedGross: '48250.00',
        refunds: '650.00',
        discounts: '1200.00',
        deliveryCosts: '850.00',
        tax: '5567.26',
        netRevenue: '40832.74',
        refundsCount: 3,
        baseCurrency: 'USD',
        taxRegime: 'TAX_INCLUDED',
        taxRate: '0.1300',
        isReconciled: true,
        isPeriodEmpty: false,
      }),
    ),
  };

  const mockSalesOverTimeRepo = {
    getSalesOverTime: jest.fn().mockImplementation(() =>
      Promise.resolve({
        granularity: 'WEEK',
        timezone: 'America/El_Salvador',
        totalRevenue: 40832.74,
        totalSalesCount: 154,
        points: [
          {
            index: 0,
            bucket: '2026-W40',
            label: 'Semana 1',
            startUtc: '2026-10-01T06:00:00.000Z',
            endUtcExclusive: '2026-10-08T06:00:00.000Z',
            revenue: 20000.0,
            salesCount: 75,
            averageTicket: 266.67,
            isPartial: false,
            daysCount: 7,
          },
          {
            index: 1,
            bucket: '2026-W41',
            label: 'Semana 2',
            startUtc: '2026-10-08T06:00:00.000Z',
            endUtcExclusive: '2026-10-15T06:00:00.000Z',
            revenue: 20832.74,
            salesCount: 79,
            averageTicket: 263.71,
            isPartial: false,
            daysCount: 7,
          },
        ],
      }),
    ),
  };

  const mockInventoryRepo = {
    getInventoryStatus: jest.fn().mockImplementation(() =>
      Promise.resolve({
        totalItemsCount: 3,
        redStockCount: 1,
        yellowStockCount: 1,
        greenStockCount: 1,
        criticalThreshold: 10,
        warningThreshold: 30,
        criticalCount: 1,
        warningCount: 1,
        healthyCount: 1,
        totalSkusCount: 3,
        outOfStockCount: 0,
        totalStockUnits: 97,
        totalInventoryValue: '6850.00',
        inventoryHealthScore: 66.67,
        isInventoryEmpty: false,
      }),
    ),
    getPaginatedInventoryItems: jest.fn().mockImplementation(() =>
      Promise.resolve([
        {
          productId: PRODUCT_HEALTHY.productId,
          detailId: 'det-1',
          name: PRODUCT_HEALTHY.name,
          sku: PRODUCT_HEALTHY.sku,
          onHandStock: PRODUCT_HEALTHY.onHandStock,
          reservedStock: 0,
          availableStock: PRODUCT_HEALTHY.onHandStock,
          minStock: PRODUCT_HEALTHY.minStock,
          unitCost: PRODUCT_HEALTHY.unitCost,
          inventoryStatus: 'HEALTHY',
          trafficLight: 'HEALTHY',
          stockStatus: 'HEALTHY',
          branchId: BRANCH_CENTRAL.id,
          turnoverRate: '14.0',
          daysOfSupply: '30.0',
        },
      ]),
    ),
    getInventorySummary: jest.fn().mockImplementation(() =>
      Promise.resolve({
        criticalThreshold: 10,
        warningThreshold: 30,
        criticalCount: 1,
        warningCount: 1,
        healthyCount: 1,
        totalSkusCount: 3,
        outOfStockCount: 0,
        totalStockUnits: 97,
        totalInventoryValue: '6850.00',
        inventoryHealthScore: 66.67,
        isInventoryEmpty: false,
      }),
    ),
    getInventoryTable: jest.fn().mockImplementation(() =>
      Promise.resolve({
        items: [
          {
            productId: PRODUCT_HEALTHY.productId,
            name: PRODUCT_HEALTHY.name,
            sku: PRODUCT_HEALTHY.sku,
            currentStock: PRODUCT_HEALTHY.onHandStock,
            availableStock: PRODUCT_HEALTHY.onHandStock,
            reservedStock: 0,
            minStock: PRODUCT_HEALTHY.minStock,
            status: 'HEALTHY',
            stockStatus: 'HEALTHY',
            stockLevel: 'HEALTHY',
            unitCost: PRODUCT_HEALTHY.unitCost,
            totalValue: '3600.00',
            branchId: BRANCH_CENTRAL.id,
            isDeleted: false,
            deletedAt: null,
          },
        ],
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      }),
    ),
  };

  const mockRetentionRepo = {
    getCustomerRetention: jest.fn().mockImplementation(() =>
      Promise.resolve({
        uniquePurchaseCustomers: 85,
        repeatCustomers: 69,
        totalIdentifiedCustomers: 154,
        uniquePurchaseRate: 55.19,
        repeatCustomerRate: 44.81,
        uniquePurchaseRateFormatted: '55.19%',
        repeatCustomerRateFormatted: '44.81%',
        anonymousSales: {
          orderCount: 18,
          totalRevenue: '4250.00',
          percentageOfTotalOrders: 10.47,
          percentageOfTotalRevenue: 8.81,
          percentageOfTotalOrdersFormatted: '10.47%',
          percentageOfTotalRevenueFormatted: '8.81%',
        },
        periodTotals: {
          totalOrdersCount: 172,
          totalRevenue: '48250.00',
        },
        isPeriodEmpty: false,
      }),
    ),
  };

  const mockChannelsRepo = {
    getSalesChannelsConsolidated: jest.fn().mockImplementation(() =>
      Promise.resolve({
        totalNetRevenue: '40832.74',
        totalGrossRevenue: '48250.00',
        totalRefunds: '650.00',
        totalTransactionsCount: 154,
        isPeriodEmpty: false,
        online: {
          channel: 'ONLINE',
          salesCount: 95,
          grossRevenue: '29500.00',
          refunds: '350.00',
          netRevenue: '25100.00',
          refundsCount: 2,
          productRevenue: '25100.00',
          serviceRevenue: '0.00',
          percentageOfTotal: 61.47,
        },
        pos: {
          channel: 'POS',
          salesCount: 59,
          grossRevenue: '18750.00',
          refunds: '300.00',
          netRevenue: '15732.74',
          refundsCount: 1,
          productRevenue: '14232.74',
          serviceRevenue: '1500.00',
          percentageOfTotal: 38.53,
        },
        unknown: {
          channel: 'UNKNOWN',
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          percentageOfTotal: 0.0,
        },
      }),
    ),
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
        revenue: parseFloat(consolidated.unknown?.netRevenue || '0'),
        salesCount: consolidated.unknown?.salesCount || 0,
        percentageOfTotal: consolidated.unknown?.percentageOfTotal || 0,
      },
    })),
  };

  const mockTopProductsRepo = {
    getTopProducts: jest.fn().mockImplementation(() =>
      Promise.resolve([
        {
          productId: PRODUCT_HEALTHY.productId,
          productName: PRODUCT_HEALTHY.name,
          name: PRODUCT_HEALTHY.name,
          sku: PRODUCT_HEALTHY.sku,
          unitsSold: 45,
          netQuantity: 45,
          netSales: '6525.00',
          revenueGenerated: 6525.0,
          currentStock: PRODUCT_HEALTHY.onHandStock,
          contributionPercentage: 15.98,
        },
        {
          productId: PRODUCT_SOFT_DELETED.productId,
          productName: PRODUCT_SOFT_DELETED.name,
          name: PRODUCT_SOFT_DELETED.name,
          sku: PRODUCT_SOFT_DELETED.sku,
          unitsSold: 30,
          netQuantity: 30,
          netSales: '4800.00',
          revenueGenerated: 4800.0,
          currentStock: 0,
          contributionPercentage: 11.75,
        },
      ]),
    ),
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

  beforeAll(async () => {
    const mockRetentionPayload = {
      uniquePurchaseCustomers: 85,
      repeatCustomers: 69,
      totalIdentifiedCustomers: 154,
      uniquePurchaseRate: 55.19,
      repeatCustomerRate: 44.81,
      uniquePurchaseRateFormatted: '55.19%',
      repeatCustomerRateFormatted: '44.81%',
      anonymousSales: {
        orderCount: 18,
        totalRevenue: '4250.00',
        percentageOfTotalOrders: 10.47,
        percentageOfTotalRevenue: 8.81,
        percentageOfTotalOrdersFormatted: '10.47%',
        percentageOfTotalRevenueFormatted: '8.81%',
      },
      periodTotals: {
        totalOrdersCount: 172,
        totalRevenue: '48250.00',
      },
      isPeriodEmpty: false,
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
            getCustomerRetention: jest
              .fn()
              .mockResolvedValue(mockRetentionPayload),
            getCustomerRetentionMetrics: jest
              .fn()
              .mockResolvedValue(mockRetentionPayload),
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
          useValue: {
            findOne: jest.fn().mockImplementation(({ where: { id } }: any) => {
              const user = mockUsersInDb[id];
              return Promise.resolve(user ? { ...user } : null);
            }),
          },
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
            manager: {
              insert: jest.fn(),
              update: jest.fn(),
              delete: jest.fn(),
              save: jest.fn(),
            },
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

    jwtService = moduleFixture.get<JwtService>(JwtService);
    adminToken = jwtService.sign({
      sub: 'usr-benchmark-admin',
      userId: 'usr-benchmark-admin',
      email: 'sre-admin@empresa.com',
      roles: ['ADMIN'],
      tokenVersion: 1,
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function runLoadBenchmark(params: {
    endpoint: string;
    targetSlaMs: number;
    totalRequests: number;
    concurrency: number;
    queryParams?: Record<string, string>;
  }): Promise<BenchmarkMetrics> {
    const { endpoint, targetSlaMs, totalRequests, concurrency, queryParams } =
      params;
    const latenciesMs: number[] = [];
    let successCount = 0;
    let errorCount = 0;

    // Warmup
    for (let w = 0; w < 5; w++) {
      await request(app.getHttpServer())
        .get(endpoint)
        .set('Authorization', `Bearer ${adminToken}`)
        .query(queryParams || {});
    }

    const overallStartNs = process.hrtime.bigint();
    let remainingRequests = totalRequests;

    const worker = async () => {
      while (remainingRequests > 0) {
        remainingRequests--;
        const reqStart = process.hrtime.bigint();
        try {
          const res = await request(app.getHttpServer())
            .get(endpoint)
            .set('Authorization', `Bearer ${adminToken}`)
            .query(queryParams || {});

          const reqEnd = process.hrtime.bigint();
          const latencyMs = Number(reqEnd - reqStart) / 1_000_000;
          latenciesMs.push(latencyMs);

          if (res.status === 200) {
            successCount++;
          } else {
            errorCount++;
          }
        } catch {
          errorCount++;
        }
      }
    };

    const workers = Array.from({ length: concurrency }, () => worker());
    await Promise.all(workers);

    const overallEndNs = process.hrtime.bigint();
    const totalDurationSec =
      Number(overallEndNs - overallStartNs) / 1_000_000_000;

    latenciesMs.sort((a, b) => a - b);

    const getPercentile = (pct: number): number => {
      if (latenciesMs.length === 0) return 0;
      const index = Math.ceil((pct / 100) * latenciesMs.length) - 1;
      return Math.round(latenciesMs[Math.max(0, index)] * 100) / 100;
    };

    const minMs = Math.round((latenciesMs[0] || 0) * 100) / 100;
    const maxMs =
      Math.round((latenciesMs[latenciesMs.length - 1] || 0) * 100) / 100;
    const p50Ms = getPercentile(50);
    const p90Ms = getPercentile(90);
    const p95Ms = getPercentile(95);
    const p99Ms = getPercentile(99);
    const sumMs = latenciesMs.reduce((acc, curr) => acc + curr, 0);
    const avgMs = Math.round((sumMs / (latenciesMs.length || 1)) * 100) / 100;
    const rps =
      Math.round((latenciesMs.length / (totalDurationSec || 1)) * 10) / 10;
    const slaCompliant = p95Ms <= targetSlaMs;

    return {
      endpoint,
      targetSlaMs,
      totalRequests,
      concurrency,
      successCount,
      errorCount,
      minMs,
      p50Ms,
      p90Ms,
      p95Ms,
      p99Ms,
      maxMs,
      avgMs,
      rps,
      slaCompliant,
    };
  }

  const benchmarkResults: BenchmarkMetrics[] = [];

  it('BENCH-001: Benchmark de Carga Endpoint /dashboard/overview (SLA p95 <= 1200ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/overview',
      targetSlaMs: 1200,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { period: 'MONTH' },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(1200);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  it('BENCH-002: Benchmark de Carga Endpoint /dashboard/summary (SLA p95 <= 600ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/summary',
      targetSlaMs: 600,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { period: 'MONTH' },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(600);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  it('BENCH-003: Benchmark de Carga Endpoint /dashboard/sales-over-time (SLA p95 <= 600ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/sales-over-time',
      targetSlaMs: 600,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { period: 'MONTH', granularity: 'DAY' },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(600);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  it('BENCH-004: Benchmark de Carga Endpoint /dashboard/inventory (SLA p95 <= 600ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/inventory',
      targetSlaMs: 600,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { branchId: BRANCH_CENTRAL.id },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(600);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  it('BENCH-005: Benchmark de Carga Endpoint /dashboard/top-products (SLA p95 <= 600ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/top-products',
      targetSlaMs: 600,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { period: 'MONTH', limit: '5' },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(600);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  it('BENCH-006: Benchmark de Carga Endpoint /dashboard/customer-retention (SLA p95 <= 600ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/customer-retention',
      targetSlaMs: 600,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { period: 'MONTH' },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(600);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  it('BENCH-007: Benchmark de Carga Endpoint /dashboard/sales-channels (SLA p95 <= 600ms)', async () => {
    const result = await runLoadBenchmark({
      endpoint: '/dashboard/sales-channels',
      targetSlaMs: 600,
      totalRequests: 100,
      concurrency: 15,
      queryParams: { period: 'MONTH' },
    });

    benchmarkResults.push(result);

    expect(result.errorCount).toBe(0);
    expect(result.successCount).toBe(100);
    expect(result.p95Ms).toBeLessThanOrEqual(600);
    expect(result.slaCompliant).toBe(true);
  }, 30000);

  afterAll(() => {
    console.log(
      '\n==================================================================================================',
    );
    console.log(
      '                          DASHBOARD SRE BENCHMARK RESULTS (p95 SLA)                               ',
    );
    console.log(
      '==================================================================================================',
    );
    console.table(
      benchmarkResults.map((r) => ({
        Endpoint: r.endpoint,
        'Target p95': `<= ${r.targetSlaMs} ms`,
        'Reqs / Conc': `${r.totalRequests} / ${r.concurrency}`,
        'p50 (Med)': `${r.p50Ms} ms`,
        p90: `${r.p90Ms} ms`,
        'p95 (SLA)': `${r.p95Ms} ms`,
        p99: `${r.p99Ms} ms`,
        Avg: `${r.avgMs} ms`,
        RPS: r.rps,
        SLA: r.slaCompliant ? 'PASS (Compliant)' : 'FAIL',
      })),
    );
    console.log(
      '==================================================================================================\n',
    );
  });
});
