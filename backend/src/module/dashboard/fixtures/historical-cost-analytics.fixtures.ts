import {
  LineItemKind,
  HistoricalOrderCostInput,
  CostAccountingPolicy,
} from '../services/historical-cost-calculator.service';

/**
 * Fixture 1: Evolución de Catálogo vs Snapshot Histórico.
 * Simula un producto que experimentó un incremento significativo de costo y precio de catálogo
 * meses después de haberse concretado la venta.
 */
export interface ProductCatalogEvolutionScenario {
  readonly productId: string;
  readonly historicalSaleDateUtc: string;
  /** Snapshot inmutable al momento de la venta */
  readonly historicalSnapshot: {
    readonly salePrice: string;
    readonly unitCost: string;
    readonly quantity: number;
  };
  /** Precios y costos actuales del catálogo (revaluados por inflación / proveedor) */
  readonly currentCatalog: {
    readonly currentPrice: string;
    readonly currentCost: string;
  };
  readonly orderInput: HistoricalOrderCostInput;
  readonly expectedValidCOGS: string;
  readonly prohibitedCatalogCOGS: string;
}

export const productCatalogEvolutionFixture: ProductCatalogEvolutionScenario = {
  productId: 'prod-laptop-workstation',
  historicalSaleDateUtc: '2026-03-15T14:30:00.000Z',
  historicalSnapshot: {
    salePrice: '1200.00',
    unitCost: '750.00',
    quantity: 2,
  },
  currentCatalog: {
    currentPrice: '1650.00',
    currentCost: '1100.00', // Incremento de $350 por unidad
  },
  orderInput: {
    orderId: 'ord-historical-evolution-001',
    netRevenueWithoutTax: '2400.00',
    lines: [
      {
        id: 'line-evol-1',
        kind: LineItemKind.PRODUCT,
        quantity: 2,
        netUnitPriceSnapshot: '1200.00',
        unitCostSnapshot: '750.00',
      },
    ],
  },
  // Costo legítimo histórico: 2 * $750.00 = $1,500.00 (Margen: 37.50%)
  expectedValidCOGS: '1500.00',
  // Costo prohibido distorsionado si se consultara el catálogo actual: 2 * $1,100.00 = $2,200.00 (Margen: 8.33%)
  prohibitedCatalogCOGS: '2200.00',
};

/**
 * Fixture 2: Ventas con Costos Faltantes o Incompletos (Data Quality Breach).
 * Orden con 3 líneas de venta, donde 1 de ellas carece de snapshot de costo.
 */
export interface IncompleteCostSalesScenario {
  readonly orderInput: HistoricalOrderCostInput;
  readonly expectedTotalLines: number;
  readonly expectedValidLines: number;
  readonly expectedMissingLines: number;
  readonly expectedCoverageRatio: string;
  readonly expectedReason: string;
}

export const incompleteCostSalesFixture: IncompleteCostSalesScenario = {
  orderInput: {
    orderId: 'ord-incomplete-costs-002',
    netRevenueWithoutTax: '950.00',
    lines: [
      {
        id: 'line-inc-1',
        kind: LineItemKind.PRODUCT,
        quantity: 1,
        netUnitPriceSnapshot: '300.00',
        unitCostSnapshot: '180.00', // Válido
      },
      {
        id: 'line-inc-2',
        kind: LineItemKind.PRODUCT,
        quantity: 2,
        netUnitPriceSnapshot: '250.00',
        unitCostSnapshot: '150.00', // Válido
      },
      {
        id: 'line-inc-3',
        kind: LineItemKind.PRODUCT,
        quantity: 1,
        netUnitPriceSnapshot: '150.00',
        unitCostSnapshot: null, // INCOMPLETO / FALTANTE
      },
    ],
  },
  expectedTotalLines: 3,
  expectedValidLines: 2,
  expectedMissingLines: 1,
  expectedCoverageRatio: '66.67%',
  expectedReason: 'HISTORICAL_COST_UNAVAILABLE',
};

