import {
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
import { DataSource } from 'typeorm';
import { Order } from '../../../orders/entities/order.entity';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiConfigService } from '../config/wompi-config.service';
import { validateWompiPaymentUrl } from '../domain/payment-attempt-state.policy';
import {
  PAYMENT_FINALIZATION_PORT,
  type PaymentFinalizationPort,
} from '../interfaces/payment-finalization.port';
import {
  WompiPaymentStatusResponseDto,
  WompiReceiptAvailabilityStatus,
} from '../dto/wompi-status.dto';

export interface WompiRedirectParams {
  readonly identificadorEnlaceComercio?: string;
  readonly idTransaccion?: string;
  readonly idEnlace?: string;
  readonly monto?: string;
  readonly hash?: string;
}

export interface QueryWompiStatusInput {
  readonly orderNumber: string;
  readonly user?: { id?: string; roles?: any[]; type?: string } | null;
  readonly guestAccessToken?: string | null;
  readonly clientIp?: string | null;
  readonly redirectParams?: WompiRedirectParams;
  readonly now?: Date;
}

const SHA256_HEX_REGEX = /^[0-9a-fA-F]{64}$/;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;

/**
 * Servicio autorizado de consulta de estado y validación criptográfica de retorno Wompi (`BE-WOMPI-29`).
 *
 * Reglas:
 * - Devuelve `paymentStatus` y `attemptStatus` exclusivamente desde la BD.
 * - Valida la firma de Redirect URL según el algoritmo específico de Wompi SV:
 *   `HMAC-SHA256(identificadorEnlaceComercio + idTransaccion + idEnlace + monto, secret)`
 *   comparado en tiempo constante (`timingSafeEqual`) contra `hash`.
 * - El redirect validado nunca aprueba el pago directamente; solo dispara una
 *   conciliación/verificación segura vía API cuando el pago sigue pendiente.
 */
