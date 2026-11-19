import { calculateTicketAverage } from './utils/ticket-average.util';
import {
  HistoricalCostCalculatorService,
  LineItemKind,
  HistoricalOrderCostInput,
} from './services/historical-cost-calculator.service';

describe('Summary Cards and Analytical Margin Test Suite (US-51 & Quality Audit)', () => {
  let costCalculator: HistoricalCostCalculatorService;

  beforeEach(() => {
    costCalculator = new HistoricalCostCalculatorService();
  });

  describe('1. Tarjeta Principal: Ticket Promedio (totalRevenue / salesCount)', () => {
    it('debe retornar currentValue = null y reason = "NO_COMPLETED_SALES" cuando salesCount es 0', () => {
      const result = calculateTicketAverage(
        { revenue: '0.00', salesCount: 0 },
        { revenue: '500.00', salesCount: 10 },
      );

      expect(result.currentValue).toBeNull();
      expect(result.isAvailable).toBe(false);
      expect(result.reason).toBe('NO_COMPLETED_SALES');
      expect(result.previousValue).toBe('50.00');
      expect(result.trend).toBe('DOWN');
      expect(result.formattedChange).toBe('N_A');
    });

    it('debe retornar currentValue = null sin historial previo cuando salesCount es 0', () => {
      const result = calculateTicketAverage(
        { revenue: '0.00', salesCount: 0 },
        null,
      );

      expect(result.currentValue).toBeNull();
      expect(result.isAvailable).toBe(false);
      expect(result.reason).toBe('NO_COMPLETED_SALES');
      expect(result.previousValue).toBeNull();
      expect(result.trend).toBe('N_A');
    });

    it('debe calcular con exactitud el ticket promedio con redondeo ROUND_HALF_UP a 2 decimales', () => {
      // 1000.00 / 3 = 333.333333... -> "333.33"
      const result = calculateTicketAverage(
        { revenue: '1000.00', salesCount: 3 },
        { revenue: '900.00', salesCount: 3 }, // 300.00
      );

      expect(result.currentValue).toBe('333.33');
      expect(result.previousValue).toBe('300.00');
      expect(result.isAvailable).toBe(true);
      expect(result.reason).toBeNull();
      expect(result.trend).toBe('UP');
      // (+33.33 / 300.00) * 100 = +11.11%
      expect(result.formattedChange).toBe('+11.11%');
      expect(result.changePercentage).toBe(11.11);
    });

    it('debe prevenir distorsiones de división por cero cuando salesCount es negativo o corrupto', () => {
      const result = calculateTicketAverage(
        { revenue: '250.00', salesCount: -1 },
        null,
      );

      expect(result.currentValue).toBeNull();
      expect(result.isAvailable).toBe(false);
      expect(result.reason).toBe('NO_COMPLETED_SALES');
    });
  });

  describe('2. Indicador Analítico: Margen Bruto y Snapshots de Costos Históricos', () => {
    it('debe calcular el Margen Bruto basándose estrictamente en unitCostSnapshot inmutable', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-strict-snapshots-001',
        netRevenueWithoutTax: '5000.00',
        lines: [
          {
            id: 'line-item-1',
            kind: LineItemKind.PRODUCT,
            quantity: 10,
            netUnitPriceSnapshot: '500.00',
            unitCostSnapshot: '320.00', // COGS = 10 * 320 = 3200.00
          },
        ],
      };

      const result = costCalculator.calculateGrossMargin(order);

      expect(result.isAvailable).toBe(true);
      expect(result.netRevenueWithoutTax).toBe('5000.00');
      expect(result.historicalCOGS).toBe('3200.00');
      // Gross Profit: 5000 - 3200 = 1800.00
      expect(result.grossProfit).toBe('1800.00');
      // Margen Bruto: (1800 / 5000) * 100 = 36.00%
      expect(result.grossMarginPercentage).toBe('36.00%');
      expect(result.grossMargin.value).toBe('36.00%');
      expect(result.coverageRatio).toBe('100.00%');
      expect(result.reason).toBeNull();
    });

    it('debe congelar el margen retornando value = null y reason = "HISTORICAL_COST_UNAVAILABLE" ante cobertura parcial', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-partial-coverage-002',
        netRevenueWithoutTax: '1500.00',
        lines: [
          {
            id: 'line-valid-1',
            kind: LineItemKind.PRODUCT,
            quantity: 2,
            netUnitPriceSnapshot: '500.00',
            unitCostSnapshot: '300.00', // Válido
          },
          {
            id: 'line-missing-2',
            kind: LineItemKind.PRODUCT,
            quantity: 1,
            netUnitPriceSnapshot: '500.00',
            unitCostSnapshot: null, // Faltante
          },
        ],
      };

      const result = costCalculator.calculateGrossMargin(order);

      // Política de Calidad de Datos Financieros
      expect(result.isAvailable).toBe(false);
      expect(result.grossMargin.value).toBeNull();
      expect(result.grossMarginPercentage).toBeNull();
      expect(result.reason).toBe('HISTORICAL_COST_UNAVAILABLE');
      // 1 de 2 líneas válidas = 50.00% de cobertura
      expect(result.coverageRatio).toBe('50.00%');
      expect(result.grossMargin.coverageRatio).toBe('50.00%');
      expect(result.audit.linesMissingSnapshot).toBe(1);
      expect(result.audit.missingSnapshotLineIds).toContain('line-missing-2');
    });

    it('debe deducir proporcionalmente devoluciones del ingreso neto y del COGS', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-with-refunds-003',
        netRevenueWithoutTax: '2000.00',
        refundAmountWithoutTax: '500.00', // 25% de devolución monetaria
        lines: [
          {
            id: 'line-refund-1',
            kind: LineItemKind.PRODUCT,
            quantity: 4,
            netUnitPriceSnapshot: '500.00',
            unitCostSnapshot: '300.00', // COGS total: 4 * 300 = 1200.00
          },
        ],
      };

      const result = costCalculator.calculateGrossMargin(order);

      // Net Revenue ajustado: 2000 - 500 = 1500.00
      expect(result.netRevenueWithoutTax).toBe('1500.00');
      // COGS ajustado proporcionalmente al 25% devuelto: 1200 * (1 - 0.25) = 900.00
      expect(result.historicalCOGS).toBe('900.00');
      // Gross Profit: 1500 - 900 = 600.00
      expect(result.grossProfit).toBe('600.00');
      // Margen Bruto: (600 / 1500) * 100 = 40.00%
      expect(result.grossMarginPercentage).toBe('40.00%');
      expect(result.grossMargin.value).toBe('40.00%');
    });

    it('debe prevenir divisiones por cero cuando las devoluciones igualan las ventas netas (Net Revenue = 0)', () => {
      const order: HistoricalOrderCostInput = {
        orderId: 'ord-zero-net-revenue',
        netRevenueWithoutTax: '800.00',
        refundAmountWithoutTax: '800.00',
        lines: [
          {
            id: 'line-ret-all',
            kind: LineItemKind.PRODUCT,
            quantity: 2,
            netUnitPriceSnapshot: '400.00',
            unitCostSnapshot: '250.00',
            returnedQuantity: 2,
          },
        ],
      };

      const result = costCalculator.calculateGrossMargin(order);

      expect(result.netRevenueWithoutTax).toBe('0.00');
      expect(result.historicalCOGS).toBe('0.00');
      expect(result.grossMarginPercentage).toBeNull();
      expect(result.grossMargin.value).toBeNull();
      expect(result.reason).toBe('ZERO_NET_REVENUE');
    });
  });

  describe('3. Precisión Numérica y Redondeo Monetario Uniforme', () => {
    it('debe evitar errores de redondeo de punto flotante binario IEEE 754', () => {
      // 0.1 + 0.2 en IEEE 754 es 0.30000000000000004
      const resultTicket = calculateTicketAverage({
        revenue: '0.30',
        salesCount: 1,
      });

      expect(resultTicket.currentValue).toBe('0.30');

      const resultMargin = costCalculator.calculateGrossMargin({
        orderId: 'ord-precision-check',
        netRevenueWithoutTax: '0.30',
        lines: [
          {
            id: 'precision-line-1',
            kind: LineItemKind.PRODUCT,
            quantity: 1,
            netUnitPriceSnapshot: '0.30',
            unitCostSnapshot: '0.10',
          },
        ],
      });

      // 0.30 - 0.10 = 0.20 utilidad -> (0.20 / 0.30) * 100 = 66.666666... -> "66.67%"
      expect(resultMargin.grossProfit).toBe('0.20');
      expect(resultMargin.grossMarginPercentage).toBe('66.67%');
      expect(resultMargin.grossMargin.value).toBe('66.67%');
    });
  });
});
