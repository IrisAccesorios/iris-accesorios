import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { SelectQueryBuilder, DataSource, ObjectLiteral } from 'typeorm';
import Decimal from 'decimal.js';
import { Order } from '../../orders/entities/order.entity';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';

/**
 * Estados verificables de pago que representan efectivo efectivamente cobrado / capturado.
 * Solo estos estados generan reconocimiento de ingreso devengado bajo NIIF 15.
 */
export const ELIGIBLE_PAYMENT_STATUSES: ReadonlyArray<PaymentStatus | string> =
  Object.freeze([PaymentStatus.APPROVED, 'COMPLETED', 'CAPTURED', 'PAID']);

/**
 * Estados de pago estrictamente no devengados o fallidos.
 * No representan efectivo recibido y quedan excluidos de la agregación de ingresos.
 */
export const INELIGIBLE_PAYMENT_STATUSES: ReadonlyArray<
  PaymentStatus | string
> = Object.freeze([
  PaymentStatus.PENDING,
  PaymentStatus.FAILED,
  PaymentStatus.CANCELLED,
  PaymentStatus.REFUNDED,
  'PENDING_PAYMENT',
  'INITIATED',
  'DECLINED',
  'EXPIRED',
]);

/**
 * Estados de orden excluidos por cancelación comercial.
 */
export const EXCLUDED_ORDER_STATUSES: ReadonlyArray<OrderStatus | string> =
  Object.freeze([OrderStatus.CANCELLED, 'CANCELLED']);

/**
 * Ventana temporal estricta de corte UTC en formato semi-abierto [startUtc, endUtcExclusive).
 */
export interface RevenueTimeWindow {
  /** Límite inferior UTC inclusivo (>= startUtc) */
  readonly startUtc: Date;
  /** Límite superior UTC exclusivo (< endUtcExclusive) */
  readonly endUtcExclusive: Date;
}

/**
 * Opciones para parametrizar la consulta de agregación y filtrado contable.
 */
export interface RevenueEligibilityOptions {
  /** Límite inferior UTC inclusivo */
  readonly startUtc: Date;
  /** Límite superior UTC exclusivo */
  readonly endUtcExclusive: Date;
  /** Filtro opcional por sucursal física */
  readonly branchId?: string | null;
  /** Alias de la entidad Order en el QueryBuilder (por defecto 'o') */
  readonly orderAlias?: string;
  /** Alias de la entidad Payment en el QueryBuilder (por defecto 'p') */
  readonly paymentAlias?: string;
  /** Alias de la entidad OrderDelivery en el QueryBuilder (por defecto 'd') */
  readonly deliveryAlias?: string;
  /** Estados de pago admisibles para el reconocimiento (por defecto ELIGIBLE_PAYMENT_STATUSES) */
  readonly eligibleStatuses?: ReadonlyArray<PaymentStatus | string>;
}

/**
 * Formato crudo de salida retornado por la base de datos PostgreSQL.
 */
export interface RevenueAggregationRaw {
  readonly totalRevenue: string | null;
  readonly totalSalesCount: string | null;
}

/**
 * Resultado numérico normalizado de ingresos y volumen transaccional.
 */
export interface RevenueMetricsResult {
  readonly revenue: number;
  readonly salesCount: number;
}

/**
 * Resultado del dictamen de elegibilidad de un pago individual.
 */
export interface PaymentCaptureAudit {
  readonly isEligible: boolean;
  readonly status: string;
  readonly capturedAt: Date | null;
  readonly amount: number;
  readonly rejectionReason?: string;
}

/**
 * Builder fluido para consultas TypeORM con reglas contables y de temporalidad financiera.
 */
export class PaymentEligibilityQueryBuilder {
  private readonly qb: SelectQueryBuilder<Order>;
  private orderAlias: string = 'o';
  private paymentAlias: string = 'p';
  private deliveryAlias: string = 'd';
  private startUtc?: Date;
  private endUtcExclusive?: Date;
  private branchId?: string | null;
  private customStatuses: ReadonlyArray<PaymentStatus | string> =
    ELIGIBLE_PAYMENT_STATUSES;

  constructor(qb: SelectQueryBuilder<Order>) {
    this.qb = qb;
  }

