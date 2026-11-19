import { Injectable, Logger } from '@nestjs/common';
import Decimal from 'decimal.js';
import { toSafeDecimal } from '../utils/metric-calculator.util';

/**
 * Configuración decimal de alta precisión financiera (28 dígitos significativos, ROUND_HALF_UP).
 */
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Clasificación de la naturaleza de la línea de pedido para propósitos contables y de inventario.
 */
export enum LineItemKind {
  /** Mercancía física sujeta a control de existencias y valuación de costo histórico */
  PRODUCT = 'PRODUCT',
  /** Conceptos intangibles (servicios POS, fletes, armados, garantías) */
  SERVICE = 'SERVICE',
}

/**
 * Política contable oficial para la gestión de costos de servicios e integridad de datos.
 */
export interface CostAccountingPolicy {
  /**
   * Permite asumir costo 0.00 en servicios de POS únicamente si existe política contable aprobada.
   * Si es false o no está aprobada, las líneas SERVICE sin costo snapshot explícito se tratan como costo faltante/no auditado.
   */
  readonly allowZeroCostServices?: boolean;

  /**
   * Identificador o evidencia formal del documento/política contable aprobada en la base de datos.
   * Requerido si allowZeroCostServices es true.
   */
  readonly approvedPolicyReference?: string | null;

  /**
   * Código de motivo a emitir cuando faltan snapshots de costo.
   * Por defecto: 'HISTORICAL_COST_UNAVAILABLE'.
   */
  readonly missingCostReason?: string;
}

/**
 * Entrada de datos para la evaluación del costo de una línea individual de venta.
 */
export interface OrderLineItemCostInput {
  readonly id: string;
  readonly kind?: LineItemKind | string | null;
  readonly quantity: number;
  readonly netUnitPriceSnapshot: number | string | Decimal;
  readonly unitCostSnapshot?: number | string | Decimal | null;
  readonly subtotalAmount?: number | string | Decimal | null;
  /** Indica si esta línea fue devuelta total o parcialmente */
  readonly returnedQuantity?: number | null;
  /** Evidencia de política contable aprobada a nivel de línea para servicios POS */
  readonly hasApprovedZeroCostPolicy?: boolean;
}

/**
 * Entrada consolidada de una orden para el cálculo del margen bruto.
 */
export interface HistoricalOrderCostInput {
  readonly orderId: string;
  readonly netRevenueWithoutTax: number | string | Decimal;
  readonly refundAmountWithoutTax?: number | string | Decimal | null;
  readonly lines: ReadonlyArray<OrderLineItemCostInput>;
  /** Política contable aplicable a la orden */
  readonly accountingPolicy?: CostAccountingPolicy | null;
}

/**
 * Resultado de la auditoría de integridad sobre los snapshots de costo histórico y calidad de datos.
 */
export interface HistoricalCostAuditResult {
  readonly totalLinesCount: number;
  readonly productLinesCount: number;
  readonly serviceLinesCount: number;
  readonly linesWithValidSnapshot: number;
  readonly linesMissingSnapshot: number;
  readonly missingSnapshotLineIds: ReadonlyArray<string>;
  readonly hasCompleteSnapshots: boolean;
  /** Ratio de cobertura porcentual formateado ('xx.xx%') */
  readonly coverageRatio: string;
  /** Ratio de cobertura numérico [0, 1] */
  readonly coverageRatioValue: number;
  /** Indica si se aplicó una política contable formalmente aprobada para servicios */
  readonly servicePolicyApplied: boolean;
  readonly auditMessage: string;
}

/**
 * Estructura de valor del Margen Bruto con métrica y ratio de cobertura de calidad de datos.
 */
export interface GrossMarginValue {
  readonly value: string | null;
  readonly coverageRatio: string;
}

/**
 * Resultado formal del cálculo del Margen Bruto y Costo de Ventas Histórico (COGS).
 */
