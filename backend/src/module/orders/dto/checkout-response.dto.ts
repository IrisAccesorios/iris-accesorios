import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import { validateWompiPaymentUrl } from '../../payments/wompi/domain/payment-attempt-state.policy';

export class CheckoutDeliverySummaryDto {
  @ApiProperty({ enum: DeliveryMethod })
  deliveryMethod!: DeliveryMethod;

  @ApiProperty({ enum: DeliveryType })
  deliveryType!: DeliveryType;

  @ApiPropertyOptional({ nullable: true })
  branchId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  departmentId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  districtId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  city?: string | null;
}

export class CheckoutResponseDataDto {
  @ApiProperty({ example: 'ORD-2026-0001' })
  orderNumber!: string;

  @ApiProperty({ enum: OrderStatus, example: OrderStatus.NEW })
  status!: OrderStatus;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.WOMPI })
  paymentMethod!: PaymentMethod;

  @ApiProperty({ enum: PaymentStatus, example: PaymentStatus.PENDING })
  paymentStatus!: PaymentStatus;

  @ApiProperty({ example: 'USD' })
  currency!: 'USD';

  @ApiPropertyOptional({ nullable: true, example: null })
  paymentDeadline!: string | null;

  @ApiProperty({ example: '40.00' })
  subtotal!: string;

  @ApiProperty({ example: '0.00' })
  discountTotal!: string;

  @ApiProperty({ example: '4.00' })
  shippingTotal!: string;

  @ApiProperty({ example: '44.00' })
  total!: string;

  @ApiPropertyOptional({ type: CheckoutDeliverySummaryDto, nullable: true })
  delivery?: CheckoutDeliverySummaryDto | null;

  @ApiPropertyOptional({ nullable: true })
  paymentId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  paymentAttemptId?: string | null;

  @ApiPropertyOptional({
    enum: PaymentAttemptStatus,
    nullable: true,
    example: PaymentAttemptStatus.ACTIVE,
  })
  attemptStatus?: PaymentAttemptStatus | null;

  @ApiPropertyOptional({
    enum: PaymentAttemptStatus,
    nullable: true,
    example: PaymentAttemptStatus.ACTIVE,
  })
  paymentAttemptStatus?: PaymentAttemptStatus | null;

  @ApiPropertyOptional({ nullable: true, example: 'IRIS-ORD2026001-ABCD1234' })
  merchantReference?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'URL HTTPS segura de Wompi únicamente cuando attemptStatus es ACTIVE y vigente; null en cualquier otro estado.',
    example: 'https://checkout.wompi.sv/l/987654',
  })
  paymentUrl?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Fecha límite de vigencia en UTC ISO-8601',
    example: '2026-12-15T20:15:00.000Z',
  })
  expiresAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  reservationExpiresAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  paymentLinkExpiresAt?: string | null;

  @ApiPropertyOptional({
    example: false,
    description:
      'true cuando el enlace quedó en CREATING o UNKNOWN; Frontend debe consultar estado de la orden sin repetir POST /orders/checkout.',
  })
  pendingExternalSync?: boolean;

  @ApiPropertyOptional({ example: false })
  paymentLinkExpired?: boolean;

  @ApiPropertyOptional({
    description:
      'Token de acceso de invitado emitido únicamente para la orden recién creada en modo invitado.',
  })
  guestOrderAccessToken?: string;
}

