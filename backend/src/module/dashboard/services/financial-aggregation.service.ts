import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { SelectQueryBuilder, DataSource, ValueTransformer } from 'typeorm';
import { Transform } from 'class-transformer';
import Decimal from 'decimal.js';
import { Order } from '../../orders/entities/order.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';

/**
 * Configuración de precisión contable global:
 * 28 dígitos significativos con redondeo comercial/financiero estándar ROUND_HALF_UP.
 */
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -7,
  toExpPos: 21,
});

/**
 * Régimen tributario aplicable para el tratamiento del Impuesto al Valor Agregado (IVA).
 */
export enum TaxRegime {
  /** Precios transaccionales incluyen IVA (estándar El Salvador 13% B2C) */
  TAX_INCLUDED = 'TAX_INCLUDED',
  /** El impuesto se calcula y adiciona por encima del subtotal neto */
  TAX_EXCLUDED = 'TAX_EXCLUDED',
}

/**
 * Modo de tratamiento ante transacciones con divisas cruzadas no soportadas.
 */
export enum CurrencyHandlingMode {
  /** Interrumpe el cálculo lanzando CurrencyMismatchException */
  STRICT_REJECT = 'STRICT_REJECT',
  /** Aísla las transacciones foráneas en una lista de cuarentena auditable */
  ISOLATE_RECORD = 'ISOLATE_RECORD',
}

/**
 * Error de inconsistencia cambiaria por detección de divisas cruzadas sin paridad oficial.
 */
export class CurrencyMismatchException extends BadRequestException {
  constructor(
    detectedCurrency: string,
    expectedCurrency: string,
    transactionId?: string,
  ) {
    super(
      `Discrepancia cambiaria financiera: Transacción ${
        transactionId ? `'${transactionId}' ` : ''
      }registra divisa '${detectedCurrency}', la cual difiere de la moneda base del sistema '${expectedCurrency}'. Se prohíbe la agregación multidivisa sin tasa de cambio oficial documentada.`,
    );
  }
}

/**
 * Transformador de persistencia TypeORM para columnas NUMERIC / DECIMAL en PostgreSQL.
 *
 * Garantiza:
 * 1. En escritura a base de datos (`to`): Guarda strings exactos sin artefactos flotantes.
 * 2. En lectura (`from`): Retorna siempre una cadena de texto formateada con escala fija (ej. "1250.50"),
 *    evitando que el driver o motor convierta el valor a `number` IEEE 754.
 */
export class DecimalStringTransformer implements ValueTransformer {
  constructor(private readonly scale: number = 2) {}

  public to(
    value: string | Decimal | number | null | undefined,
  ): string | null {
    if (value === null || value === undefined) return null;
    const dec = toSafeDecimal(value);
    return dec ? dec.toFixed(this.scale) : null;
  }

  public from(value: string | number | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const dec = toSafeDecimal(value);
    return dec ? dec.toFixed(this.scale) : null;
  }
}

/**
 * Instancia reutilizable del transformador TypeORM para precisión estándar a 2 decimales.
 */
export const decimalString2ScaleTransformer = new DecimalStringTransformer(2);

/**
 * Decorador de serialización para DTOs NestJS / class-transformer.
 * Asegura que cualquier propiedad monetaria enviada en el JSON de respuesta sea emitida
 * estrictamente como cadena de texto de precisión controlada (evitando `number` flotante).
 */
export function ToDecimalString(scale: number = 2): PropertyDecorator {
  return Transform(({ value }) => {
    if (value === null || value === undefined) return null;
    const dec = toSafeDecimal(value);
    return dec ? dec.toFixed(scale) : null;
  });
}

/**
 * Registro transaccional individual de entrada para la agregación financiera.
 */
export interface FinancialTransactionRecord {
  readonly id: string;
  readonly currency: string;
  readonly capturedGross: number | string | Decimal;
  readonly orderDiscount?: number | string | Decimal | null;
  readonly itemDiscounts?: number | string | Decimal | null;
  readonly taxAmount?: number | string | Decimal | null;
  readonly deliveryCost?: number | string | Decimal | null;
  readonly capturedAt?: Date | string | null;
}

/**
 * Parámetros de configuración para el motor de cálculo contable.
 */