export interface GrossMarginCalculationResult {
  /** Indica si la métrica es auditable y computable sin violar las normas contables */
  readonly isAvailable: boolean;
  /** Ingreso neto devengado sin impuestos (Net Revenue without Tax) */
  readonly netRevenueWithoutTax: string;
  /** Costo histórico de la mercancía vendida (Historical COGS) */
  readonly historicalCOGS: string;
  /** Utilidad bruta monetaria (Gross Profit = Net Revenue - Historical COGS) */
  readonly grossProfit: string;
  /** Margen bruto porcentual: ((Net Revenue - COGS) / Net Revenue) * 100 */
  readonly grossMarginPercentage: string | null;
  /** Estructura con valor y ratio de cobertura analítica */
  readonly grossMargin: GrossMarginValue;
  /** Ratio de cobertura global de costos fiables */
  readonly coverageRatio: string;
  /** Razón explicativa en caso de indisponibilidad contable */
  readonly reason: string | null;
  /** Dictamen de auditoría de snapshots */
  readonly audit: HistoricalCostAuditResult;
}

/**
 * Opciones para parametrizar el cálculo de margen bruto y calidad de datos.
 */
export interface GrossMarginOptions {
  readonly scale?: number;
  readonly percentageScale?: number;
  readonly policy?: CostAccountingPolicy;
}

/**
 * Servicio Especializado en Costos Históricos, Valuación del Margen Bruto y Calidad de Datos Financieros.
 *
 * POLÍTICA Y REGLAS CONTABLES (NIIF 15 / ADR-008 / Quality Audit):
 * 1. Prohibición de Precios de Catálogo Actuales: Queda estrictamente prohibido consultar o utilizar
 *    el precio o costo vigente en la tabla `products` o `inventories` para reconstruir ventas pasadas.
 *    El costo DEBE provenir de un snapshot inmutable (`unitCostSnapshot`) congelado al emitirse la venta.
 * 2. Servicios POS y Políticas Aprobadas: No se asume un costo directo de cero para servicios del POS
 *    salvo que exista evidencia formal y una política contable aprobada en la base de datos (`allowZeroCostServices: true`
 *    con `approvedPolicyReference`). En ausencia de política, se computa como costo incompleto.
 * 3. Manejo de Datos Incompletos: Si faltan snapshots válidos, el sistema retorna `grossMargin.value = null`,
 *    `reason: 'HISTORICAL_COST_UNAVAILABLE'` y un ratio de cobertura (`coverageRatio`).
 * 4. Ajuste Proporcional por Devoluciones: Deduce las devoluciones efectivas del ingreso neto y del COGS.
 * 5. Salvaguarda de Ingreso Neto Cero o Negativo: Si las devoluciones igualan o superan las ventas brutas,
 *    el sistema previene divisiones por cero retornando `reason: 'ZERO_NET_REVENUE'` o `'NEGATIVE_NET_REVENUE'`.
 */
@Injectable()
export class HistoricalCostCalculatorService {
  private readonly logger = new Logger(HistoricalCostCalculatorService.name);

  public static readonly DEFAULT_SCALE = 2;
  public static readonly DEFAULT_PERCENTAGE_SCALE = 2;
  public static readonly DEFAULT_MISSING_COST_REASON =
    'HISTORICAL_COST_UNAVAILABLE';