export class CheckoutResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ type: CheckoutResponseDataDto })
  data!: CheckoutResponseDataDto;

  /**
   * Serializa por lista blanca la respuesta pública del checkout, garantizando:
   * - Ocultamiento estricto de secretos (`access_token`, `client_secret`, `webhookSecret`, etc.) y PII cruda.
   * - Omisión estricta (`paymentUrl: null`) cuando no existe enlace ACTIVE y seguro.
   * - Emisión de `guestOrderAccessToken` exclusivamente para compras de invitado recién creadas.
   */
  public static buildSafeResponse(raw: {
    data: Partial<CheckoutResponseDataDto> & {
      orderNumber: string;
      status: OrderStatus;
      paymentMethod: PaymentMethod;
      paymentStatus: PaymentStatus;
      subtotal: string;
      discountTotal: string;
      shippingTotal: string;
      total: string;
    };
    isGuest?: boolean;
  }): CheckoutResponseDto {
    const d = raw.data;
    const effectiveAttemptStatus =
      d.attemptStatus ?? d.paymentAttemptStatus ?? null;

    let safePaymentUrl: string | null = null;
    if (
      d.paymentMethod === PaymentMethod.WOMPI &&
      effectiveAttemptStatus === PaymentAttemptStatus.ACTIVE &&
      typeof d.paymentUrl === 'string' &&
      d.paymentUrl.trim().length > 0
    ) {
      try {
        const validated = validateWompiPaymentUrl(d.paymentUrl);
        const effectiveExpiry =
          d.paymentLinkExpiresAt ?? d.expiresAt ?? d.reservationExpiresAt;
        const notExpired =
          !effectiveExpiry || new Date(effectiveExpiry).getTime() > Date.now();
        if (notExpired) {
          safePaymentUrl = validated;
        }
      } catch {
        safePaymentUrl = null;
      }
    }

    const effectiveExpiresAt =
      d.expiresAt ?? d.paymentLinkExpiresAt ?? d.reservationExpiresAt ?? null;

    const pendingExternalSync =
      d.pendingExternalSync ??
      (d.paymentMethod === PaymentMethod.WOMPI &&
        (effectiveAttemptStatus === PaymentAttemptStatus.CREATING ||
          effectiveAttemptStatus === PaymentAttemptStatus.UNKNOWN));

    const safeDelivery: CheckoutDeliverySummaryDto | null = d.delivery
      ? {
          deliveryMethod: d.delivery.deliveryMethod,
          deliveryType: d.delivery.deliveryType,
          branchId: d.delivery.branchId ?? null,
          departmentId: d.delivery.departmentId ?? null,
          districtId: d.delivery.districtId ?? null,
          city: d.delivery.city ?? null,
        }
      : null;

    const data: CheckoutResponseDataDto = {
      orderNumber: d.orderNumber,
      status: d.status,
      paymentMethod: d.paymentMethod,
      paymentStatus: d.paymentStatus,
      currency: 'USD',
      paymentDeadline: d.paymentDeadline ?? null,
      subtotal: d.subtotal,
      discountTotal: d.discountTotal,
      shippingTotal: d.shippingTotal,
      total: d.total,
      ...(safeDelivery ? { delivery: safeDelivery } : {}),
      ...(d.paymentId !== undefined ? { paymentId: d.paymentId } : {}),
      ...(d.paymentAttemptId !== undefined
        ? { paymentAttemptId: d.paymentAttemptId }
        : {}),
      ...(effectiveAttemptStatus !== null
        ? {
            attemptStatus: effectiveAttemptStatus,
            paymentAttemptStatus: effectiveAttemptStatus,
          }
        : {}),
      ...(d.merchantReference !== undefined
        ? { merchantReference: d.merchantReference }
        : {}),
      paymentUrl: safePaymentUrl,
      ...(effectiveExpiresAt !== null
        ? {
            expiresAt: effectiveExpiresAt,
            reservationExpiresAt: d.reservationExpiresAt ?? effectiveExpiresAt,
          }
        : {}),
      ...(d.paymentLinkExpiresAt !== undefined
        ? { paymentLinkExpiresAt: d.paymentLinkExpiresAt }
        : {}),
      ...(d.paymentMethod === PaymentMethod.WOMPI
        ? { pendingExternalSync }
        : {}),
      ...(d.paymentLinkExpired !== undefined
        ? { paymentLinkExpired: d.paymentLinkExpired }
        : {}),
      ...(raw.isGuest && d.guestOrderAccessToken
        ? { guestOrderAccessToken: d.guestOrderAccessToken }
        : {}),
    };

    return {
      success: true,
      data,
    };
  }
}
