import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';

export type WompiReceiptAvailabilityStatus =
  | 'PENDING'
  | 'READY'
  | 'FAILED'
  | 'NOT_AVAILABLE';

export class WompiPaymentStatusResponseDto {
  @ApiProperty({ example: 'ORD2026001' })
  orderNumber!: string;

  @ApiProperty({ enum: OrderStatus, example: OrderStatus.PENDING })
  orderStatus!: OrderStatus;

  @ApiProperty({ enum: PaymentStatus, example: PaymentStatus.PENDING })
  paymentStatus!: PaymentStatus;

  @ApiPropertyOptional({
    enum: PaymentAttemptStatus,
    nullable: true,
    example: PaymentAttemptStatus.ACTIVE,
  })
  attemptStatus!: PaymentAttemptStatus | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'URL segura HTTPS únicamente si el intento está ACTIVE y vigente en UTC; null si venció, fue desactivado o ya finalizó.',
    example: 'https://checkout.wompi.sv/l/987654',
  })
  paymentUrl!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Fecha de expiración UTC ISO-8601 únicamente cuando el enlace está ACTIVE y vigente.',
    example: '2026-12-16T23:15:00.000Z',
  })
  expiresAt!: string | null;

  @ApiProperty({
    enum: ['PENDING', 'READY', 'FAILED', 'NOT_AVAILABLE'],
    description:
      'NOT_AVAILABLE cuando el pago aún está pendiente o fallido; PENDING cuando ya está APPROVED pero el comprobante sigue descargándose; READY cuando el PDF está listo.',
    example: 'NOT_AVAILABLE',
  })
  receiptStatus!: WompiReceiptAvailabilityStatus;

  @ApiProperty({ example: false })
  pendingExternalSync!: boolean;

  @ApiProperty({ example: false })
  redirectHashVerified!: boolean;
}
