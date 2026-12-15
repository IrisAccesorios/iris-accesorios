import { OrderStatus } from '../../enums/order-status.enum';
import { DeliveryMethod } from '../../enums/delivery-method.enum';
import { DeliveryType } from '../../enums/delivery-type.enum';
import { PaymentMethod } from '../../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../../payments/enums/payment-status.enum';
import { PaymentAttemptStatus } from '../../../payments/enums/payment-attempt-status.enum';
import type { CheckoutResponseDto } from '../checkout-response.dto';

/**
 * Fixtures contractuales para coordinación Frontend <-> Backend (BE-WOMPI-19).
 * Regla de UI: la pantalla de resultado nunca debe confiar en query params de redirección
 * como confirmación final; debe consultar el estado real al backend usando `orderNumber`
 * (y `guestOrderAccessToken` si es invitado).
 */
export const CHECKOUT_WOMPI_ACTIVE_REGISTERED_FIXTURE: CheckoutResponseDto = {
  success: true,
  data: {
    orderNumber: 'ORD2026001',
    status: OrderStatus.NEW,
    paymentMethod: PaymentMethod.WOMPI,
    paymentStatus: PaymentStatus.PENDING,
    currency: 'USD',
    paymentDeadline: null,
    subtotal: '40.00',
    discountTotal: '0.00',
    shippingTotal: '4.00',
    total: '44.00',
    delivery: {
      deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      deliveryType: DeliveryType.HOME_DELIVERY,
      branchId: null,
      departmentId: 'SS',
      districtId: 'San_Salvador',
      city: 'San Salvador',
    },
    paymentId: 'pay-uuid-1',
    paymentAttemptId: 'att-uuid-1',
    attemptStatus: PaymentAttemptStatus.ACTIVE,
    paymentAttemptStatus: PaymentAttemptStatus.ACTIVE,
    merchantReference: 'IRIS-ORD2026001-ABCD1234',
    paymentUrl: 'https://checkout.wompi.sv/l/987654',
    expiresAt: '2026-12-15T20:15:00.000Z',
    reservationExpiresAt: '2026-12-15T20:15:00.000Z',
    paymentLinkExpiresAt: '2026-12-15T20:15:00.000Z',
    pendingExternalSync: false,
  },
};

export const CHECKOUT_WOMPI_PENDING_SYNC_GUEST_FIXTURE: CheckoutResponseDto = {
  success: true,
  data: {
    orderNumber: 'ORD2026002',
    status: OrderStatus.NEW,
    paymentMethod: PaymentMethod.WOMPI,
    paymentStatus: PaymentStatus.PENDING,
    currency: 'USD',
    paymentDeadline: null,
    subtotal: '25.00',
    discountTotal: '0.00',
    shippingTotal: '0.00',
    total: '25.00',
    delivery: {
      deliveryMethod: DeliveryMethod.PICKUP,
      deliveryType: DeliveryType.STORE_PICKUP,
      branchId: 'branch-uuid-1',
      departmentId: null,
      districtId: null,
      city: null,
    },
    paymentId: 'pay-uuid-2',
    paymentAttemptId: 'att-uuid-2',
    attemptStatus: PaymentAttemptStatus.UNKNOWN,
    paymentAttemptStatus: PaymentAttemptStatus.UNKNOWN,
    merchantReference: 'IRIS-ORD2026002-EFGH5678',
    paymentUrl: null,
    expiresAt: '2026-12-15T20:15:00.000Z',
    reservationExpiresAt: '2026-12-15T20:15:00.000Z',
    pendingExternalSync: true,
    guestOrderAccessToken: '<GUEST_ORDER_ACCESS_TOKEN>',
  },
};

export const CHECKOUT_PAY_AT_STORE_FIXTURE: CheckoutResponseDto = {
  success: true,
  data: {
    orderNumber: 'ORD2026003',
    status: OrderStatus.NEW,
    paymentMethod: PaymentMethod.PAY_AT_STORE,
    paymentStatus: PaymentStatus.PENDING,
    currency: 'USD',
    paymentDeadline: '2026-12-18T20:00:00.000Z',
    subtotal: '30.00',
    discountTotal: '0.00',
    shippingTotal: '0.00',
    total: '30.00',
    delivery: {
      deliveryMethod: DeliveryMethod.PICKUP,
      deliveryType: DeliveryType.STORE_PICKUP,
      branchId: 'branch-uuid-1',
      departmentId: null,
      districtId: null,
      city: null,
    },
    paymentUrl: null,
  },
};