export interface FinancialCalculationOptions {
  /** Moneda base esperada (predeterminada: 'USD') */
  readonly baseCurrency?: string;
  /** Política ante divisas no coincidentes (predeterminada: STRICT_REJECT) */
  readonly currencyHandlingMode?: CurrencyHandlingMode;
  /** Régimen de imposición fiscal (predeterminado: TAX_INCLUDED) */
  readonly taxRegime?: TaxRegime;
  /** Tasa general de impuesto (predeterminada: 0.13 = 13% El Salvador) */
  readonly taxRate?: number | string | Decimal;
  /** Escala o cantidad de decimales para la serialización (predeterminado: 2) */
  readonly scale?: number;
}

/**
 * Registro de auditoría de transacciones aisladas por divisa no coincidente.
 */
export interface IsolatedCurrencyRecord {
  readonly id: string;
  readonly currency: string;
  readonly amount: string;
  readonly reason: string;
}

/**
 * Resumen consolidado del motor de cálculo financiero en cadenas de texto JSON seguras.
 */
export interface FinancialSummaryResult {
  /** Suma total de capturas efectivamente cobradas (IVA incluido en régimen TAX_INCLUDED) */
  readonly collectedGross: string;
  /** Total de rebajas y promociones aplicadas (orden + ítems) */
  readonly discounts: string;
  /** Impuestos recaudados (Débito fiscal IVA) */
  readonly tax: string;
  /** Ingreso neto devengado: collectedGross - discounts - tax */
  readonly netRevenue: string;
  /** Moneda base certificada */
  readonly baseCurrency: string;
  /** Cantidad total de órdenes contabilizadas */
  readonly salesCount: number;
  /** Régimen fiscal aplicado */
  readonly taxRegime: TaxRegime;
  /** Tasa de impuesto aplicada (ej. "0.13") */
  readonly taxRate: string;
  /** Certificación de balance matemático contable (collectedGross = netRevenue + discounts + tax) */
  readonly isReconciled: boolean;
  /** Desglose analítico de deducciones */
  readonly breakdown: {
    readonly orderLevelDiscounts: string;
    readonly itemLevelDiscounts: string;
    readonly deliveryCosts: string;
  };
  /** Registros en cuarentena por divisa no admitida (si mode === ISOLATE_RECORD) */
  readonly isolatedRecords?: ReadonlyArray<IsolatedCurrencyRecord>;
}

/**
 * Parámetros para consultas agregadas directas en PostgreSQL mediante TypeORM.
 */
export interface FinancialDatabaseAggregationOptions {
  readonly startUtc: Date;
  readonly endUtcExclusive: Date;
  readonly branchId?: string | null;
  readonly baseCurrency?: string;
  readonly taxRegime?: TaxRegime;
  readonly taxRate?: number | string;
}

/**
 * Estructura de salida cruda de la base de datos PostgreSQL con tipos físicos NUMERIC.
 */
export interface DatabaseAggregationRaw {
  readonly collectedGross: string | null;
  readonly orderDiscounts: string | null;
  readonly deliveryCosts: string | null;
  readonly salesCount: string | null;
}

/**
 * Auxiliar para convertir cualquier valor a Decimal sin artefactos flotantes.
 */