  public static from(
    qb: SelectQueryBuilder<Order>,
  ): PaymentEligibilityQueryBuilder {
    return new PaymentEligibilityQueryBuilder(qb);
  }

  public static create(
    dataSource: DataSource,
    orderAlias: string = 'o',
  ): PaymentEligibilityQueryBuilder {
    const qb = dataSource.getRepository(Order).createQueryBuilder(orderAlias);
    return new PaymentEligibilityQueryBuilder(qb).withAliases({
      order: orderAlias,
    });
  }

  public withAliases(aliases: {
    order?: string;
    payment?: string;
    delivery?: string;
  }): this {
    if (aliases.order) this.orderAlias = aliases.order;
    if (aliases.payment) this.paymentAlias = aliases.payment;
    if (aliases.delivery) this.deliveryAlias = aliases.delivery;
    return this;
  }

  public forWindow(startUtc: Date, endUtcExclusive: Date): this {
    if (!startUtc || isNaN(startUtc.getTime())) {
      throw new BadRequestException(
        'Fecha de inicio UTC inválida en la ventana contable.',
      );
    }
    if (!endUtcExclusive || isNaN(endUtcExclusive.getTime())) {
      throw new BadRequestException(
        'Fecha de fin UTC inválida en la ventana contable.',
      );
    }
    if (startUtc.getTime() >= endUtcExclusive.getTime()) {
      throw new BadRequestException(
        `Frontera temporal inconsistente: startUtc (${startUtc.toISOString()}) debe ser estrictamente menor a endUtcExclusive (${endUtcExclusive.toISOString()}).`,
      );
    }
    this.startUtc = startUtc;
    this.endUtcExclusive = endUtcExclusive;
    return this;
  }

  public forBranch(branchId?: string | null): this {
    this.branchId = branchId;
    return this;
  }

  public withStatuses(statuses: ReadonlyArray<PaymentStatus | string>): this {
    if (statuses && statuses.length > 0) {
      this.customStatuses = statuses;
    }
    return this;
  }

  /**
   * Aplica los filtros de elegibilidad temporal y financiera al QueryBuilder.
   *
   * POLÍTICA DE AUDITORÍA CONTABLE:
   * 1. Solo transacciones con pago efectivamente cobrado (APPROVED / CAPTURED / COMPLETED / PAID).
   * 2. Exclusión estricta de órdenes canceladas comercialmente.
   * 3. Imputación temporal estricta por fecha de captura (`p.approved_at`), NUNCA por fecha de creación de orden.
   * 4. Límite semi-abierto [startUtc, endUtcExclusive) para evitar traslape en fronteras de período.
   */
  public applyCriteria(): SelectQueryBuilder<Order> {
    if (!this.startUtc || !this.endUtcExclusive) {
      throw new BadRequestException(
        'Debe definir la ventana temporal [startUtc, endUtcExclusive) antes de aplicar los criterios contables.',
      );
    }

    const o = this.orderAlias;
    const p = this.paymentAlias;
    const d = this.deliveryAlias;

    // 1. Join con entidad Payment si no está unida
    const expressionMap = (this.qb as any).expressionMap;
    const hasPaymentJoin = expressionMap?.joinAttributes?.some(
      (j: any) => j.alias?.name === p,
    );

    if (!hasPaymentJoin) {
      this.qb.innerJoin(Payment, p, `${p}.order_id = ${o}.id`);
    }

    // 2. Filtro de estado verificable de pago
    this.qb.andWhere(`${p}.status IN (:...eligiblePaymentStatuses)`, {
      eligiblePaymentStatuses: this.customStatuses,
    });

    // 3. Exclusión de órdenes canceladas
    this.qb.andWhere(`${o}.status != :cancelledOrderStatus`, {
      cancelledOrderStatus: OrderStatus.CANCELLED,
    });

    // 4. Criterio de Temporalidad Financiera Estricto por Fecha de Captura Contable
    // PROHIBICIÓN: No inferir momento de venta a partir de Order.created_at ni Payment.created_at
    this.qb.andWhere(`${p}.approved_at IS NOT NULL`);
    this.qb.andWhere(`${p}.approved_at >= :accountingStartUtc`, {
      accountingStartUtc: this.startUtc,
    });
    this.qb.andWhere(`${p}.approved_at < :accountingEndUtcExclusive`, {
      accountingEndUtcExclusive: this.endUtcExclusive,
    });

    // 5. Filtro opcional por sucursal física
    if (this.branchId) {
      const hasDeliveryJoin = expressionMap?.joinAttributes?.some(
        (j: any) => j.alias?.name === d,
      );
      if (!hasDeliveryJoin) {
        this.qb.innerJoin(`${o}.delivery`, d);
      }
      this.qb.andWhere(`${d}.branch_id = :branchId`, {
        branchId: this.branchId,
      });
    }

    return this.qb;
  }

