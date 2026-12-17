import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryDetail } from '../../../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../../../inventory/entities/inventory-reservation.entity';
import { Inventory } from '../../../inventory/entities/inventory.entity';
import { ReservationStatus } from '../../../inventory/enums/reservation-status.enum';
import {
  acquireCanonicalInventoryLocks,
  InventoryLockTarget,
} from '../../../inventory/helpers/canonical-inventory-lock.helper';
import { OrderItem } from '../../../orders/entities/order-item.entity';
import { OrderStatusHistory } from '../../../orders/entities/order-status-history.entity';
import { Order } from '../../../orders/entities/order.entity';
import { CheckoutSource } from '../../../orders/enums/checkout-source.enum';
import { DeliveryType } from '../../../orders/enums/delivery-type.enum';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { OrderPricingService } from '../../../orders/services/order-pricing.service';
import { ProductVariantConfig } from '../../../products/entities/product-variant-config.entity';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';
import {
  PAYMENT_FINALIZATION_PORT,
  type PaymentFinalizationPort,
} from '../interfaces/payment-finalization.port';
import { WompiLinkInitiationService } from './wompi-link-initiation.service';
import { WompiTransactionVerificationService } from './wompi-transaction-verification.service';

export interface RetryWompiPaymentInput {
  readonly orderNumber: string;
  readonly idempotencyKey: string;
  readonly user?: { id?: string; roles?: any[] } | null;
  readonly guestAccessToken?: string | null;
  readonly clientIp?: string | null;
  readonly now?: Date;
}

export interface RetryWompiPaymentResult {
  readonly success: boolean;
  readonly outcome:
    | 'NEW_LINK_CREATED'
    | 'RECOVERED_APPROVED'
    | 'BLOCKED_UNKNOWN'
    | 'FAILED_EXTERNAL';
  readonly orderNumber: string;
  readonly paymentStatus: PaymentStatus;
  readonly attemptNumber: number;
  readonly paymentAttemptId: string;
  readonly attemptStatus: PaymentAttemptStatus;
  readonly merchantReference: string;
  readonly paymentUrl: string | null;
  readonly expiresAt: string | null;
  readonly pendingExternalSync: boolean;
}

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;

/**
 * Servicio de reintento de pago Wompi y prevención estricta de cobro duplicado (`BE-WOMPI-30`).
 */
@Injectable()
export class WompiRetryService {
  private readonly rateLimitMap = new Map<string, number[]>();
  private readonly idempotencyCache = new Map<
    string,
    { orderNumber: string; result: RetryWompiPaymentResult }
  >();

  constructor(
    private readonly dataSource: DataSource,
    private readonly paymentAttemptRepository: PaymentAttemptRepository,
    private readonly wompiHttp: WompiHttpClient,
    private readonly transactionVerifier: WompiTransactionVerificationService,
    private readonly wompiConfig: WompiConfigService,
    private readonly linkInitiationService: WompiLinkInitiationService,
    @Optional()
    private readonly orderPricingService?: OrderPricingService,
    @Optional()
    @Inject(PAYMENT_FINALIZATION_PORT)
    private readonly finalizationPort?: PaymentFinalizationPort,
  ) {}

