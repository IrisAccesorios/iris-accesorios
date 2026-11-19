import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { DashboardController, AuthenticatedUser } from './dashboard.controller';
import { DashboardService } from './services/dashboard.service';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto';
import { DashboardPeriodEnum } from './enums/dashboard.enums';
import {
  DashboardOverviewResponseDto,
  InventorySectionDto,
  CustomerRetentionDto,
} from './dto/dashboard-response.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';

describe('DashboardController Security & Branch Scoping', () => {
  let controller: DashboardController;
  let service: DashboardService;

  const mockOverviewResponse: Partial<DashboardOverviewResponseDto> = {
    asOf: '2026-10-14T12:00:00.000Z',
    summary: {
      totalRevenue: {
        currentValue: 15000,
        previousValue: 12000,
        absoluteChange: 3000,
        changePercentage: 25,
        formattedChange: '+25.00%',
        trend: 'UP',
        isAvailable: true,
      },
      totalSalesCount: {
        currentValue: 150,
        previousValue: 120,
        absoluteChange: 30,
        changePercentage: 25,
        formattedChange: '+25.00%',
        trend: 'UP',
        isAvailable: true,
      },
      grossProfit: {
        currentValue: null,
        previousValue: null,
        changePercentage: null,
        trend: 'UNKNOWN',
        isAvailable: false,
        reason: 'HISTORICAL_COST_SNAPSHOT_UNAVAILABLE',
      },
    },
    ticketAverage: {
      currentValue: 100,
      previousValue: 100,
      changePercentage: 0,
      trend: 'FLAT',
      isAvailable: true,
    },
    salesOverTime: [],
    topProducts: [],
    customerRetention: {
      oneTimeBuyers: 80,
      recurrentBuyers: 45,
      repeatCustomerRate: 36.0,
      totalActiveCustomers: 125,
    },
    salesChannels: {
      online: { revenue: 15000, salesCount: 150, percentageOfTotal: 100 },
      pos: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
      unknown: { revenue: 0, salesCount: 0, percentageOfTotal: 0 },
    },
    dataQuality: {
      hasMissingCostSnapshots: true,
      unclassifiedOrdersCount: 0,
      guestOrdersCount: 12,
      registeredOrdersCount: 138,
    },
  };

  const mockInventoryResponse: InventorySectionDto = {
    greenStockCount: 50,
    yellowStockCount: 15,
    redStockCount: 5,
    totalValuation: 25000.5,
    thresholds: {
      greenMin: 31,
      yellowMin: 11,
      yellowMax: 30,
      redMax: 10,
    },
  };

  const mockRetentionResponse: CustomerRetentionDto = {
    oneTimeBuyers: 80,
    recurrentBuyers: 45,
    repeatCustomerRate: 36.0,
    totalActiveCustomers: 125,
  };

  const mockDashboardService = {
    getOverview: jest.fn().mockResolvedValue(mockOverviewResponse),
    getInventoryMetrics: jest.fn().mockResolvedValue(mockInventoryResponse),
    getCustomerRetentionMetrics: jest
      .fn()
      .mockResolvedValue(mockRetentionResponse),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        {
          provide: DashboardService,
          useValue: mockDashboardService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<DashboardController>(DashboardController);
    service = module.get<DashboardService>(DashboardService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
    expect(service).toBeDefined();
  });

  describe('1. Alcance Global para Administradores (ADMIN / SUPERADMIN)', () => {
    const adminUser: AuthenticatedUser = {
      userId: 'admin-uuid-001',
      id: 'admin-uuid-001',
      email: 'admin@empresa.com',
      roles: ['ADMIN'],
      rol: 'ADMIN',
      permissions: ['dashboard:read'],
    };

    it('debe permitir a un ADMIN consultar métricas globales sin branchId', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      const result = await controller.getOverview(query, adminUser);

      expect(result).toEqual(mockOverviewResponse);
      expect(query.branchId).toBeUndefined();
      expect(service.getOverview).toHaveBeenCalledWith(query);
    });

    it('debe permitir a un ADMIN filtrar por cualquier sucursal específica', async () => {
      const targetBranchId = '11111111-2222-3333-4444-555555555555';
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        branchId: targetBranchId,
      };

      const result = await controller.getOverview(query, adminUser);

      expect(result).toEqual(mockOverviewResponse);
      expect(query.branchId).toBe(targetBranchId);
      expect(service.getOverview).toHaveBeenCalledWith(query);
    });

    it('debe permitir a un SUPERADMIN consultar métricas sin restricciones', async () => {
      const superAdmin: AuthenticatedUser = {
        userId: 'super-uuid-001',
        email: 'superadmin@empresa.com',
        roles: ['SUPERADMIN'],
        rol: 'SUPERADMIN',
      };
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.TODAY,
      };

      const result = await controller.getOverview(query, superAdmin);

      expect(result).toEqual(mockOverviewResponse);
      expect(service.getOverview).toHaveBeenCalledWith(query);
    });
  });

  describe('2. Aislamiento y Scopes por Sucursal para Roles Operativos', () => {
    const branchA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const branchB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    const branchManagerUser: AuthenticatedUser = {
      userId: 'manager-uuid-001',
      id: 'manager-uuid-001',
      email: 'gerente.sucursal.a@empresa.com',
      roles: ['GERENTE_SUCURSAL'],
      rol: 'GERENTE_SUCURSAL',
      permissions: ['dashboard:read'],
      branchId: branchA,
    };

    it('debe permitir al usuario consultar su sucursal autorizada', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        branchId: branchA,
      };

      const result = await controller.getOverview(query, branchManagerUser);

      expect(result).toEqual(mockOverviewResponse);
      expect(service.getOverview).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: branchA }),
      );
    });

    it('debe lanzar HTTP 403 Forbidden si el usuario intenta consultar una sucursal fuera de su alcance', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
        branchId: branchB, // Intenta espiar sucursal B
      };

      await expect(
        controller.getOverview(query, branchManagerUser),
      ).rejects.toThrow(ForbiddenException);

      expect(service.getOverview).not.toHaveBeenCalled();
    });

    it('debe inyectar automáticamente la sucursal asignada si el usuario no envía branchId (Aislamiento en BD)', async () => {
      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      const result = await controller.getOverview(query, branchManagerUser);

      expect(result).toEqual(mockOverviewResponse);
      // Comprobar que se aplicó el aislamiento forzoso a nivel de backend:
      expect(query.branchId).toBe(branchA);
      expect(service.getOverview).toHaveBeenCalledWith(
        expect.objectContaining({ branchId: branchA }),
      );
    });

    it('debe admitir usuarios con múltiples sucursales en branchIds', async () => {
      const multiBranchUser: AuthenticatedUser = {
        userId: 'supervisor-uuid-001',
        email: 'supervisor@empresa.com',
        roles: ['SUPERVISOR_REGIONAL'],
        permissions: ['dashboard:read'],
        branchIds: [branchA, branchB],
      };

      const queryA: GetDashboardQueryDto = { branchId: branchA };
      await expect(
        controller.getOverview(queryA, multiBranchUser),
      ).resolves.toBeDefined();

      const queryB: GetDashboardQueryDto = { branchId: branchB };
      await expect(
        controller.getOverview(queryB, multiBranchUser),
      ).resolves.toBeDefined();

      const branchC = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
      const queryC: GetDashboardQueryDto = { branchId: branchC };
      await expect(
        controller.getOverview(queryC, multiBranchUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe lanzar HTTP 403 Forbidden a usuarios no-admin sin sucursal asignada', async () => {
      const unassignedUser: AuthenticatedUser = {
        userId: 'unassigned-user-001',
        email: 'sin_sucursal@empresa.com',
        roles: ['EMPLEADO'],
        rol: 'EMPLEADO',
        permissions: ['dashboard:read'],
        branchId: null,
      };

      const query: GetDashboardQueryDto = {
        period: DashboardPeriodEnum.MONTH,
      };

      await expect(
        controller.getOverview(query, unassignedUser),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('3. Protección Colectiva de Todos los Endpoints REST', () => {
    const branchA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const branchB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    const branchUser: AuthenticatedUser = {
      userId: 'user-001',
      roles: ['VENDEDOR'],
      branchId: branchA,
      permissions: ['dashboard:read'],
    };

    it('getSummary debe aplicar scope de sucursal y rechazar sucursales no autorizadas', async () => {
      const queryUnauthorized: GetDashboardQueryDto = { branchId: branchB };
      await expect(
        controller.getSummary(queryUnauthorized, branchUser),
      ).rejects.toThrow(ForbiddenException);

      const queryAuthorized: GetDashboardQueryDto = { branchId: branchA };
      const summaryResult = await controller.getSummary(
        queryAuthorized,
        branchUser,
      );
      expect(summaryResult.summary).toBeDefined();
      expect(summaryResult.ticketAverage).toBeDefined();
    });

    it('getSalesOverTime debe aplicar scope de sucursal', async () => {
      const query: GetDashboardQueryDto = {};
      const res = await controller.getSalesOverTime(query, branchUser);
      expect(query.branchId).toBe(branchA);
      expect(res).toEqual(mockOverviewResponse.salesOverTime);
    });

    it('getInventory debe aplicar scope de sucursal y rechazar sucursal ajena', async () => {
      await expect(
        controller.getInventory({ branchId: branchB }, branchUser),
      ).rejects.toThrow(ForbiddenException);

      const res = await controller.getInventory({}, branchUser);
      expect(res).toEqual(mockInventoryResponse);
    });

    it('getTopProducts debe aplicar scope de sucursal', async () => {
      const query: GetDashboardQueryDto = { branchId: branchA };
      const res = await controller.getTopProducts(query, branchUser);
      expect(res).toEqual(mockOverviewResponse.topProducts);
    });

    it('getCustomerRetention debe aplicar scope de sucursal y rechazar sucursal ajena', async () => {
      await expect(
        controller.getCustomerRetention({ branchId: branchB }, branchUser),
      ).rejects.toThrow(ForbiddenException);

      const res = await controller.getCustomerRetention({}, branchUser);
      expect(res).toEqual(mockRetentionResponse);
    });

    it('getSalesChannels debe aplicar scope de sucursal', async () => {
      const query: GetDashboardQueryDto = { branchId: branchA };
      const res = await controller.getSalesChannels(query, branchUser);
      expect(res).toEqual(mockOverviewResponse.salesChannels);
    });
  });

  describe('4. Prevención de Exposición de PII en DTOs de Respuesta (Zero-PII Compliance)', () => {
    it('el payload del dashboard no debe contener propiedades de PII de clientes', async () => {
      const adminUser: AuthenticatedUser = {
        userId: 'admin-001',
        roles: ['ADMIN'],
      };
      const overview = await controller.getOverview({}, adminUser);
      const json = JSON.stringify(overview);

      // Comprobación de ausencia de campos de clientes / datos sensibles
      const forbiddenPiiTerms = [
        'customerName',
        'customerEmail',
        'email',
        'phoneNumber',
        'phone',
        'cardNumber',
        'creditCard',
        'cvv',
        'cardToken',
        'gatewaySecret',
        'password',
      ];

      for (const term of forbiddenPiiTerms) {
        expect(json).not.toContain(`"${term}"`);
      }
    });

    it('customerRetention debe ser puramente agregado y estadístico', async () => {
      const retention = await controller.getCustomerRetention(
        {},
        { roles: ['ADMIN'] },
      );

      expect(typeof retention.oneTimeBuyers).toBe('number');
      expect(typeof retention.recurrentBuyers).toBe('number');
      expect(typeof retention.totalActiveCustomers).toBe('number');
      expect(retention).not.toHaveProperty('customers');
      expect(retention).not.toHaveProperty('customerList');
    });
  });

  describe('5. Blindaje de Entrada y Mitigación de DoS en DTOs de Consulta', () => {
    it('debe rechazar limit superior a 50 (prevención de DoS)', async () => {
      const plain = { limit: 100 };
      const dto = plainToInstance(GetDashboardQueryDto, plain);
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      const limitError = errors.find((e) => e.property === 'limit');
      expect(limitError).toBeDefined();
      expect(limitError?.constraints?.max).toContain(
        'limit no puede exceder el límite máximo de 50 registros por consulta',
      );
    });

    it('debe rechazar limit menor a 1', async () => {
      const plain = { limit: 0 };
      const dto = plainToInstance(GetDashboardQueryDto, plain);
      const errors = await validate(dto);

      const limitError = errors.find((e) => e.property === 'limit');
      expect(limitError).toBeDefined();
    });

    it('debe rechazar pageSize superior a 50 (prevención de DoS)', async () => {
      const plain = { pageSize: 500 };
      const dto = plainToInstance(GetDashboardQueryDto, plain);
      const errors = await validate(dto);

      const pageSizeError = errors.find((e) => e.property === 'pageSize');
      expect(pageSizeError).toBeDefined();
      expect(pageSizeError?.constraints?.max).toContain(
        'pageSize no puede exceder el límite máximo de 50 registros por consulta',
      );
    });

    it('debe rechazar branchId que no cumpla formato UUID v4', async () => {
      const plain = { branchId: 'invalid-sql-injection-or-bad-string' };
      const dto = plainToInstance(GetDashboardQueryDto, plain);
      const errors = await validate(dto);

      const branchError = errors.find((e) => e.property === 'branchId');
      expect(branchError).toBeDefined();
      expect(branchError?.constraints?.isUuid).toBeDefined();
    });

    it('ValidationPipe con whitelist y forbidNonWhitelisted debe rechazar propiedades descontroladas', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      });

      const maliciousPayload = {
        period: DashboardPeriodEnum.MONTH,
        maliciousInjectedField: "' OR 1=1 --",
        anotherUnknownParam: 'exploit',
      };

      await expect(
        pipe.transform(maliciousPayload, {
          type: 'query',
          metatype: GetDashboardQueryDto,
        }),
      ).rejects.toThrow();
    });
  });
});