  /**
   * Configura las funciones de agregación contable SQL (SUM y COUNT).
   */
  public buildAggregation(): SelectQueryBuilder<Order> {
    this.applyCriteria();
    const o = this.orderAlias;

    this.qb
      .select(`COALESCE(SUM(${o}.total_amount), 0)`, 'totalRevenue')
      .addSelect(`COUNT(${o}.id)`, 'totalSalesCount');

    return this.qb;
  }

  /**
   * Ejecuta la agregación contable en PostgreSQL y retorna valores con precisión decimal segura.
   */
  public async executeAggregation(): Promise<RevenueMetricsResult> {
    this.buildAggregation();
    const result = await this.qb.getRawOne<RevenueAggregationRaw>();

    const rawRevenue = result?.totalRevenue ?? '0';
    const rawCount = result?.totalSalesCount ?? '0';

    const revenueDec = new Decimal(rawRevenue);
    const countInt = parseInt(rawCount, 10);

    return {
      revenue: revenueDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      salesCount: isNaN(countInt) ? 0 : countInt,
    };
  }

  public getQueryBuilder(): SelectQueryBuilder<Order> {
    return this.qb;
  }
}

/**
 * Servicio Especializado en Elegibilidad Financiera y Filtrado Temporal de Ingresos.
 *
 * Responsable de certificar el cumplimiento de las políticas contables (NIIF 15):
 * - Identificación fehaciente de cobros efectivos (`PaymentStatus.APPROVED` / `CAPTURED`).
 * - Filtrado temporal exclusivo por fecha contable de captura (`capturedAt` / `approved_at`).
 * - Blindaje estricto contra la imputación errónea por fecha de creación de la orden (`Order.created_at`).
 */
@Injectable()
export class PaymentEligibilityService {
  private readonly logger = new Logger(PaymentEligibilityService.name);

  /**
   * Evalúa si un estado de pago corresponde a efectivo efectivamente recibido.
   */
  public isPaymentStatusEligible(
    status?: PaymentStatus | string | null,
  ): boolean {
    if (!status) return false;
    const normalized = String(status).trim().toUpperCase();

    // Comprobación de inclusión directa en estados de captura verificados
    return (
      normalized === PaymentStatus.APPROVED ||
      normalized === 'COMPLETED' ||
      normalized === 'CAPTURED' ||
      normalized === 'PAID'
    );
  }

  /**
   * Evalúa si la orden cumple los requisitos comerciales (no cancelada ni carrito preliminar).
   */
  public isOrderEligible(
    order?: { status?: OrderStatus | string | null } | null,
  ): boolean {
    if (!order || !order.status) return false;
    const normalized = String(order.status).trim().toUpperCase();
    return normalized !== OrderStatus.CANCELLED && normalized !== 'CANCELLED';
  }

  /**
   * Valida integralmente la elegibilidad financiera de un registro de pago individual en memoria.
   */
  public isPaymentEligible(
    payment?: {
      status?: PaymentStatus | string | null;
      amount?: number | string | null;
      approvedAt?: Date | string | null;
      capturedAt?: Date | string | null;
    } | null,
  ): boolean {
    const audit = this.auditPaymentEligibility(payment);
    return audit.isEligible;
  }

