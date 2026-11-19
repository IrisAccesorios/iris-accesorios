import {
  DashboardOverviewResponseDto,
  DataQualityFlagsDto,
} from './dashboard-overview-response.dto';
import { DashboardGranularity, ComparisonType } from '../enums/dashboard.enums';

describe('DashboardOverviewResponseDto & DataQuality (Gobernanza y Períodos Vacíos)', () => {
  const createEmptyPeriodOverview = (): DashboardOverviewResponseDto => ({
    asOf: '2026-10-15T22:30:00.000Z',
    period: {
      startDate: '2026-10-01T06:00:00.000Z',
      endDate: '2026-11-01T06:00:00.000Z',
      granularity: DashboardGranularity.WEEK,
      timezone: 'America/El_Salvador',
    },
    comparison: {
      mode: ComparisonType.LIKE_FOR_LIKE,
      type: ComparisonType.LIKE_FOR_LIKE,
      isAvailable: false,
      startDate: undefined,
      endDate: undefined,
      formattedStartDate: undefined,
      formattedEndDate: undefined,
      label: undefined,
      shortLabel: undefined,
    },
    summary: {
      totalRevenue: {
        currentValue: 0.0,
        previousValue: null,
        absoluteChange: null,
        changePercentage: null,
        formattedChange: undefined,
        trend: 'NEUTRAL',
        isAvailable: true,
      },
      totalSalesCount: {
        currentValue: 0,
        previousValue: null,
        absoluteChange: null,
        changePercentage: null,
        formattedChange: undefined,
        trend: 'NEUTRAL',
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
      ticketAverage: {
        currentValue: '0.00',
        previousValue: null,
        absoluteChange: null,
        changePercentage: null,
        formattedChange: undefined,
        trend: 'NEUTRAL',
        isAvailable: true,
      },
    },
    ticketAverage: {
      currentValue: '0.00',
      previousValue: null,
      absoluteChange: null,
      changePercentage: null,
      formattedChange: undefined,
      trend: 'NEUTRAL',
      isAvailable: true,
    },
    salesOverTime: [],
    inventory: {
      snapshotAsOf: '2026-10-15T22:30:00.000Z',
      greenStockCount: 0,
      yellowStockCount: 0,
      redStockCount: 0,
      totalValuation: 0.0,
      thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
      pagination: { total: 0, page: 1, pageSize: 20, totalPages: 0 },
      items: [],
    },
    topProducts: [],
    customerRetention: {
      oneTimeBuyers: 0,
      recurrentBuyers: 0,
      repeatCustomerRate: null,
      totalActiveCustomers: 0,
    },
    salesChannels: {
      online: { revenue: 0.0, salesCount: 0, percentageOfTotal: 0.0 },
      pos: { revenue: 0.0, salesCount: 0, percentageOfTotal: 0.0 },
      unknown: { revenue: 0.0, salesCount: 0, percentageOfTotal: 0.0 },
    },
    dataQuality: {
      hasMissingCostSnapshots: false,
      missingCostPercentage: 0.0,
      unclassifiedOrdersCount: 0,
      unknownChannelOrdersCount: 0,
      unknownChannelRevenue: 0.0,
      unknownChannelPercentage: 0.0,
      guestOrdersCount: 0,
      registeredOrdersCount: 0,
      unidentifiedRevenue: 0.0,
      unidentifiedSalesPercentage: 0.0,
      warnings: [],
      dataCompletenessScore: 100.0,
      zeroPiiCertified: true,
    },
  });

  describe('1. Estructura Completa y Trazabilidad de Calidad de Datos (dataQuality)', () => {
    it('debe contener todas las secciones requeridas en camelCase estricto', () => {
      const overview = createEmptyPeriodOverview();

      expect(overview).toHaveProperty('asOf');
      expect(overview).toHaveProperty('period');
      expect(overview).toHaveProperty('comparison');
      expect(overview).toHaveProperty('summary');
      expect(overview).toHaveProperty('ticketAverage');
      expect(overview).toHaveProperty('salesOverTime');
      expect(overview).toHaveProperty('inventory');
      expect(overview).toHaveProperty('topProducts');
      expect(overview).toHaveProperty('customerRetention');
      expect(overview).toHaveProperty('salesChannels');
      expect(overview).toHaveProperty('dataQuality');

      // Validar que inventory contenga snapshotAsOf, semáforo, paginación e ítems
      expect(overview.inventory).toHaveProperty('snapshotAsOf');
      expect(overview.inventory).toHaveProperty('greenStockCount');
      expect(overview.inventory).toHaveProperty('yellowStockCount');
      expect(overview.inventory).toHaveProperty('redStockCount');
      expect(overview.inventory).toHaveProperty('pagination');
      expect(overview.inventory).toHaveProperty('items');
    });

    it('debe modelar métricas de advertencia sobre calidad de datos en dataQuality', () => {
      const dataQuality: DataQualityFlagsDto = {
        hasMissingCostSnapshots: true,
        missingCostPercentage: 12.5,
        unclassifiedOrdersCount: 3,
        unknownChannelOrdersCount: 3,
        unknownChannelRevenue: 450.0,
        unknownChannelPercentage: 8.2,
        guestOrdersCount: 15,
        registeredOrdersCount: 35,
        unidentifiedRevenue: 1200.0,
        unidentifiedSalesPercentage: 21.8,
        warnings: [
          'Se registraron 3 órdenes en canal UNKNOWN por 450.00 USD (8.2% del total).',
          'El 21.8% de las ventas proviene de clientes anónimos (checkout como invitado).',
        ],
        dataCompletenessScore: 84.5,
        zeroPiiCertified: true,
      };

      expect(dataQuality.hasMissingCostSnapshots).toBe(true);
      expect(dataQuality.missingCostPercentage).toBe(12.5);
      expect(dataQuality.unknownChannelOrdersCount).toBe(3);
      expect(dataQuality.warnings).toHaveLength(2);
      expect(dataQuality.zeroPiiCertified).toBe(true);
      expect(dataQuality.dataCompletenessScore).toBeGreaterThanOrEqual(0);
      expect(dataQuality.dataCompletenessScore).toBeLessThanOrEqual(100);
    });
  });

  describe('2. Manejo de Períodos Vacíos (Zero-Filling & Prohibición de Datos Mock)', () => {
    it('debe devolver ceros estructurales (0, 0.00, []) y prohibir terminantemente constantes simuladas', () => {
      const overview = createEmptyPeriodOverview();

      // Métricas numéricas deben ser exactamente 0 o '0.00', jamás números simulados (como 24580.5)
      expect(overview.summary.totalRevenue.currentValue).toBe(0);
      expect(overview.summary.totalSalesCount.currentValue).toBe(0);
      expect(overview.ticketAverage.currentValue).toBe('0.00');

      // Arreglos deben ser vacíos sin elementos ficticios
      expect(overview.salesOverTime).toEqual([]);
      expect(overview.topProducts).toEqual([]);
      expect(overview.inventory.items).toEqual([]);

      // Fidelización y retención en cero
      expect(overview.customerRetention.totalActiveCustomers).toBe(0);
      expect(overview.customerRetention.oneTimeBuyers).toBe(0);
      expect(overview.customerRetention.recurrentBuyers).toBe(0);
      expect(overview.customerRetention.repeatCustomerRate).toBeNull();

      // Canales de venta en cero
      expect(overview.salesChannels.online.revenue).toBe(0);
      expect(overview.salesChannels.online.salesCount).toBe(0);
      expect(overview.salesChannels.pos.revenue).toBe(0);
      expect(overview.salesChannels.unknown.revenue).toBe(0);

      // Verificación estricta de ausencia de constantes hardcodeadas de demostración
      const serialized = JSON.stringify(overview);
      expect(serialized).not.toContain('24580.5');
      expect(serialized).not.toContain('13455.0');
      expect(serialized).not.toContain('Smartphone X Pro');
    });
  });

  describe('3. Cumplimiento Estricto de Privacidad (Zero-PII Compliance)', () => {
    it('no debe exponer ninguna propiedad identificable de personas (nombre, email, teléfono, tarjeta)', () => {
      const overview = createEmptyPeriodOverview();
      const piiKeys = [
        'customerName',
        'customerEmail',
        'email',
        'phone',
        'telephone',
        'address',
        'pan',
        'creditCard',
        'cvv',
        'nationalId',
        'ssn',
      ];

      const inspectKeys = (obj: unknown, path = ''): void => {
        if (!obj || typeof obj !== 'object') return;
        const record = obj as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          for (const pii of piiKeys) {
            expect(key.toLowerCase()).not.toContain(pii.toLowerCase());
          }
          inspectKeys(record[key], `${path}.${key}`);
        }
      };

      inspectKeys(overview);
      expect(overview.dataQuality.zeroPiiCertified).toBe(true);
    });
  });
});