  /**
   * Audita la presencia, integridad y cobertura de los snapshots de costo histórico en las líneas de pedido.
   */
  public auditCostSnapshots(
    lines: ReadonlyArray<OrderLineItemCostInput>,
    policy?: CostAccountingPolicy | null,
  ): HistoricalCostAuditResult {
    let productLinesCount = 0;
    let serviceLinesCount = 0;
    let linesWithValidSnapshot = 0;
    let servicePolicyApplied = false;
    const missingSnapshotLineIds: string[] = [];

    const hasGlobalServicePolicy = Boolean(
      policy?.allowZeroCostServices === true && policy?.approvedPolicyReference,
    );

    for (const line of lines) {
      const normalizedKind = String(
        line.kind ?? LineItemKind.PRODUCT,
      ).toUpperCase();
      const costDec = toSafeDecimal(line.unitCostSnapshot);

      if (normalizedKind === LineItemKind.SERVICE) {
        serviceLinesCount++;

        // Si tiene un snapshot de costo numérico explícito
        if (costDec !== null && !costDec.isNaN()) {
          linesWithValidSnapshot++;
        } else {
          // No tiene snapshot de costo. Verificar si existe política contable formalmente aprobada
          const hasLinePolicy = Boolean(line.hasApprovedZeroCostPolicy);
          if (hasGlobalServicePolicy || hasLinePolicy) {
            linesWithValidSnapshot++;
            servicePolicyApplied = true;
          } else {
            // Regla de Auditoría: No asumir costo cero para servicios sin política aprobada
            missingSnapshotLineIds.push(line.id);
          }
        }
        continue;
      }

      productLinesCount++;

      // Verificación de existencia de snapshot de costo en productos físicos
      if (costDec !== null && !costDec.isNaN() && costDec.isPositive()) {
        linesWithValidSnapshot++;
      } else if (costDec !== null && costDec.isZero()) {
        // Costo cero explícito verificado (bonificación o muestra)
        linesWithValidSnapshot++;
      } else {
        missingSnapshotLineIds.push(line.id);
      }
    }

    const totalLinesCount = lines.length;
    const linesMissingSnapshot = missingSnapshotLineIds.length;
    const hasCompleteSnapshots = linesMissingSnapshot === 0;

    // Cálculo del ratio de cobertura de costos confiables
    const coverageRatioValue =
      totalLinesCount > 0
        ? new Decimal(linesWithValidSnapshot)
            .dividedBy(totalLinesCount)
            .toNumber()
        : 1.0;
    const coverageRatio = `${(coverageRatioValue * 100).toFixed(2)}%`;

    let auditMessage: string;
    if (productLinesCount === 0 && serviceLinesCount > 0) {
      if (hasCompleteSnapshots) {
        auditMessage =
          'Servicios evaluados con política contable formal aprobada.';
      } else {
        auditMessage =
          'Servicios sin política contable formal aprobada en base de datos; costos no verificados.';
      }
    } else if (hasCompleteSnapshots) {
      auditMessage =
        'Snapshots de costo histórico completos y verificados en todas las líneas.';
    } else {
      auditMessage = `Inconsistencia contable: ${linesMissingSnapshot} de ${totalLinesCount} línea(s) carecen de unitCostSnapshot válido. Cobertura: ${coverageRatio}.`;
    }

    return Object.freeze({
      totalLinesCount,
      productLinesCount,
      serviceLinesCount,
      linesWithValidSnapshot,
      linesMissingSnapshot,
      missingSnapshotLineIds: Object.freeze(missingSnapshotLineIds),
      hasCompleteSnapshots,
      coverageRatio,
      coverageRatioValue,
      servicePolicyApplied,
      auditMessage,
    });
  }