  public async retryPayment(
    input: RetryWompiPaymentInput,
  ): Promise<RetryWompiPaymentResult> {
    const utcNow = input.now ?? new Date();
    this.enforceRateLimit(input.clientIp || 'unknown', utcNow);

    const normalizedKey = input.idempotencyKey?.trim();
    if (!normalizedKey || !UUID_V4_REGEX.test(normalizedKey)) {
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'El header Idempotency-Key debe ser un UUID v4 válido.',
      });
    }

    const cached = this.idempotencyCache.get(normalizedKey);
    if (cached) {
      if (cached.orderNumber !== input.orderNumber?.trim()) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message:
            'La Idempotency-Key especificada ya fue utilizada para otra orden.',
        });
      }
      return cached.result;
    }

    const normalizedOrderNumber = input.orderNumber?.trim();
    if (!normalizedOrderNumber) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Orden no encontrada.',
      });
    }

    const hasUser = Boolean(input.user?.id);
    const trimmedGuestToken = input.guestAccessToken?.trim() || null;
    if (!hasUser && !trimmedGuestToken) {
      throw new UnauthorizedException({
        code: 'ORDER_ACCESS_TOKEN_REQUIRED',
        message: 'Se requiere autenticación o token de invitado válido.',
      });
    }

    // 1. Transacción corta con bloqueo pesimista sobre Order y Payment
    const preflight = await this.dataSource.transaction(
      async (tx: EntityManager) => {
        const order = await tx.findOne(Order, {
          where: { orderNumber: normalizedOrderNumber },
          lock: { mode: 'pessimistic_write' },
        });
        if (!order) {
          throw new NotFoundException({
            code: 'ORDER_NOT_FOUND',
            message: 'Orden no encontrada.',
          });
        }

        this.assertOrderOwnership(order, input.user, trimmedGuestToken, utcNow);

        const payment = await tx.findOne(Payment, {
          where: { orderId: order.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!payment || payment.paymentMethod !== PaymentMethod.WOMPI) {
          throw new ConflictException({
            code: 'PAYMENT_RETRY_NOT_ALLOWED',
            message: 'La orden no corresponde a un pago Wompi reintentable.',
          });
        }

        if (
          order.status === OrderStatus.CANCELLED ||
          order.status === OrderStatus.DELIVERED ||
          payment.status === PaymentStatus.APPROVED ||
          payment.status === PaymentStatus.REFUND_PENDING ||
          payment.status === PaymentStatus.REFUNDED
        ) {
          throw new ConflictException({
            code: 'PAYMENT_RETRY_NOT_ALLOWED',
            message:
              'No se puede reintentar un pago ya aprobado, reembolsado o de una orden cancelada/entregada.',
          });
        }

        // Verificar si existe incidencia financiera registrada
        const histories =
          typeof tx.find === 'function'
            ? await tx.find(OrderStatusHistory, {
                where: { order: { id: order.id } },
              })
            : [];
        const hasIncident =
          Array.isArray(histories) &&
          histories.some((h) =>
            String(h.notes || '').includes('INCIDENCIA_FINANCIERA'),
          );
        if (hasIncident) {
          throw new ConflictException({
            code: 'PAYMENT_INCIDENT_CONFLICT',
            message:
              'La orden se encuentra bajo revisión financiera y no admite reintento.',
          });
        }

        const attempts = await tx.find(PaymentAttempt, {
          where: { paymentId: payment.id },
          order: { attemptNumber: 'ASC' },
        });
        const latestAttempt =
          Array.isArray(attempts) && attempts.length > 0
            ? attempts[attempts.length - 1]
            : null;

        if (
          latestAttempt &&
          (latestAttempt.status === PaymentAttemptStatus.UNKNOWN ||
            latestAttempt.status === PaymentAttemptStatus.CREATING)
        ) {
          return {
            action: 'BLOCKED_UNKNOWN' as const,
            order,
            payment,
            latestAttempt,
          };
        }

        if (latestAttempt?.status === PaymentAttemptStatus.APPROVED) {
          throw new ConflictException({
            code: 'PAYMENT_RETRY_NOT_ALLOWED',
            message: 'El intento de pago ya fue aprobado.',
          });
        }

        return {
          action: 'PROCEED' as const,
          order,
          payment,
          latestAttempt,
        };
      },
    );

    if (preflight.action === 'BLOCKED_UNKNOWN') {
      const blockedResult: RetryWompiPaymentResult = {
        success: true,
        outcome: 'BLOCKED_UNKNOWN',
        orderNumber: preflight.order.orderNumber,
        paymentStatus: preflight.payment.status,
        attemptNumber: preflight.latestAttempt.attemptNumber,
        paymentAttemptId: preflight.latestAttempt.id,
        attemptStatus: preflight.latestAttempt.status,
        merchantReference: preflight.latestAttempt.merchantReference,
        paymentUrl: null,
        expiresAt: null,
        pendingExternalSync: true,
      };
      this.idempotencyCache.set(normalizedKey, {
        orderNumber: preflight.order.orderNumber,
        result: blockedResult,
      });
      return blockedResult;
    }

    const { order, payment, latestAttempt } = preflight;

    // 2. Conciliación y desactivación del enlace previo fuera de transacción larga
    if (latestAttempt?.externalLinkId) {
      try {
        const recovered = await this.checkAndRecoverIfAlreadyPaid(
          latestAttempt,
          payment,
          order,
        );
        if (recovered) {
          this.idempotencyCache.set(normalizedKey, {
            orderNumber: order.orderNumber,
            result: recovered,
          });
          return recovered;
        }

        if (latestAttempt.status === PaymentAttemptStatus.ACTIVE) {
          await this.wompiHttp.disableEnlacePago(latestAttempt.externalLinkId);

          // Verificar carrera post-desactivación
          const recoveredAfterDisable = await this.checkAndRecoverIfAlreadyPaid(
            latestAttempt,
            payment,
            order,
          );
          if (recoveredAfterDisable) {
            this.idempotencyCache.set(normalizedKey, {
              orderNumber: order.orderNumber,
              result: recoveredAfterDisable,
            });
            return recoveredAfterDisable;
          }

          await this.paymentAttemptRepository.transitionStatus(
            latestAttempt.id,
            {
              toStatus: PaymentAttemptStatus.DISABLED,
              failureReason:
                'Enlace reemplazado por reintento autorizado del cliente',
              expectedEnvironment: latestAttempt.environment,
            },
          );
        }
      } catch (error: any) {
        if (this.isTransientOrAmbiguousError(error)) {
          const safeMsg = sanitizeWompiLogString(
            error?.message || 'Error de transporte al verificar enlace previo',
          );
          await this.paymentAttemptRepository.transitionStatus(
            latestAttempt.id,
            {
              toStatus: PaymentAttemptStatus.UNKNOWN,
              failureReason: safeMsg,
              nextReconcileAt: new Date(utcNow.getTime() + 60_000),
              expectedEnvironment: latestAttempt.environment,
            },
          );
          const blocked: RetryWompiPaymentResult = {
            success: true,
            outcome: 'BLOCKED_UNKNOWN',
            orderNumber: order.orderNumber,
            paymentStatus: payment.status,
            attemptNumber: latestAttempt.attemptNumber,
            paymentAttemptId: latestAttempt.id,
            attemptStatus: PaymentAttemptStatus.UNKNOWN,
            merchantReference: latestAttempt.merchantReference,
            paymentUrl: null,
            expiresAt: null,
            pendingExternalSync: true,
          };
          this.idempotencyCache.set(normalizedKey, {
            orderNumber: order.orderNumber,
            result: blocked,
          });
          return blocked;
        }
        throw error;
      }
    }

    // 3. Revalidar reserva, precio y stock en transacción corta y crear nuevo PaymentAttempt (CREATING)
    const ttlMinutes =
      this.wompiConfig.getTimings().reservationTtlMinutes ?? 15;
    const newExpiresAt = new Date(utcNow.getTime() + ttlMinutes * 60 * 1000);
    const environment =
      this.paymentAttemptRepository.resolveConfiguredEnvironment();
    const newMerchantReference = `IRIS-${order.orderNumber}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const newAttempt = await this.dataSource.transaction(
      async (tx: EntityManager) => {
        // Revalidar Payment bajo lock para prevenir carrera webhook vs retry
        const lockedPayment = await tx.findOne(Payment, {
          where: { id: payment.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!lockedPayment || lockedPayment.status !== PaymentStatus.PENDING) {
          throw new ConflictException({
            code: 'PAYMENT_RETRY_NOT_ALLOWED',
            message: 'El estado del pago cambió durante el reintento.',
          });
        }

        const existingReservations = await tx.find(InventoryReservation, {
          where: { orderId: order.id },
        });
        const hasValidActiveReservation =
          Array.isArray(existingReservations) &&
          existingReservations.some(
            (r) =>
              r.status === ReservationStatus.ACTIVE &&
              r.expiresAt &&
              r.expiresAt.getTime() > utcNow.getTime(),
          );

        if (!hasValidActiveReservation) {
          await this.revalidatePriceAndRecreateReservations(
            order,
            newExpiresAt,
            utcNow,
            tx,
          );
        }

        return this.paymentAttemptRepository.createAttempt(
          {
            paymentId: lockedPayment.id,
            provider: PaymentProvider.WOMPI,
            merchantReference: newMerchantReference,
            expiresAt: newExpiresAt,
            environment,
          },
          tx,
        );
      },
    );

    // 4. Crear nuevo enlace Wompi fuera de transacción de BD
    const linkResult = await this.linkInitiationService.initiateLinkForAttempt({
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        totalAmount: order.totalAmount,
      },
      payment: {
        id: payment.id,
        amount: payment.amount,
        currency: payment.currency || 'USD',
        status: payment.status,
      },
      paymentAttemptId: newAttempt.id,
      reservationExpiresAt: newExpiresAt,
    });

    const finalResult: RetryWompiPaymentResult = {
      success: true,
      outcome: linkResult.definitiveFailure
        ? 'FAILED_EXTERNAL'
        : linkResult.pendingExternalSync
          ? 'BLOCKED_UNKNOWN'
          : 'NEW_LINK_CREATED',
      orderNumber: order.orderNumber,
      paymentStatus: payment.status,
      attemptNumber: newAttempt.attemptNumber,
      paymentAttemptId: newAttempt.id,
      attemptStatus: linkResult.paymentAttemptStatus,
      merchantReference: newAttempt.merchantReference,
      paymentUrl: linkResult.paymentUrl,
      expiresAt: linkResult.paymentLinkExpiresAt,
      pendingExternalSync: linkResult.pendingExternalSync,
    };

    this.idempotencyCache.set(normalizedKey, {
      orderNumber: order.orderNumber,
      result: finalResult,
    });

    return finalResult;
  }

  private async checkAndRecoverIfAlreadyPaid(
    attempt: PaymentAttempt,
    payment: Payment,
    order: Order,
  ): Promise<RetryWompiPaymentResult | null> {
    if (!attempt.externalLinkId) {
      return null;
    }
    const linkDetails: any = await this.wompiHttp.getEnlacePago(
      attempt.externalLinkId,
    );
    const txId = this.extractTransactionId(linkDetails);
    if (!txId) {
      return null;
    }

    const verification = await this.transactionVerifier.verifyTransaction({
      transactionId: txId,
      source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
      order: { id: order.id, totalAmount: order.totalAmount },
      payment: {
        id: payment.id,
        amount: payment.amount,
        currency: payment.currency,
      },
      paymentAttempt: {
        id: attempt.id,
        externalLinkId: attempt.externalLinkId,
        merchantReference: attempt.merchantReference,
      },
    });

    if (
      verification.approved &&
      verification.evidence &&
      this.finalizationPort
    ) {
      await this.finalizationPort.finalizeFromGatewayNotification({
        orderId: order.id,
        linkId: attempt.externalLinkId,
        transactionId: verification.transactionId,
        gatewayStatus: 'APPROVED',
        amount: (verification.verifiedAmountCents / 100).toFixed(2),
        currency: 'USD',
        authorizationCode: verification.authorizationCode,
        processedAt: verification.issuedAt,
      });

      return {
        success: true,
        outcome: 'RECOVERED_APPROVED',
        orderNumber: order.orderNumber,
        paymentStatus: PaymentStatus.APPROVED,
        attemptNumber: attempt.attemptNumber,
        paymentAttemptId: attempt.id,
        attemptStatus: PaymentAttemptStatus.APPROVED,
        merchantReference: attempt.merchantReference,
        paymentUrl: null,
        expiresAt: null,
        pendingExternalSync: false,
      };
    }

    return null;
  }

  private async revalidatePriceAndRecreateReservations(
    order: Order,
    newExpiresAt: Date,
    utcNow: Date,
    tx: EntityManager,
  ): Promise<void> {
    const orderItems =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : await tx.find(OrderItem, { where: { order: { id: order.id } } });

    if (!Array.isArray(orderItems) || orderItems.length === 0) {
      throw new ConflictException({
        code: 'PAYMENT_RETRY_NOT_ALLOWED',
        message: 'La orden no tiene líneas para revalidar stock ni precio.',
      });
    }

    if (
      this.orderPricingService &&
      typeof this.orderPricingService.checkoutPreview === 'function'
    ) {
      const preview = await this.orderPricingService.checkoutPreview(
        {
          source: CheckoutSource.BUY_NOW,
          items: orderItems.map((oi: any) => ({
            productId: oi.product?.id ?? oi.productId,
            variantId: oi.variantId ?? oi.productVariantId,
            quantity: oi.quantity,
          })),
          delivery: {
            deliveryType: DeliveryType.STORE_PICKUP,
            branchId: order.delivery?.branchId ?? undefined,
          },
          paymentMethod: PaymentMethod.WOMPI,
        } as any,
        order.customerId ?? undefined,
      );

      const currentCents = Math.round(
        Number(preview?.data?.total ?? preview?.total ?? order.totalAmount) *
          100,
      );
      const orderCents = Math.round(Number(order.totalAmount) * 100);
      if (currentCents !== orderCents) {
        throw new ConflictException({
          code: 'PRICE_CHANGED',
          message:
            'El precio de los artículos cambió desde la creación de la orden; debe generar un nuevo pedido.',
        });
      }
    }

    const lockTargets: InventoryLockTarget[] = [];
    const resolvedEntries: { item: any; variant: ProductVariantConfig }[] = [];

    for (const item of orderItems as any[]) {
      const variantId = item.variantId ?? item.productVariantId;
      const variant = await tx.findOne(ProductVariantConfig, {
        where: { id: variantId },
        relations: ['product', 'inventoryDetail'],
      });
      if (!variant?.product || !variant.inventoryDetail) {
        throw new ConflictException({
          code: 'STOCK_CONFLICT',
          message: 'La variante ya no está disponible para reintento.',
        });
      }
      resolvedEntries.push({ item, variant });
      lockTargets.push({
        branchId: variant.inventoryDetail.branchId ?? null,
        inventoryId: variant.inventoryDetail.inventoryId,
        inventoryDetailId: variant.inventoryDetailId,
        productVariantId: variantId,
        productId: variant.productId,
        quantity: item.quantity,
      });
    }

    const { inventories, details } = await acquireCanonicalInventoryLocks(
      tx,
      lockTargets,
    );

    for (const { item, variant } of resolvedEntries) {
      const detail = details.get(variant.inventoryDetailId);
      const inventory = inventories.get(variant.inventoryDetail.inventoryId);
      if (!detail || !inventory) {
        throw new ConflictException({
          code: 'STOCK_CONFLICT',
          message: 'Inventario no disponible para reintento.',
        });
      }

      const activeReservations = await tx
        .createQueryBuilder(InventoryReservation, 'res')
        .where('res.inventoryDetailId = :detailId', { detailId: detail.id })
        .andWhere('res.status = :status', { status: ReservationStatus.ACTIVE })
        .andWhere('res.expiresAt > :now', { now: utcNow })
        .getMany();

      const reservedQty = activeReservations.reduce(
        (acc, r) => acc + Number(r.quantity || 0),
        0,
      );
      const netAvailable = Number(detail.stock || 0) - reservedQty;
      if (netAvailable < Number(item.quantity || 0)) {
        throw new ConflictException({
          code: 'STOCK_CONFLICT',
          message: 'Stock insuficiente para recrear la reserva del reintento.',
        });
      }

      inventory.reserved =
        Number(inventory.reserved || 0) + Number(item.quantity);
      await tx.save(Inventory, inventory);

      const newRes = tx.create(InventoryReservation, {
        orderId: order.id,
        orderItemId: item.id ?? null,
        productId: variant.productId,
        inventoryId: inventory.id,
        productVariantId: variant.id,
        variantId: variant.id,
        inventoryDetailId: detail.id,
        branchId: detail.branchId ?? null,
        sku: detail.sku ?? null,
        isAmbiguous: false,
        quantity: item.quantity,
        status: ReservationStatus.ACTIVE,
        expiresAt: newExpiresAt,
      });
      await tx.save(InventoryReservation, newRes);
    }
  }

  private assertOrderOwnership(
    order: Order,
    user: RetryWompiPaymentInput['user'],
    guestToken: string | null,
    utcNow: Date,
  ): void {
    if (order.customerId) {
      if (user?.id && String(user.id) === String(order.customerId)) {
        return;
      }
      throw new ForbiddenException({
        code: 'ORDER_FORBIDDEN',
        message: 'No tiene autorización para reintentar este pedido.',
      });
    }

    if (!guestToken || !order.guestOrderAccessTokenHash) {
      throw new ForbiddenException({
        code: 'ORDER_FORBIDDEN',
        message: 'No tiene autorización para reintentar este pedido.',
      });
    }

    const expiresAt = (order as any).guestOrderAccessTokenExpiresAt;
    if (expiresAt && new Date(expiresAt).getTime() <= utcNow.getTime()) {
      throw new UnauthorizedException({
        code: 'ORDER_ACCESS_TOKEN_EXPIRED',
        message: 'El token de acceso de invitado ha expirado.',
      });
    }

    const expectedBuf = Buffer.from(order.guestOrderAccessTokenHash, 'hex');
    const providedBuf = Buffer.from(
      crypto.createHash('sha256').update(guestToken).digest('hex'),
      'hex',
    );
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new ForbiddenException({
        code: 'ORDER_FORBIDDEN',
        message: 'No tiene autorización para reintentar este pedido.',
      });
    }
  }

  private extractTransactionId(linkDetails: any): string | null {
    if (!linkDetails || typeof linkDetails !== 'object') return null;
    if (
      typeof linkDetails.idTransaccion === 'string' &&
      linkDetails.idTransaccion.trim()
    ) {
      return linkDetails.idTransaccion.trim();
    }
    if (
      Array.isArray(linkDetails.transacciones) &&
      linkDetails.transacciones.length > 0
    ) {
      const approved =
        linkDetails.transacciones.find((t: any) => t?.esAprobada === true) ??
        linkDetails.transacciones[linkDetails.transacciones.length - 1];
      return typeof approved?.idTransaccion === 'string'
        ? approved.idTransaccion.trim()
        : null;
    }
    return null;
  }

  private isTransientOrAmbiguousError(error: unknown): boolean {
    if (error instanceof WompiApiError) {
      return (
        error.ambiguous ||
        error.retryable ||
        error.code === WompiApiErrorCode.WOMPI_TIMEOUT ||
        error.code === WompiApiErrorCode.WOMPI_TRANSPORT_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_SERVER_ERROR ||
        error.code === WompiApiErrorCode.WOMPI_RATE_LIMITED
      );
    }
    return false;
  }

  private enforceRateLimit(clientKey: string, utcNow: Date): void {
    const nowMs = utcNow.getTime();
    const history = (this.rateLimitMap.get(clientKey) ?? []).filter(
      (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS,
    );
    if (history.length >= RATE_LIMIT_MAX_REQUESTS) {
      throw new HttpException(
        {
          code: 'TOO_MANY_REQUESTS',
          message: 'Demasiados reintentos de pago. Espere unos segundos.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    history.push(nowMs);
    this.rateLimitMap.set(clientKey, history);
  }
}
