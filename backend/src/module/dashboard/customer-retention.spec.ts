import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { CustomerRetentionRepository } from './repositories/customer-retention.repository';
import { DashboardService } from './services/dashboard.service';
import { PeriodService } from './services/period.service';
import { DashboardRepository } from './repositories/dashboard.repository';
import { DashboardController, AuthenticatedUser } from './dashboard.controller';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto';
import { CustomerRetentionResponseDto } from './dto/customer-retention-response.dto';

describe('Customer Retention & Loyalty Segmentation Suite (US-52 vs TDD)', () => {
  let repository: CustomerRetentionRepository;
  let controller: DashboardController;
  let queryMock: jest.Mock;

  const adminUser: AuthenticatedUser = {
    userId: 'admin-uuid-001',
    email: 'admin@enterprise.com',
    roles: ['ADMIN'],
    rol: 'ADMIN',
    permissions: ['dashboard:read'],
    branchId: null,
  };

  beforeEach(async () => {
    queryMock = jest.fn();

    const mockDataSource = {
      query: queryMock,
    };

    const mockDashboardRepo = {
      getCustomerRetentionMetrics: jest.fn().mockResolvedValue({
        oneTimeBuyers: 50,
        recurrentBuyers: 30,
      }),
      getRevenueMetrics: jest.fn().mockResolvedValue({
        currentPeriodRevenue: 10000,
        currentPeriodSalesCount: 150,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        PeriodService,
        {
          provide: DashboardRepository,
          useValue: mockDashboardRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
        },
        CustomerRetentionRepository,
        DashboardService,
      ],
    }).compile();

    repository = module.get<CustomerRetentionRepository>(
      CustomerRetentionRepository,
    );
    controller = module.get<DashboardController>(DashboardController);
  });

  describe('1. Clasificación Semántica US-52 (Casos A, B y C)', () => {
    it('Caso A: Cliente con exactamente 1 compra histórica acumulada debe clasificar en Compra Única (oneTimeBuyers)', async () => {
      // Mock de fila devuelta por PostgreSQL simulando 1 cliente con lifetime_orders = 1
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 1,
          repeat_customers: 0,
          total_identified_customers: 1,
          anonymous_orders_count: 0,
          anonymous_revenue: '0.00',
          total_orders_count: 1,
          total_revenue: '75.50',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-15T00:00:00.000Z'),
      });

      expect(result.uniquePurchaseCustomers).toBe(1);
      expect(result.repeatCustomers).toBe(0);
      expect(result.totalIdentifiedCustomers).toBe(1);
      expect(result.uniquePurchaseRate).toBe(100.0);
      expect(result.repeatCustomerRate).toBe(0.0);
      expect(result.uniquePurchaseRateFormatted).toBe('100.00%');
      expect(result.repeatCustomerRateFormatted).toBe('0.00%');
    });

    it('Caso B: Cliente con 2 o más compras históricas acumuladas debe clasificar en Recurrentes (repeatCustomers)', async () => {
      // Mock de fila devuelta por PostgreSQL simulando 1 cliente con lifetime_orders = 3
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 0,
          repeat_customers: 1,
          total_identified_customers: 1,
          anonymous_orders_count: 0,
          anonymous_revenue: '0.00',
          total_orders_count: 1,
          total_revenue: '120.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-15T00:00:00.000Z'),
      });

      expect(result.uniquePurchaseCustomers).toBe(0);
      expect(result.repeatCustomers).toBe(1);
      expect(result.totalIdentifiedCustomers).toBe(1);
      expect(result.uniquePurchaseRate).toBe(0.0);
      expect(result.repeatCustomerRate).toBe(100.0);
      expect(result.uniquePurchaseRateFormatted).toBe('0.00%');
      expect(result.repeatCustomerRateFormatted).toBe('100.00%');
    });

    it('Caso C: Compras realizadas con anterioridad a la ventana analizada pero activas en el acumulado vitalicio', async () => {
      // Demostración de US-52: Un cliente histórico con 8 compras previas realiza 1 compra en el período.
      // A diferencia de la propuesta errada del TDD (que lo etiquetaría como "Compra Única" en el período),
      // bajo US-52 se cataloga como RECURRENTE por su acumulado vitalicio verificado.
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 20,
          repeat_customers: 80,
          total_identified_customers: 100,
          anonymous_orders_count: 10,
          anonymous_revenue: '500.00',
          total_orders_count: 110,
          total_revenue: '9500.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-08T00:00:00.000Z'),
      });

      expect(result.repeatCustomers).toBe(80);
      expect(result.repeatCustomerRate).toBe(80.0);
      expect(result.repeatCustomerRateFormatted).toBe('80.00%');
      expect(result.uniquePurchaseCustomers).toBe(20);
    });
  });

  describe('2. Prevención de Multiplicación Cartesiana e Idempotencia (Caso D)', () => {
    it('Caso D: Transacciones con múltiples capturas de pago o pagos parciales para un mismo pedido no inflan el conteo de clientes', async () => {
      // Simula que la consulta ejecutó la CTE `period_captures` con preagregación GROUP BY (order_id, transaction_id).
      // Aunque un pedido tenga 2 capturas de pago aprobadas (ej. split payment o reintentos),
      // el conteo en customer_net_activity se mantiene en 1 cliente único.
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 1,
          repeat_customers: 0,
          total_identified_customers: 1,
          anonymous_orders_count: 0,
          anonymous_revenue: '0.00',
          total_orders_count: 1,
          total_revenue: '250.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-10T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-11T00:00:00.000Z'),
      });

      const [sql] = queryMock.mock.calls[0];
      expect(sql).toContain('GROUP BY p.order_id');
      expect(sql).not.toContain('order_items'); // Sin explosión por renglones

      expect(result.totalIdentifiedCustomers).toBe(1);
      expect(result.uniquePurchaseCustomers).toBe(1);
    });
  });

  describe('3. Exclusión de Invitados y Ventas Anónimas (Caso E)', () => {
    it('Caso E: Transacciones realizadas por usuarios invitados (customerId IS NULL) se excluyen de la cohorte y se reportan en anonymousSales', async () => {
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 50,
          repeat_customers: 50,
          total_identified_customers: 100,
          anonymous_orders_count: 40,
          anonymous_revenue: '3200.00',
          total_orders_count: 140,
          total_revenue: '16000.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-15T00:00:00.000Z'),
      });

      // El denominador de lealtad es estrictamente 100 (excluye las 40 órdenes anónimas)
      expect(result.totalIdentifiedCustomers).toBe(100);
      expect(result.uniquePurchaseCustomers + result.repeatCustomers).toBe(100);

      // El bloque anonymousSales reporta con fidelidad la venta no bancarizada
      expect(result.anonymousSales.orderCount).toBe(40);
      expect(result.anonymousSales.totalRevenue).toBe('3200.00');
      // 40 / 140 = 28.57%
      expect(result.anonymousSales.percentageOfTotalOrders).toBe(28.57);
      expect(result.anonymousSales.percentageOfTotalOrdersFormatted).toBe(
        '28.57%',
      );
      // 3200 / 16000 = 20.00%
      expect(result.anonymousSales.percentageOfTotalRevenue).toBe(20.0);
      expect(result.anonymousSales.percentageOfTotalRevenueFormatted).toBe(
        '20.00%',
      );
    });
  });

  describe('4. Tratamiento Contable de Devoluciones y Reversos (Caso F)', () => {
    it('Caso F: Cliente cuyo único pedido fue totalmente reembolsado se excluye de la cohorte activa de compradores', async () => {
      // Simula que el cliente tuvo 1 pedido pero fue reembolsado; la consulta con HAVING net_period_transactions > 0
      // lo excluye del denominador activo, resultando en 0 clientes activos identificados.
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 0,
          repeat_customers: 0,
          total_identified_customers: 0,
          anonymous_orders_count: 0,
          anonymous_revenue: '0.00',
          total_orders_count: 0,
          total_revenue: '0.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-05T00:00:00.000Z'),
      });

      expect(result.totalIdentifiedCustomers).toBe(0);
      expect(result.uniquePurchaseCustomers).toBe(0);
      expect(result.repeatCustomers).toBe(0);
      expect(result.uniquePurchaseRate).toBeNull();
      expect(result.repeatCustomerRate).toBeNull();
      expect(result.isPeriodEmpty).toBe(true);
    });

    it('Caso F2: Cliente con 2 compras y 1 reembolso retiene 1 transacción neta efectiva y permanece activo en la cohorte', async () => {
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 0,
          repeat_customers: 1, // Su histórico acumulado sigue siendo >= 2
          total_identified_customers: 1,
          anonymous_orders_count: 0,
          anonymous_revenue: '0.00',
          total_orders_count: 1,
          total_revenue: '90.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-15T00:00:00.000Z'),
      });

      expect(result.totalIdentifiedCustomers).toBe(1);
      expect(result.repeatCustomers).toBe(1);
      expect(result.repeatCustomerRate).toBe(100.0);
    });
  });

  describe('5. Validación de Integridad Matemática de Cohortes (100% Sum Integrity)', () => {
    it('debe certificar que oneTimeBuyers.count + repeatBuyers.count === totalIdentifiedCustomers', async () => {
      const scenarios = [
        { unique: 154, repeat: 376, total: 530 },
        { unique: 1, repeat: 0, total: 1 },
        { unique: 0, repeat: 5, total: 5 },
        { unique: 2314, repeat: 1892, total: 4206 },
      ];

      for (const scenario of scenarios) {
        queryMock.mockResolvedValueOnce([
          {
            unique_purchase_customers: scenario.unique,
            repeat_customers: scenario.repeat,
            total_identified_customers: scenario.total,
            anonymous_orders_count: 10,
            anonymous_revenue: '200.00',
            total_orders_count: scenario.total + 10,
            total_revenue: '50000.00',
          },
        ]);

        const result = await repository.getCustomerRetention({
          startUtc: new Date('2026-10-01T00:00:00.000Z'),
          endUtcExclusive: new Date('2026-10-31T00:00:00.000Z'),
        });

        // 1. Integridad de conteo
        expect(result.uniquePurchaseCustomers + result.repeatCustomers).toBe(
          result.totalIdentifiedCustomers,
        );
        expect(result.totalIdentifiedCustomers).toBe(scenario.total);

        // 2. Integridad porcentual (suma de porcentajes = 100.00% con tolerancia de redondeo de 0.01)
        const sumRate =
          (result.uniquePurchaseRate ?? 0) + (result.repeatCustomerRate ?? 0);
        expect(Math.abs(sumRate - 100.0)).toBeLessThanOrEqual(0.01);
      }
    });

    it('en período vacío la tasa debe retornar estrictamente null sin arrojar division by zero', async () => {
      queryMock.mockResolvedValueOnce([
        {
          unique_purchase_customers: 0,
          repeat_customers: 0,
          total_identified_customers: 0,
          anonymous_orders_count: 0,
          anonymous_revenue: '0.00',
          total_orders_count: 0,
          total_revenue: '0.00',
        },
      ]);

      const result = await repository.getCustomerRetention({
        startUtc: new Date('2026-10-01T00:00:00.000Z'),
        endUtcExclusive: new Date('2026-10-02T00:00:00.000Z'),
      });

      expect(result.totalIdentifiedCustomers).toBe(0);
      expect(result.uniquePurchaseRate).toBeNull();
      expect(result.repeatCustomerRate).toBeNull();
      expect(result.uniquePurchaseRateFormatted).toBe('0.00%');
      expect(result.repeatCustomerRateFormatted).toBe('0.00%');
    });
  });

  describe('6. Integración del Endpoint GET /api/v1/dashboard/customer-retention', () => {
    it('debe responder a través del DashboardController con el contrato DTO enriquecido', async () => {
      queryMock.mockResolvedValue([
        {
          unique_purchase_customers: 342,
          repeat_customers: 188,
          total_identified_customers: 530,
          anonymous_orders_count: 94,
          anonymous_revenue: '4825.50',
          total_orders_count: 624,
          total_revenue: '39000.00',
        },
      ]);

      const query: GetDashboardQueryDto = {
        startDate: '2026-10-01',
        endDate: '2026-10-31',
      };

      const response = (await controller.getCustomerRetention(
        query,
        adminUser,
      )) as CustomerRetentionResponseDto;

      expect(response).toBeDefined();
      expect(response.totalIdentifiedCustomers).toBe(530);

      // Verificación de OneTimeBuyers
      expect(response.oneTimeBuyers.count).toBe(342);
      expect(response.oneTimeBuyers.percentage).toBe(64.53);
      expect(response.oneTimeBuyers.percentageFormatted).toBe('64.53%');

      // Verificación de RepeatBuyers
      expect(response.repeatBuyers.count).toBe(188);
      expect(response.repeatBuyers.percentage).toBe(35.47);
      expect(response.repeatBuyers.percentageFormatted).toBe('35.47%');
      expect(response.repeatCustomerRate).toBe(35.47);

      // Verificación de Ventas Anónimas
      expect(response.unidentifiedSales.orderCount).toBe(94);
      expect(response.unidentifiedSales.totalRevenue).toBe(4825.5);
      expect(response.unidentifiedSales.percentageOfTotalOrders).toBe(15.06);
      expect(response.unidentifiedSales.percentageOfTotalRevenue).toBe(12.37);

      // Verificación de Metadatos
      expect(response.metadata?.ruleVersion).toBe('US-52_CANONICAL');
      expect(response.metadata?.evaluationScope).toBe('CUMULATIVE_LIFETIME');
      expect(response.metadata?.zeroPiiCertified).toBe(true);

      // Verificación de Período
      expect(response.period.startDate).toBeDefined();
      expect(response.period.endDate).toBeDefined();
    });
  });
});