  /**
   * Calcula el Margen Bruto Oficial aplicando la política de calidad de datos, salvaguardas de denominadores
   * y deducción de devoluciones.
   */
  public calculateGrossMargin(
    order: HistoricalOrderCostInput,
    options: GrossMarginOptions = {},
  ): GrossMarginCalculationResult {
    const scale =
      options.scale ?? HistoricalCostCalculatorService.DEFAULT_SCALE;
    const percentageScale =
      options.percentageScale ??
      HistoricalCostCalculatorService.DEFAULT_PERCENTAGE_SCALE;

    const effectivePolicy = order.accountingPolicy ?? options.policy ?? null;
    const missingReason =
      effectivePolicy?.missingCostReason ??
      HistoricalCostCalculatorService.DEFAULT_MISSING_COST_REASON;

    const audit = this.auditCostSnapshots(order.lines, effectivePolicy);

    const netRevenueDec =
      toSafeDecimal(order.netRevenueWithoutTax) ?? new Decimal(0);
    const refundDec =
      toSafeDecimal(order.refundAmountWithoutTax) ?? new Decimal(0);

    // Ingreso neto devengado tras devoluciones
    const effectiveNetRevenueDec = netRevenueDec.minus(refundDec);

    // 1. REGLA DE ORO CONTABLE Y CALIDAD DE DATOS: Faltan costos o no hay política aprobada
    if (!audit.hasCompleteSnapshots) {
      return Object.freeze({
        isAvailable: false,
        netRevenueWithoutTax: effectiveNetRevenueDec.toFixed(scale),
        historicalCOGS: '0.00',
        grossProfit: '0.00',
        grossMarginPercentage: null,
        grossMargin: Object.freeze({
          value: null,
          coverageRatio: audit.coverageRatio,
        }),
        coverageRatio: audit.coverageRatio,
        reason: missingReason,
        audit,
      });
    }

    // 2. Acumulación del Costo de Ventas Histórico (COGS)
    let totalCogsDec = new Decimal(0);
    let returnedCogsDec = new Decimal(0);

    for (const line of order.lines) {
      const normalizedKind = String(
        line.kind ?? LineItemKind.PRODUCT,
      ).toUpperCase();
      if (normalizedKind === LineItemKind.SERVICE) {
        // Si tiene costo explícito snapshot, se suma; si aplica política de costo cero, aporta 0
        const serviceCostDec = toSafeDecimal(line.unitCostSnapshot);
        if (
          serviceCostDec &&
          !serviceCostDec.isNaN() &&
          serviceCostDec.isPositive()
        ) {
          const qtyDec = new Decimal(Math.max(0, line.quantity));
          totalCogsDec = totalCogsDec.plus(qtyDec.times(serviceCostDec));
        }
        continue;
      }

      const unitCostDec =
        toSafeDecimal(line.unitCostSnapshot) ?? new Decimal(0);
      const qtyDec = new Decimal(Math.max(0, line.quantity));
      const lineCogs = qtyDec.times(unitCostDec);
      totalCogsDec = totalCogsDec.plus(lineCogs);

      // Deducción de costo histórico por devolución física de unidades
      if (line.returnedQuantity && line.returnedQuantity > 0) {
        const returnedQtyDec = new Decimal(
          Math.min(line.quantity, line.returnedQuantity),
        );
        const returnedLineCogs = returnedQtyDec.times(unitCostDec);
        returnedCogsDec = returnedCogsDec.plus(returnedLineCogs);
      }
    }

    // Si hubo reembolso monetario global pero no se especificaron renglones devueltos:
    // deducción proporcional de costo: COGS * (refund / netRevenue)
    if (
      returnedCogsDec.isZero() &&
      refundDec.greaterThan(0) &&
      netRevenueDec.greaterThan(0)
    ) {
      const refundRatio = refundDec.dividedBy(netRevenueDec);
      returnedCogsDec = totalCogsDec.times(refundRatio);
    }

    // COGS histórico ajustado por devoluciones
    const adjustedCogsDec = Decimal.max(0, totalCogsDec.minus(returnedCogsDec));

    // 3. Utilidad Bruta (Gross Profit)
    const grossProfitDec = effectiveNetRevenueDec.minus(adjustedCogsDec);

    // 4. Salvaguardas ante Ingreso Neto Cero o Negativo (Devoluciones masivas)
    if (effectiveNetRevenueDec.isNegative()) {
      return Object.freeze({
        isAvailable: false,
        netRevenueWithoutTax: effectiveNetRevenueDec.toFixed(scale),
        historicalCOGS: adjustedCogsDec.toFixed(scale),
        grossProfit: grossProfitDec.toFixed(scale),
        grossMarginPercentage: null,
        grossMargin: Object.freeze({
          value: null,
          coverageRatio: audit.coverageRatio,
        }),
        coverageRatio: audit.coverageRatio,
        reason: 'NEGATIVE_NET_REVENUE',
        audit,
      });
    }

    if (effectiveNetRevenueDec.isZero()) {
      return Object.freeze({
        isAvailable: true,
        netRevenueWithoutTax: effectiveNetRevenueDec.toFixed(scale),
        historicalCOGS: adjustedCogsDec.toFixed(scale),
        grossProfit: grossProfitDec.toFixed(scale),
        grossMarginPercentage: null,
        grossMargin: Object.freeze({
          value: null,
          coverageRatio: audit.coverageRatio,
        }),
        coverageRatio: audit.coverageRatio,
        reason: 'ZERO_NET_REVENUE',
        audit,
      });
    }

    // 5. Margen Bruto Porcentual: ((Net Revenue - COGS) / Net Revenue) * 100
    const marginRatioDec = grossProfitDec
      .dividedBy(effectiveNetRevenueDec)
      .times(100);
    const roundedMarginPercentage = marginRatioDec.toFixed(percentageScale);
    const formattedMargin = `${roundedMarginPercentage}%`;

    return Object.freeze({
      isAvailable: true,
      netRevenueWithoutTax: effectiveNetRevenueDec.toFixed(scale),
      historicalCOGS: adjustedCogsDec.toFixed(scale),
      grossProfit: grossProfitDec.toFixed(scale),
      grossMarginPercentage: formattedMargin,
      grossMargin: Object.freeze({
        value: formattedMargin,
        coverageRatio: audit.coverageRatio,
      }),
      coverageRatio: audit.coverageRatio,
      reason: null,
      audit,
    });
  }
}