/**
 * Fixture 3: Servicios POS sin Política Aprobada vs con Política Formal Registrada.
 */
export interface PosServicePolicyScenario {
  readonly serviceLineId: string;
  readonly serviceName: string;
  readonly approvedPolicy: CostAccountingPolicy;
  readonly orderInputWithoutPolicy: HistoricalOrderCostInput;
  readonly orderInputWithPolicy: HistoricalOrderCostInput;
}

export const posServicePolicyFixture: PosServicePolicyScenario = {
  serviceLineId: 'serv-pos-delivery-001',
  serviceName: 'Flete de Envío Express POS',
  approvedPolicy: {
    allowZeroCostServices: true,
    approvedPolicyReference: 'POL-CONTABLE-IFRS15-POS-2024-V2',
  },
  orderInputWithoutPolicy: {
    orderId: 'ord-pos-serv-unapproved',
    netRevenueWithoutTax: '450.00',
    accountingPolicy: {
      allowZeroCostServices: false, // Sin aprobación contable
    },
    lines: [
      {
        id: 'prod-item-1',
        kind: LineItemKind.PRODUCT,
        quantity: 1,
        netUnitPriceSnapshot: '400.00',
        unitCostSnapshot: '220.00',
      },
      {
        id: 'serv-pos-delivery-001',
        kind: LineItemKind.SERVICE,
        quantity: 1,
        netUnitPriceSnapshot: '50.00',
        unitCostSnapshot: null,
      },
    ],
  },
  orderInputWithPolicy: {
    orderId: 'ord-pos-serv-approved',
    netRevenueWithoutTax: '450.00',
    accountingPolicy: {
      allowZeroCostServices: true,
      approvedPolicyReference: 'POL-CONTABLE-IFRS15-POS-2024-V2',
    },
    lines: [
      {
        id: 'prod-item-1',
        kind: LineItemKind.PRODUCT,
        quantity: 1,
        netUnitPriceSnapshot: '400.00',
        unitCostSnapshot: '220.00',
      },
      {
        id: 'serv-pos-delivery-001',
        kind: LineItemKind.SERVICE,
        quantity: 1,
        netUnitPriceSnapshot: '50.00',
        unitCostSnapshot: null,
      },
    ],
  },
};

/**
 * Fixture 4: Devoluciones Masivas con Ingreso Neto Cero o Negativo.
 */
export interface MassiveReturnsScenario {
  readonly zeroRevenueOrder: HistoricalOrderCostInput;
  readonly negativeRevenueOrder: HistoricalOrderCostInput;
}

export const massiveReturnsFixture: MassiveReturnsScenario = {
  // Caso 4A: Devoluciones exactamente iguales a los ingresos devengados (Net Revenue = 0.00)
  zeroRevenueOrder: {
    orderId: 'ord-massive-refund-zero',
    netRevenueWithoutTax: '500.00',
    refundAmountWithoutTax: '500.00',
    lines: [
      {
        id: 'line-ret-1',
        kind: LineItemKind.PRODUCT,
        quantity: 5,
        netUnitPriceSnapshot: '100.00',
        unitCostSnapshot: '60.00',
        returnedQuantity: 5, // Todas las unidades fueron reingresadas al inventario
      },
    ],
  },
  // Caso 4B: Reembolsos compensatorios superiores al valor original neto (Net Revenue < 0.00)
  negativeRevenueOrder: {
    orderId: 'ord-massive-refund-negative',
    netRevenueWithoutTax: '500.00',
    refundAmountWithoutTax: '650.00', // Reembolso superior por indemnización comercial
    lines: [
      {
        id: 'line-ret-2',
        kind: LineItemKind.PRODUCT,
        quantity: 5,
        netUnitPriceSnapshot: '100.00',
        unitCostSnapshot: '60.00',
      },
    ],
  },
};