  /**
   * Emite un dictamen auditable detallando las razones de inclusión o descarte de un pago.
   */
  public auditPaymentEligibility(
    payment?: {
      status?: PaymentStatus | string | null;
      amount?: number | string | null;
      approvedAt?: Date | string | null;
      capturedAt?: Date | string | null;
    } | null,
  ): PaymentCaptureAudit {
    if (!payment) {
      return {
        isEligible: false,
        status: 'UNKNOWN',
        capturedAt: null,
        amount: 0,
        rejectionReason: 'Objeto de pago inexistente o nulo.',
      };
    }

    const statusStr = String(payment.status ?? 'UNKNOWN').toUpperCase();

    // 1. Verificación de estado de captura
    if (!this.isPaymentStatusEligible(payment.status)) {
      return {
        isEligible: false,
        status: statusStr,
        capturedAt: null,
        amount: Number(payment.amount) || 0,
        rejectionReason: `Estado de pago '${statusStr}' no califica como cobro efectivo. Se excluyen intenciones PENDING, FAILED y canceladas.`,
      };
    }

    // 2. Verificación de monto positivo verificable
    let amountDec: Decimal;
    try {
      amountDec = new Decimal(String(payment.amount ?? 0));
    } catch {
      return {
        isEligible: false,
        status: statusStr,
        capturedAt: null,
        amount: 0,
        rejectionReason: 'Monto de pago no es un número decimal válido.',
      };
    }

    if (amountDec.isZero() || amountDec.isNegative()) {
      return {
        isEligible: false,
        status: statusStr,
        capturedAt: null,
        amount: amountDec.toNumber(),
        rejectionReason:
          'El monto de cobro debe ser estrictamente positivo (> 0).',
      };
    }

    // 3. Verificación de fecha contable de captura (approvedAt / capturedAt)
    // PROHIBICIÓN: Queda terminantemente prohibido hacer fallback a createdAt
    const rawCaptureDate = payment.capturedAt ?? payment.approvedAt;
    if (!rawCaptureDate) {
      return {
        isEligible: false,
        status: statusStr,
        capturedAt: null,
        amount: amountDec.toNumber(),
        rejectionReason:
          'Fecha contable de captura (approved_at / capturedAt) ausente. No se puede devengar el ingreso.',
      };
    }

    const captureDateObj =
      rawCaptureDate instanceof Date
        ? rawCaptureDate
        : new Date(String(rawCaptureDate));

    if (isNaN(captureDateObj.getTime())) {
      return {
        isEligible: false,
        status: statusStr,
        capturedAt: null,
        amount: amountDec.toNumber(),
        rejectionReason: 'Fecha contable de captura no es una fecha válida.',
      };
    }

    return {
      isEligible: true,
      status: statusStr,
      capturedAt: captureDateObj,
      amount: amountDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    };
  }

  /**
   * Verifica si la fecha de captura efectiva se ubica dentro de la ventana semi-abierta [startUtc, endUtcExclusive).
   */
  public isPaymentCapturedInWindow(
    payment: {
      approvedAt?: Date | string | null;
      capturedAt?: Date | string | null;
    },
    window: RevenueTimeWindow,
  ): boolean {
    const rawCaptureDate = payment.capturedAt ?? payment.approvedAt;
    if (!rawCaptureDate) return false;

    const captureDate =
      rawCaptureDate instanceof Date
        ? rawCaptureDate
        : new Date(String(rawCaptureDate));

    if (isNaN(captureDate.getTime())) return false;

    const captureTime = captureDate.getTime();
    return (
      captureTime >= window.startUtc.getTime() &&
      captureTime < window.endUtcExclusive.getTime()
    );
  }

  /**
   * Valida la consistencia de una ventana temporal UTC semi-abierta.
   */
  public validateTimeWindow(
    startUtc: Date,
    endUtcExclusive: Date,
  ): RevenueTimeWindow {
    if (!startUtc || isNaN(startUtc.getTime())) {
      throw new BadRequestException(
        'Frontera inferior UTC (startUtc) inválida.',
      );
    }
    if (!endUtcExclusive || isNaN(endUtcExclusive.getTime())) {
      throw new BadRequestException(
        'Frontera superior UTC (endUtcExclusive) inválida.',
      );
    }
    if (startUtc.getTime() >= endUtcExclusive.getTime()) {
      throw new BadRequestException(
        `startUtc (${startUtc.toISOString()}) debe ser estrictamente menor que endUtcExclusive (${endUtcExclusive.toISOString()}).`,
      );
    }
    return { startUtc, endUtcExclusive };
  }

