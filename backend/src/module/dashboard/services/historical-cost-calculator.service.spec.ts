import {
  HistoricalCostCalculatorService,
  LineItemKind,
  HistoricalOrderCostInput,
} from './historical-cost-calculator.service';

describe('HistoricalCostCalculatorService (Auditoría de Costos y Margen Bruto)', () => {
  let service: HistoricalCostCalculatorService;

  beforeEach(() => {
    service = new HistoricalCostCalculatorService();
  });

  describe('1. Inspección de unitCostSnapshot y Regla de Oro Contable', () => {
    it('debe bloquear el cálculo y congelar el margen bruto cuando falta unitCostSnapshot en líneas PRODUCT', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-missing-snapshot',
        netRevenueWithoutTax: '1000.00',
        lines: [
          {
            id: 'line-1',
            kind: LineItemKind.PRODUCT,
            quantity: 2,
            netUnitPriceSnapshot: '250.00',
            unitCostSnapshot: '150.00', // Válido
          },
          {
            id: 'line-2',
            kind: LineItemKind.PRODUCT,
            quantity: 1,
            netUnitPriceSnapshot: '500.00',
            unitCostSnapshot: null, // FALTA SNAPSHOT HISTÓRICO
          },
        ],
      };

      const result = service.calculateGrossMargin(order);

      // Verificación de Congelamiento Preventivo Contable (ADR-008 / Quality Audit)
      expect(result.isAvailable).toBe(false);
      expect(result.reason).toBe('HISTORICAL_COST_UNAVAILABLE');
      expect(result.grossMargin.value).toBeNull();
      expect(result.grossMarginPercentage).toBeNull();
      expect(result.coverageRatio).toBe('50.00%');
      expect(result.audit.hasCompleteSnapshots).toBe(false);
      expect(result.audit.missingSnapshotLineIds).toContain('line-2');
      expect(result.audit.linesMissingSnapshot).toBe(1);
    });

    it('las líneas de tipo SERVICE con política contable aprobada no deben invalidar el cálculo', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-with-service',
        netRevenueWithoutTax: '600.00',
        accountingPolicy: {
          allowZeroCostServices: true,
          approvedPolicyReference: 'POL-IFRS15-SERVICE-EXEMPTION-001',
        },
        lines: [
          {
            id: 'prod-line-1',
            kind: LineItemKind.PRODUCT,
            quantity: 2,
            netUnitPriceSnapshot: '250.00',
            unitCostSnapshot: '120.00', // COGS = 2 * 120 = 240
          },
          {
            id: 'service-line-2',
            kind: LineItemKind.SERVICE, // Concepto intangible con política aprobada
            quantity: 1,
            netUnitPriceSnapshot: '100.00',
            unitCostSnapshot: null,
            hasApprovedZeroCostPolicy: true,
          },
        ],
      };

      const result = service.calculateGrossMargin(order);

      expect(result.isAvailable).toBe(true);
      expect(result.reason).toBeNull();
      expect(result.audit.serviceLinesCount).toBe(1);
      expect(result.audit.productLinesCount).toBe(1);
      expect(result.audit.hasCompleteSnapshots).toBe(true);

      // COGS debe considerar solo la línea PRODUCT: 2 * 120 = 240.00
      expect(result.historicalCOGS).toBe('240.00');
      // Gross Profit: 600.00 - 240.00 = 360.00
      expect(result.grossProfit).toBe('360.00');
      // Margen Bruto: (360 / 600) * 100 = 60.00%
      expect(result.grossMarginPercentage).toBe('60.00%');
      expect(result.grossMargin.value).toBe('60.00%');
      expect(result.coverageRatio).toBe('100.00%');
    });
  });

  describe('2. Definición Algorítmica del Margen Bruto Oficial', () => {
    it('debe calcular con exactitud grossMargin = (Net Revenue - COGS) / Net Revenue', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-perfect-margin',
        netRevenueWithoutTax: '1000.00',
        lines: [
          {
            id: 'line-1',
            kind: LineItemKind.PRODUCT,
            quantity: 5,
            netUnitPriceSnapshot: '200.00',
            unitCostSnapshot: '120.00', // COGS = 5 * 120 = 600.00
          },
        ],
      };

      const result = service.calculateGrossMargin(order);

      expect(result.isAvailable).toBe(true);
      expect(result.netRevenueWithoutTax).toBe('1000.00');
      expect(result.historicalCOGS).toBe('600.00');
      expect(result.grossProfit).toBe('400.00');
      // (400 / 1000) * 100 = 40.00%
      expect(result.grossMarginPercentage).toBe('40.00%');
      expect(result.grossMargin.value).toBe('40.00%');
    });

    it('debe deducir proporcionalmente el costo y el ingreso cuando existen devoluciones (refunds)', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-with-refund',
        netRevenueWithoutTax: '1000.00',
        refundAmountWithoutTax: '200.00', // Devolución del 20% del valor neto
        lines: [
          {
            id: 'line-1',
            kind: LineItemKind.PRODUCT,
            quantity: 10,
            netUnitPriceSnapshot: '100.00',
            unitCostSnapshot: '60.00', // COGS original: 10 * 60 = 600.00
            returnedQuantity: 2, // 2 unidades devueltas físicamente al almacén
          },
        ],
      };

      const result = service.calculateGrossMargin(order);

      // Ingreso neto ajustado: 1000.00 - 200.00 = 800.00
      expect(result.netRevenueWithoutTax).toBe('800.00');
      // COGS ajustado: (10 - 2) * 60 = 8 * 60 = 480.00
      expect(result.historicalCOGS).toBe('480.00');
      // Utilidad bruta ajustada: 800.00 - 480.00 = 320.00
      expect(result.grossProfit).toBe('320.00');
      // Margen bruto: (320 / 800) * 100 = 40.00%
      expect(result.grossMarginPercentage).toBe('40.00%');
      expect(result.grossMargin.value).toBe('40.00%');
    });

    it('debe manejar denominador cero (Net Revenue = 0) sin arrojar errores de división por cero', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-zero-revenue',
        netRevenueWithoutTax: '0.00',
        lines: [
          {
            id: 'line-1',
            kind: LineItemKind.PRODUCT,
            quantity: 1,
            netUnitPriceSnapshot: '0.00',
            unitCostSnapshot: '10.00',
          },
        ],
      };

      const result = service.calculateGrossMargin(order);

      expect(result.isAvailable).toBe(true);
      expect(result.grossMarginPercentage).toBeNull();
      expect(result.grossMargin.value).toBeNull();
      expect(result.reason).toBe('ZERO_NET_REVENUE');
    });
  });
});
