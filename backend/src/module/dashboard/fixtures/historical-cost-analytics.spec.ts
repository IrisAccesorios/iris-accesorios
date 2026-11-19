import { HistoricalCostCalculatorService } from '../services/historical-cost-calculator.service';
import {
  productCatalogEvolutionFixture,
  incompleteCostSalesFixture,
  posServicePolicyFixture,
  massiveReturnsFixture,
} from './historical-cost-analytics.fixtures';

describe('Historical Cost Analytics & Data Quality Suite (Escenarios Límite)', () => {
  let service: HistoricalCostCalculatorService;

  beforeEach(() => {
    service = new HistoricalCostCalculatorService();
  });

  describe('1. Regla de Oro Contable: Precios de Catálogo Revaluados vs Snapshot Histórico', () => {
    it('debe calcular el COGS y Margen Bruto exclusivamente con unitCostSnapshot inmutable, ignorando costos revaluados del catálogo', () => {
      const fixture = productCatalogEvolutionFixture;

      const result = service.calculateGrossMargin(fixture.orderInput);

      expect(result.isAvailable).toBe(true);
      // El COGS histórico debe coincidir exactamente con el snapshot ($1,500.00), NO con el catálogo ($2,200.00)
      expect(result.historicalCOGS).toBe(fixture.expectedValidCOGS);
      expect(result.historicalCOGS).not.toBe(fixture.prohibitedCatalogCOGS);

      // Ingreso neto: $2,400.00
      expect(result.netRevenueWithoutTax).toBe('2400.00');
      // Utilidad bruta: 2400 - 1500 = $900.00
      expect(result.grossProfit).toBe('900.00');
      // Margen Bruto: (900 / 2400) * 100 = 37.50%
      expect(result.grossMarginPercentage).toBe('37.50%');
      expect(result.grossMargin.value).toBe('37.50%');
      expect(result.grossMargin.coverageRatio).toBe('100.00%');
    });
  });

  describe('2. Política de Calidad ante Costos Incompletos o Faltantes y Ratio de Cobertura', () => {
    it('debe congelar el margen, retornar grossMargin.value = null, reason: HISTORICAL_COST_UNAVAILABLE y coverageRatio exacto', () => {
      const fixture = incompleteCostSalesFixture;

      const result = service.calculateGrossMargin(fixture.orderInput);

      expect(result.isAvailable).toBe(false);
      expect(result.reason).toBe(fixture.expectedReason);
      expect(result.grossMargin.value).toBeNull();
      expect(result.grossMarginPercentage).toBeNull();

      // Validación de Calidad y Cobertura de Datos
      expect(result.coverageRatio).toBe(fixture.expectedCoverageRatio);
      expect(result.grossMargin.coverageRatio).toBe('66.67%');
      expect(result.audit.totalLinesCount).toBe(fixture.expectedTotalLines);
      expect(result.audit.linesWithValidSnapshot).toBe(
        fixture.expectedValidLines,
      );
      expect(result.audit.linesMissingSnapshot).toBe(
        fixture.expectedMissingLines,
      );
      expect(result.audit.missingSnapshotLineIds).toEqual(['line-inc-3']);
      expect(result.audit.hasCompleteSnapshots).toBe(false);
    });
  });

  describe('3. Servicios POS: Restricción sin Política Aprobada vs Aprobación Contable Formal', () => {
    it('debe rechazar asumir costo cero para servicios POS si no existe política contable aprobada en la base de datos', () => {
      const fixture = posServicePolicyFixture;

      // Escenario A: Sin política aprobada
      const unapprovedResult = service.calculateGrossMargin(
        fixture.orderInputWithoutPolicy,
      );

      expect(unapprovedResult.isAvailable).toBe(false);
      expect(unapprovedResult.reason).toBe('HISTORICAL_COST_UNAVAILABLE');
      expect(unapprovedResult.grossMargin.value).toBeNull();
      expect(unapprovedResult.audit.missingSnapshotLineIds).toContain(
        fixture.serviceLineId,
      );
      expect(unapprovedResult.audit.servicePolicyApplied).toBe(false);
    });

    it('debe aceptar exención de costo para servicios POS si existe política contable formalmente aprobada', () => {
      const fixture = posServicePolicyFixture;

      // Escenario B: Con política contable formal aprobada
      const approvedResult = service.calculateGrossMargin(
        fixture.orderInputWithPolicy,
      );

      expect(approvedResult.isAvailable).toBe(true);
      expect(approvedResult.reason).toBeNull();
      expect(approvedResult.audit.servicePolicyApplied).toBe(true);
      expect(approvedResult.audit.hasCompleteSnapshots).toBe(true);

      // Línea producto ($220 costo) + Línea servicio exenta ($0 costo) = $220 COGS
      expect(approvedResult.historicalCOGS).toBe('220.00');
      // Ingreso neto: $450.00, Gross profit: 450 - 220 = $230.00
      expect(approvedResult.grossProfit).toBe('230.00');
      // Margen Bruto: (230 / 450) * 100 = 51.11%
      expect(approvedResult.grossMarginPercentage).toBe('51.11%');
      expect(approvedResult.grossMargin.value).toBe('51.11%');
      expect(approvedResult.coverageRatio).toBe('100.00%');
    });
  });

  describe('4. Devoluciones Masivas con Ingreso Neto Cero o Negativo', () => {
    it('debe manejar de forma segura cuando los reembolsos igualan a los ingresos brutos (Net Revenue = 0.00)', () => {
      const fixture = massiveReturnsFixture;

      const result = service.calculateGrossMargin(fixture.zeroRevenueOrder);

      expect(result.netRevenueWithoutTax).toBe('0.00');
      expect(result.historicalCOGS).toBe('0.00'); // Unidades reingresaron al inventario
      expect(result.grossProfit).toBe('0.00');
      expect(result.grossMarginPercentage).toBeNull();
      expect(result.grossMargin.value).toBeNull();
      expect(result.reason).toBe('ZERO_NET_REVENUE');
    });

    it('debe manejar de forma segura cuando las devoluciones superan las ventas devengadas (Net Revenue < 0.00)', () => {
      const fixture = massiveReturnsFixture;

      const result = service.calculateGrossMargin(fixture.negativeRevenueOrder);

      expect(result.isAvailable).toBe(false);
      expect(result.netRevenueWithoutTax).toBe('-150.00');
      expect(result.grossMarginPercentage).toBeNull();
      expect(result.grossMargin.value).toBeNull();
      expect(result.reason).toBe('NEGATIVE_NET_REVENUE');
    });
  });
});