  /**
   * Aplica los criterios contables a cualquier TypeORM SelectQueryBuilder de Order.
   */
  public applyRevenueEligibilityCriteria<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    options: RevenueEligibilityOptions,
  ): SelectQueryBuilder<T> {
    const window = this.validateTimeWindow(
      options.startUtc,
      options.endUtcExclusive,
    );
    const o = options.orderAlias ?? 'o';
    const p = options.paymentAlias ?? 'p';
    const d = options.deliveryAlias ?? 'd';
    const statuses = options.eligibleStatuses ?? ELIGIBLE_PAYMENT_STATUSES;

    // 1. Join con Payment si no se encuentra presente
    const expressionMap = (qb as any).expressionMap;
    const hasPaymentJoin = expressionMap?.joinAttributes?.some(
      (j: any) => j.alias?.name === p,
    );
    if (!hasPaymentJoin) {
      qb.innerJoin(Payment, p, `${p}.order_id = ${o}.id`);
    }

    // 2. Solo estados de captura reales
    qb.andWhere(`${p}.status IN (:...eligiblePaymentStatuses)`, {
      eligiblePaymentStatuses: statuses,
    });

    // 3. Exclusión de órdenes canceladas
    qb.andWhere(`${o}.status != :cancelledOrderStatus`, {
      cancelledOrderStatus: OrderStatus.CANCELLED,
    });

    // 4. Temporalidad financiera estricta: capturedAt / approved_at
    // PROHIBICIÓN: No inferir momento de venta de o.created_at ni p.created_at
    qb.andWhere(`${p}.approved_at IS NOT NULL`);
    qb.andWhere(`${p}.approved_at >= :accountingStartUtc`, {
      accountingStartUtc: window.startUtc,
    });
    qb.andWhere(`${p}.approved_at < :accountingEndUtcExclusive`, {
      accountingEndUtcExclusive: window.endUtcExclusive,
    });

    // 5. Filtro de sucursal
    if (options.branchId) {
      const hasDeliveryJoin = expressionMap?.joinAttributes?.some(
        (j: any) => j.alias?.name === d,
      );
      if (!hasDeliveryJoin) {
        qb.innerJoin(`${o}.delivery`, d);
      }
      qb.andWhere(`${d}.branch_id = :branchId`, {
        branchId: options.branchId,
      });
    }

    return qb;
  }

  /**
   * Construye la consulta agregada de ingresos para el Dashboard.
   */
  public buildRevenueAggregationQuery(
    qb: SelectQueryBuilder<Order>,
    options: RevenueEligibilityOptions,
  ): SelectQueryBuilder<Order> {
    const o = options.orderAlias ?? 'o';

    this.applyRevenueEligibilityCriteria(qb, options);

    qb.select(`COALESCE(SUM(${o}.total_amount), 0)`, 'totalRevenue').addSelect(
      `COUNT(${o}.id)`,
      'totalSalesCount',
    );

    return qb;
  }

  /**
   * Crea una instancia del builder fluido TypeORM a partir de un DataSource.
   */
  public createQueryBuilder(
    dataSource: DataSource,
    orderAlias: string = 'o',
  ): PaymentEligibilityQueryBuilder {
    return PaymentEligibilityQueryBuilder.create(dataSource, orderAlias);
  }

  /**
   * Ejecuta directamente la agregación de ingresos en la base de datos PostgreSQL.
   */
  public async getRevenueMetrics(
    dataSource: DataSource,
    options: RevenueEligibilityOptions,
  ): Promise<RevenueMetricsResult> {
    const builder = this.createQueryBuilder(
      dataSource,
      options.orderAlias ?? 'o',
    )
      .forWindow(options.startUtc, options.endUtcExclusive)
      .forBranch(options.branchId)
      .withAliases({
        order: options.orderAlias ?? 'o',
        payment: options.paymentAlias ?? 'p',
        delivery: options.deliveryAlias ?? 'd',
      });

    if (options.eligibleStatuses) {
      builder.withStatuses(options.eligibleStatuses);
    }

    return builder.executeAggregation();
  }
}