export function toSafeDecimal(
  value: number | string | Decimal | null | undefined,
): Decimal | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Decimal) return value.isNaN() ? null : value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return new Decimal(value.toString());
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    try {
      const dec = new Decimal(trimmed);
      return dec.isNaN() ? null : dec;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Motor de Agregación Matemática y Precisión Decimal Financiera.
 *
 * Responsabilidades:
 * 1. Implementación de fórmulas contables:
 *    - `collectedGross`: Suma total de pagos capturados.
 *    - `discounts`: Total de descuentos a nivel de orden e ítem.
 *    - `tax`: Débito fiscal IVA discriminado según régimen fiscal.
 *    - `netRevenue`: `collectedGross - discounts - tax`.
 * 2. Blindaje Multidivisa: Validación estricta de divisa base (default 'USD').
 * 3. Precisión Numérica Absoluta: Aritmética pura con Decimal.js (28 dígitos de precisión)
 *    y serialización en cadenas de texto JSON para erradicar errores IEEE 754 de punto flotante.
 */
@Injectable()
export class FinancialAggregationService {
  private readonly logger = new Logger(FinancialAggregationService.name);

  public static readonly DEFAULT_CURRENCY = 'USD';
  public static readonly DEFAULT_TAX_RATE = new Decimal('0.13'); // 13% IVA en El Salvador
  public static readonly DEFAULT_SCALE = 2;

  /**
   * Ejecuta el cálculo contable completo sobre un conjunto de transacciones en memoria.
   */
  public aggregateFinancialRecords(
    records: ReadonlyArray<FinancialTransactionRecord>,
    options: FinancialCalculationOptions = {},
  ): FinancialSummaryResult {
    const baseCurrency = (
      options.baseCurrency ?? FinancialAggregationService.DEFAULT_CURRENCY
    ).toUpperCase();
    const currencyMode =
      options.currencyHandlingMode ?? CurrencyHandlingMode.STRICT_REJECT;
    const taxRegime = options.taxRegime ?? TaxRegime.TAX_INCLUDED;
    const scale = options.scale ?? FinancialAggregationService.DEFAULT_SCALE;

    const taxRateDec =
      options.taxRate !== undefined
        ? (toSafeDecimal(options.taxRate) ??
          FinancialAggregationService.DEFAULT_TAX_RATE)
        : FinancialAggregationService.DEFAULT_TAX_RATE;

    if (taxRateDec.isNegative()) {
      throw new BadRequestException(
        'La tasa de impuesto no puede ser negativa.',
      );
    }

    let collectedGrossDec = new Decimal(0);
    let orderDiscountsDec = new Decimal(0);
    let itemDiscountsDec = new Decimal(0);
    let deliveryCostsDec = new Decimal(0);
    let explicitTaxDec = new Decimal(0);
    let hasExplicitTax = false;
    let salesCount = 0;

    const isolatedRecords: IsolatedCurrencyRecord[] = [];

    for (const record of records) {
      const recCurrency = (record.currency ?? '').trim().toUpperCase();

      // 1. Validación de Moneda Base
      if (recCurrency !== baseCurrency) {
        if (currencyMode === CurrencyHandlingMode.STRICT_REJECT) {
          throw new CurrencyMismatchException(
            recCurrency || 'UNKNOWN',
            baseCurrency,
            record.id,
          );
        } else {
          isolatedRecords.push({
            id: record.id,
            currency: recCurrency || 'UNKNOWN',
            amount:
              toSafeDecimal(record.capturedGross)?.toFixed(scale) ?? '0.00',
            reason: `Divisa '${recCurrency}' no coincide con la moneda base '${baseCurrency}'. Transacción aislada para preservar consistencia contable.`,
          });
          continue; // No acumula el registro foráneo
        }
      }

      // 2. Acumulación con Aritmética de Alta Precisión
      const gross = toSafeDecimal(record.capturedGross) ?? new Decimal(0);
      const ordDisc = toSafeDecimal(record.orderDiscount) ?? new Decimal(0);
      const itmDisc = toSafeDecimal(record.itemDiscounts) ?? new Decimal(0);
      const delivCost = toSafeDecimal(record.deliveryCost) ?? new Decimal(0);

      collectedGrossDec = collectedGrossDec.plus(gross);
      orderDiscountsDec = orderDiscountsDec.plus(ordDisc);
      itemDiscountsDec = itemDiscountsDec.plus(itmDisc);
      deliveryCostsDec = deliveryCostsDec.plus(delivCost);

      if (record.taxAmount !== undefined && record.taxAmount !== null) {
        hasExplicitTax = true;
        const taxVal = toSafeDecimal(record.taxAmount) ?? new Decimal(0);
        explicitTaxDec = explicitTaxDec.plus(taxVal);
      }

      salesCount++;
    }

    // 3. Consolidación de Descuentos Totales
    const totalDiscountsDec = orderDiscountsDec.plus(itemDiscountsDec);

    // 4. Determinación del Impuesto (Tax) y del Ingreso Neto (Net Revenue)
    let taxDec: Decimal;
    let netRevenueDec: Decimal;

    if (taxRegime === TaxRegime.TAX_INCLUDED) {
      /**
       * RÉGIMEN TAX_INCLUDED (IVA Incluido - NIIF 15 / El Salvador 13%):
       *
       * El total cobrado (collectedGross) ya incluye el débito fiscal IVA sobre la mercancía.
       * - Base Imponible = (collectedGross - deliveryCosts - totalDiscounts) / (1 + taxRate)
       * - Tax (IVA Recaudado) = (collectedGross - deliveryCosts - totalDiscounts) - Base Imponible
       * - netRevenue = collectedGross - totalDiscounts - Tax
       */
      if (hasExplicitTax) {
        taxDec = explicitTaxDec;
      } else {
        const taxableGross = Decimal.max(
          0,
          collectedGrossDec.minus(deliveryCostsDec).minus(totalDiscountsDec),
        );
        if (taxRateDec.isZero()) {
          taxDec = new Decimal(0);
        } else {
          const taxableBase = taxableGross.dividedBy(
            new Decimal(1).plus(taxRateDec),
          );
          taxDec = taxableGross.minus(taxableBase);
        }
      }

      // Fórmula estándar requerida: netRevenue = collectedGross - discounts - tax
      netRevenueDec = collectedGrossDec.minus(totalDiscountsDec).minus(taxDec);
    } else {
      /**
       * RÉGIMEN TAX_EXCLUDED (Impuesto Añadido):
       *
       * El impuesto se recauda sobre la base imponible y se totaliza en collectedGross:
       * - Tax = taxAmount (o base imponible * taxRate)
       * - netRevenue = collectedGross - totalDiscounts - Tax
       */
      if (hasExplicitTax) {
        taxDec = explicitTaxDec;
      } else {
        const taxableBase = Decimal.max(
          0,
          collectedGrossDec.minus(totalDiscountsDec),
        );
        taxDec = taxableBase.times(taxRateDec);
      }

      netRevenueDec = collectedGrossDec.minus(totalDiscountsDec).minus(taxDec);
    }

    // 5. Redondeo controlado a la escala definida (ROUND_HALF_UP)
    const roundedGross = collectedGrossDec.toFixed(scale);
    const roundedDiscounts = totalDiscountsDec.toFixed(scale);
    const roundedTax = taxDec.toFixed(scale);
    const roundedNetRevenue = netRevenueDec.toFixed(scale);

    // 6. Conciliación Contable Cuadrada al Centavo
    // collectedGross == netRevenue + discounts + tax
    const sumComponents = new Decimal(roundedNetRevenue)
      .plus(new Decimal(roundedDiscounts))
      .plus(new Decimal(roundedTax));
    const isReconciled = sumComponents.equals(new Decimal(roundedGross));

    return Object.freeze({
      collectedGross: roundedGross,
      discounts: roundedDiscounts,
      tax: roundedTax,
      netRevenue: roundedNetRevenue,
      baseCurrency,
      salesCount,
      taxRegime,
      taxRate: taxRateDec.toFixed(4),
      isReconciled,
      breakdown: Object.freeze({
        orderLevelDiscounts: orderDiscountsDec.toFixed(scale),
        itemLevelDiscounts: itemDiscountsDec.toFixed(scale),
        deliveryCosts: deliveryCostsDec.toFixed(scale),
      }),
      ...(isolatedRecords.length > 0
        ? { isolatedRecords: Object.freeze(isolatedRecords) }
        : {}),
    });
  }

  /**
   * Configura una consulta TypeORM utilizando funciones de agregación sobre columnas
   * físicas PostgreSQL NUMERIC(14,2) y retornando strings para evitar pérdidas de precisión.
   */
  public buildDatabaseAggregationQuery(
    dataSource: DataSource,
    options: FinancialDatabaseAggregationOptions,
    aliases = { order: 'o', payment: 'p', delivery: 'd' },
  ): SelectQueryBuilder<Order> {
    const o = aliases.order;
    const p = aliases.payment;
    const d = aliases.delivery;

    const qb = dataSource
      .getRepository(Order)
      .createQueryBuilder(o)
      .innerJoin(Payment, p, `${p}.order_id = ${o}.id`)
      .select(
        `CAST(COALESCE(SUM(${p}.amount), 0) AS NUMERIC(14, 2))`,
        'collectedGross',
      )
      .addSelect(
        `CAST(COALESCE(SUM(${o}.discount_total), 0) AS NUMERIC(14, 2))`,
        'orderDiscounts',
      )
      .addSelect(
        `CAST(COALESCE(SUM(${o}.delivery_cost), 0) AS NUMERIC(14, 2))`,
        'deliveryCosts',
      )
      .addSelect(`COUNT(DISTINCT ${o}.id)`, 'salesCount')
      .where(`${p}.status = :approvedStatus`, {
        approvedStatus: PaymentStatus.APPROVED,
      })
      .andWhere(`${o}.status != :cancelledStatus`, {
        cancelledStatus: OrderStatus.CANCELLED,
      })
      .andWhere(`${p}.approved_at IS NOT NULL`)
      .andWhere(`${p}.approved_at >= :startUtc`, { startUtc: options.startUtc })
      .andWhere(`${p}.approved_at < :endUtcExclusive`, {
        endUtcExclusive: options.endUtcExclusive,
      });

    // Validación de divisa en base de datos si se especifica
    if (options.baseCurrency) {
      qb.andWhere(`${p}.currency = :baseCurrency`, {
        baseCurrency: options.baseCurrency.toUpperCase(),
      });
    }

    if (options.branchId) {
      qb.innerJoin(`${o}.delivery`, d).andWhere(`${d}.branch_id = :branchId`, {
        branchId: options.branchId,
      });
    }

    return qb;
  }

  /**
   * Ejecuta la agregación contable directamente en PostgreSQL y serializa los resultados
   * con precisión decimal certificada.
   */
  public async aggregateFromDatabase(
    dataSource: DataSource,
    options: FinancialDatabaseAggregationOptions,
  ): Promise<FinancialSummaryResult> {
    const qb = this.buildDatabaseAggregationQuery(dataSource, options);
    const raw = await qb.getRawOne<DatabaseAggregationRaw>();

    const baseCurrency = (
      options.baseCurrency ?? FinancialAggregationService.DEFAULT_CURRENCY
    ).toUpperCase();
    const taxRegime = options.taxRegime ?? TaxRegime.TAX_INCLUDED;
    const taxRateDec =
      options.taxRate !== undefined
        ? (toSafeDecimal(options.taxRate) ??
          FinancialAggregationService.DEFAULT_TAX_RATE)
        : FinancialAggregationService.DEFAULT_TAX_RATE;

    const grossDec = toSafeDecimal(raw?.collectedGross) ?? new Decimal(0);
    const discountsDec = toSafeDecimal(raw?.orderDiscounts) ?? new Decimal(0);
    const deliveryDec = toSafeDecimal(raw?.deliveryCosts) ?? new Decimal(0);
    const salesCount = parseInt(raw?.salesCount ?? '0', 10);

    let taxDec: Decimal;
    if (taxRegime === TaxRegime.TAX_INCLUDED) {
      const taxableGross = Decimal.max(
        0,
        grossDec.minus(deliveryDec).minus(discountsDec),
      );
      if (taxRateDec.isZero()) {
        taxDec = new Decimal(0);
      } else {
        const taxableBase = taxableGross.dividedBy(
          new Decimal(1).plus(taxRateDec),
        );
        taxDec = taxableGross.minus(taxableBase);
      }
    } else {
      const taxableBase = Decimal.max(0, grossDec.minus(discountsDec));
      taxDec = taxableBase.times(taxRateDec);
    }

    const netRevenueDec = grossDec.minus(discountsDec).minus(taxDec);

    const roundedGross = grossDec.toFixed(
      FinancialAggregationService.DEFAULT_SCALE,
    );
    const roundedDiscounts = discountsDec.toFixed(
      FinancialAggregationService.DEFAULT_SCALE,
    );
    const roundedTax = taxDec.toFixed(
      FinancialAggregationService.DEFAULT_SCALE,
    );
    const roundedNetRevenue = netRevenueDec.toFixed(
      FinancialAggregationService.DEFAULT_SCALE,
    );

    const sumComponents = new Decimal(roundedNetRevenue)
      .plus(new Decimal(roundedDiscounts))
      .plus(new Decimal(roundedTax));
    const isReconciled = sumComponents.equals(new Decimal(roundedGross));

    return Object.freeze({
      collectedGross: roundedGross,
      discounts: roundedDiscounts,
      tax: roundedTax,
      netRevenue: roundedNetRevenue,
      baseCurrency,
      salesCount: isNaN(salesCount) ? 0 : salesCount,
      taxRegime,
      taxRate: taxRateDec.toFixed(4),
      isReconciled,
      breakdown: Object.freeze({
        orderLevelDiscounts: roundedDiscounts,
        itemLevelDiscounts: '0.00',
        deliveryCosts: deliveryDec.toFixed(
          FinancialAggregationService.DEFAULT_SCALE,
        ),
      }),
    });
  }
}