@Injectable()
export class WompiStatusService {
  private readonly rateLimitMap = new Map<string, number[]>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly wompiConfig: WompiConfigService,
    @Optional()
    @Inject(PAYMENT_FINALIZATION_PORT)
    private readonly finalizationPort?: PaymentFinalizationPort,
  ) {}

  public verifyRedirectSignatureOrThrow(params: WompiRedirectParams): boolean {
    const hasAnyRedirectParam = Boolean(
      params.identificadorEnlaceComercio ||
      params.idTransaccion ||
      params.idEnlace ||
      params.monto ||
      params.hash,
    );
    if (!hasAnyRedirectParam) {
      return false;
    }

    const ref = params.identificadorEnlaceComercio?.trim() ?? '';
    const txId = params.idTransaccion?.trim() ?? '';
    const linkId = params.idEnlace?.trim() ?? '';
    const monto = params.monto?.trim() ?? '';
    const receivedHex = params.hash?.trim() ?? '';

    if (
      !ref ||
      !txId ||
      !linkId ||
      !monto ||
      !SHA256_HEX_REGEX.test(receivedHex)
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_WOMPI_REDIRECT_SIGNATURE',
        message: 'Parámetros o firma hash de redirección Wompi inválidos.',
      });
    }

    const secret = this.wompiConfig.getWebhookVerificationSecret();
    const concatenated = `${ref}${txId}${linkId}${monto}`;
    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(concatenated, 'utf8')
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const receivedBuf = Buffer.from(receivedHex, 'hex');
    if (
      expectedBuf.length !== receivedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_WOMPI_REDIRECT_SIGNATURE',
        message: 'Firma HMAC de redirección Wompi inválida.',
      });
    }

    return true;
  }

  public async getAuthorizedOrderPaymentStatus(
    input: QueryWompiStatusInput,
  ): Promise<WompiPaymentStatusResponseDto> {
    const utcNow = input.now ?? new Date();
    this.enforceRateLimit(input.clientIp || 'unknown', utcNow);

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

    const order = await this.dataSource.manager.findOne(Order, {
      where: { orderNumber: normalizedOrderNumber },
    });
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Orden no encontrada.',
      });
    }

    this.assertOrderOwnership(order, input.user, trimmedGuestToken, utcNow);

    // Validar firma de redirect si llegó en query string (rechaza manipulaciones sin mutar BD)
    const redirectHashVerified = input.redirectParams
      ? this.verifyRedirectSignatureOrThrow(input.redirectParams)
      : false;

    let payment = await this.dataSource.manager.findOne(Payment, {
      where: { orderId: order.id },
    });

    // Disparador seguro de conciliación bajo demanda si redirect es válido y el pago sigue PENDING
    if (
      redirectHashVerified &&
      payment?.status === PaymentStatus.PENDING &&
      input.redirectParams?.idTransaccion &&
      this.finalizationPort
    ) {
      try {
        await this.finalizationPort.finalizeFromGatewayNotification({
          orderId: order.id,
          linkId: input.redirectParams.idEnlace ?? null,
          transactionId: input.redirectParams.idTransaccion.trim(),
          gatewayStatus: 'PENDING',
          amount: payment.amount,
          currency: payment.currency || 'USD',
        });
        payment = await this.dataSource.manager.findOne(Payment, {
          where: { orderId: order.id },
        });
      } catch {
        // Si falla la consulta externa, devolver estado actual en BD sin romper la consulta
      }
    }

    const refreshedOrder =
      (await this.dataSource.manager.findOne(Order, {
        where: { id: order.id },
      })) ?? order;

    const attempts = payment
      ? await this.dataSource.manager.find(PaymentAttempt, {
          where: { paymentId: payment.id },
          order: { attemptNumber: 'DESC' },
        })
      : [];
    const latestAttempt =
      Array.isArray(attempts) && attempts.length > 0 ? attempts[0] : null;

    let safePaymentUrl: string | null = null;
    let safeExpiresAt: string | null = null;

    if (
      latestAttempt &&
      latestAttempt.status === PaymentAttemptStatus.ACTIVE &&
      latestAttempt.expiresAt &&
      latestAttempt.expiresAt.getTime() > utcNow.getTime() &&
      latestAttempt.paymentUrl
    ) {
      try {
        safePaymentUrl = validateWompiPaymentUrl(latestAttempt.paymentUrl);
        safeExpiresAt = latestAttempt.expiresAt.toISOString();
      } catch {
        safePaymentUrl = null;
        safeExpiresAt = null;
      }
    }

    const receiptStatus = await this.resolveReceiptStatus(
      refreshedOrder.id,
      payment?.status ?? PaymentStatus.PENDING,
    );

    const pendingExternalSync =
      latestAttempt?.status === PaymentAttemptStatus.CREATING ||
      latestAttempt?.status === PaymentAttemptStatus.UNKNOWN;

    return {
      orderNumber: refreshedOrder.orderNumber,
      orderStatus: refreshedOrder.status,
      paymentStatus: payment?.status ?? PaymentStatus.PENDING,
      attemptStatus: latestAttempt?.status ?? null,
      paymentUrl: safePaymentUrl,
      expiresAt: safeExpiresAt,
      receiptStatus,
      pendingExternalSync,
      redirectHashVerified,
    };
  }

  private assertOrderOwnership(
    order: Order,
    user: QueryWompiStatusInput['user'],
    guestToken: string | null,
    utcNow: Date,
  ): void {
    const isAdmin =
      Array.isArray(user?.roles) &&
      user.roles.some((r: any) => {
        const name = typeof r === 'string' ? r : r?.name;
        return name === 'ADMIN' || name === 'SUPERADMIN';
      });
    if (isAdmin) {
      return;
    }

    if (order.customerId) {
      if (user?.id && String(user.id) === String(order.customerId)) {
        return;
      }
      throw new ForbiddenException({
        code: 'ORDER_FORBIDDEN',
        message: 'No tiene autorización para consultar este pedido.',
      });
    }

    // Pedido de invitado: verificar hash SHA-256 en tiempo constante y expiración si existe
    if (!guestToken || !order.guestOrderAccessTokenHash) {
      throw new ForbiddenException({
        code: 'ORDER_FORBIDDEN',
        message: 'No tiene autorización para consultar este pedido.',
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
        message: 'No tiene autorización para consultar este pedido.',
      });
    }
  }

  private async resolveReceiptStatus(
    orderId: string,
    paymentStatus: PaymentStatus,
  ): Promise<WompiReceiptAvailabilityStatus> {
    if (paymentStatus !== PaymentStatus.APPROVED) {
      return 'NOT_AVAILABLE';
    }
    const receipt = await this.dataSource.manager.findOne(PaymentReceipt, {
      where: { orderId },
    });
    if (!receipt) {
      return 'PENDING';
    }
    if (receipt.status === PaymentReceiptStatus.READY) {
      return 'READY';
    }
    if (receipt.status === PaymentReceiptStatus.FAILED) {
      return 'FAILED';
    }
    return 'PENDING';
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
          message:
            'Demasiadas consultas de estado de pago. Intente nuevamente en unos segundos.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    history.push(nowMs);
    this.rateLimitMap.set(clientKey, history);
  }
}
