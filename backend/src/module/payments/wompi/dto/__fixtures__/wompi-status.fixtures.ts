import { OrderStatus } from '../../../../orders/enums/order-status.enum';
import { PaymentAttemptStatus } from '../../../enums/payment-attempt-status.enum';
import { PaymentStatus } from '../../../enums/payment-status.enum';
import type { WompiPaymentStatusResponseDto } from '../wompi-status.dto';

export const WOMPI_STATUS_PENDING_FIXTURE: WompiPaymentStatusResponseDto = {
  orderNumber: 'ORD2026001',
  orderStatus: OrderStatus.NEW,
  paymentStatus: PaymentStatus.PENDING,
  attemptStatus: PaymentAttemptStatus.ACTIVE,
  paymentUrl: 'https://checkout.wompi.sv/l/987654',
  expiresAt: '2026-12-16T23:15:00.000Z',
  receiptStatus: 'NOT_AVAILABLE',
  pendingExternalSync: false,
  redirectHashVerified: false,
};

export const WOMPI_STATUS_APPROVED_RECEIPT_PENDING_FIXTURE: WompiPaymentStatusResponseDto =
  {
    orderNumber: 'ORD2026002',
    orderStatus: OrderStatus.PENDING,
    paymentStatus: PaymentStatus.APPROVED,
    attemptStatus: PaymentAttemptStatus.APPROVED,
    paymentUrl: null,
    expiresAt: null,
    receiptStatus: 'PENDING',
    pendingExternalSync: false,
    redirectHashVerified: true,
  };

export const WOMPI_STATUS_FAILED_FIXTURE: WompiPaymentStatusResponseDto = {
  orderNumber: 'ORD2026003',
  orderStatus: OrderStatus.NEW,
  paymentStatus: PaymentStatus.FAILED,
  attemptStatus: PaymentAttemptStatus.FAILED,
  paymentUrl: null,
  expiresAt: null,
  receiptStatus: 'NOT_AVAILABLE',
  pendingExternalSync: false,
  redirectHashVerified: false,
};

export const WOMPI_STATUS_UNKNOWN_FIXTURE: WompiPaymentStatusResponseDto = {
  orderNumber: 'ORD2026004',
  orderStatus: OrderStatus.NEW,
  paymentStatus: PaymentStatus.PENDING,
  attemptStatus: PaymentAttemptStatus.UNKNOWN,
  paymentUrl: null,
  expiresAt: null,
  receiptStatus: 'NOT_AVAILABLE',
  pendingExternalSync: true,
  redirectHashVerified: false,
};
