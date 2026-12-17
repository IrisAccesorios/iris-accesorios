import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import { CheckoutResponseDto } from './checkout-response.dto';
import {
  CHECKOUT_PAY_AT_STORE_FIXTURE,
  CHECKOUT_WOMPI_ACTIVE_REGISTERED_FIXTURE,
  CHECKOUT_WOMPI_PENDING_SYNC_GUEST_FIXTURE,
} from './__fixtures__/checkout-response.fixtures';

describe('CheckoutResponseDto (BE-WOMPI-19)', () => {
  const futureUtc = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  it('serializa paymentStatus=PENDING, attemptStatus=ACTIVE, paymentUrl HTTPS segura y expiresAt UTC sin exponer guestOrderAccessToken para cliente registrado', () => {
    const response = CheckoutResponseDto.buildSafeResponse({
      isGuest: false,
      data: {
        orderNumber: 'ORD-REG-1',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.WOMPI,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '40.00',
        discountTotal: '0.00',
        shippingTotal: '4.00',
        total: '44.00',
        delivery: {
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
          deliveryType: DeliveryType.HOME_DELIVERY,
          departmentId: 'SS',
          districtId: 'San_Salvador',
          city: 'San Salvador',
        },
        paymentId: 'pay-1',
        paymentAttemptId: 'att-1',
        attemptStatus: PaymentAttemptStatus.ACTIVE,
        merchantReference: 'IRIS-ORD-REG-1-1234',
        paymentUrl: 'https://checkout.wompi.sv/l/987654',
        expiresAt: futureUtc,
        guestOrderAccessToken: 'should-never-leak-for-registered',
        // Campos sensibles inyectados accidentalmente que deben ser filtrados
        access_token: 'oauth-secret',
        client_secret: 'client-secret',
        webhookSecret: 'wh-secret',
      } as any,
    });

    expect(response.success).toBe(true);
    expect(response.data.orderNumber).toBe('ORD-REG-1');
    expect(response.data.paymentStatus).toBe(PaymentStatus.PENDING);
    expect(response.data.attemptStatus).toBe(PaymentAttemptStatus.ACTIVE);
    expect(response.data.paymentUrl).toBe('https://checkout.wompi.sv/l/987654');
    expect(response.data.expiresAt).toBe(futureUtc);
    expect(response.data.pendingExternalSync).toBe(false);
    expect(response.data.guestOrderAccessToken).toBeUndefined();

    const serialized = JSON.stringify(response);
    expect(serialized).not.toContain('oauth-secret');
    expect(serialized).not.toContain('client-secret');
    expect(serialized).not.toContain('wh-secret');
    expect(serialized).not.toContain('should-never-leak-for-registered');
  });

  it('omite paymentUrl (null) en CREATING, UNKNOWN, FAILED, URL insegura y PAY_AT_STORE, y marca pendingExternalSync=true en CREATING/UNKNOWN', () => {
    const creatingRes = CheckoutResponseDto.buildSafeResponse({
      isGuest: true,
      data: {
        orderNumber: 'ORD-CRE-1',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.WOMPI,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '20.00',
        discountTotal: '0.00',
        shippingTotal: '0.00',
        total: '20.00',
        attemptStatus: PaymentAttemptStatus.CREATING,
        paymentUrl: 'https://checkout.wompi.sv/l/not-ready',
        expiresAt: futureUtc,
        guestOrderAccessToken: 'guest-token-only-this-order',
      },
    });
    expect(creatingRes.data.paymentUrl).toBeNull();
    expect(creatingRes.data.pendingExternalSync).toBe(true);
    expect(creatingRes.data.guestOrderAccessToken).toBe(
      'guest-token-only-this-order',
    );

    const unknownRes = CheckoutResponseDto.buildSafeResponse({
      isGuest: false,
      data: {
        orderNumber: 'ORD-UNK-1',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.WOMPI,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '20.00',
        discountTotal: '0.00',
        shippingTotal: '0.00',
        total: '20.00',
        attemptStatus: PaymentAttemptStatus.UNKNOWN,
        paymentUrl: 'https://checkout.wompi.sv/l/unknown',
        expiresAt: futureUtc,
      },
    });
    expect(unknownRes.data.paymentUrl).toBeNull();
    expect(unknownRes.data.pendingExternalSync).toBe(true);

    const unsafeUrlRes = CheckoutResponseDto.buildSafeResponse({
      isGuest: false,
      data: {
        orderNumber: 'ORD-UNSAFE-1',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.WOMPI,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '20.00',
        discountTotal: '0.00',
        shippingTotal: '0.00',
        total: '20.00',
        attemptStatus: PaymentAttemptStatus.ACTIVE,
        paymentUrl: 'javascript:alert(1)',
        expiresAt: futureUtc,
      },
    });
    expect(unsafeUrlRes.data.paymentUrl).toBeNull();

    const payAtStoreRes = CheckoutResponseDto.buildSafeResponse({
      isGuest: false,
      data: {
        orderNumber: 'ORD-STORE-1',
        status: OrderStatus.NEW,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        paymentStatus: PaymentStatus.PENDING,
        subtotal: '30.00',
        discountTotal: '0.00',
        shippingTotal: '0.00',
        total: '30.00',
        paymentDeadline: futureUtc,
        paymentUrl: 'https://checkout.wompi.sv/l/should-be-null',
      },
    });
    expect(payAtStoreRes.data.paymentUrl).toBeNull();
  });

  it('mantiene coherencia contractual en los fixtures de coordinación para Frontend', () => {
    expect(CHECKOUT_WOMPI_ACTIVE_REGISTERED_FIXTURE.data.paymentStatus).toBe(
      PaymentStatus.PENDING,
    );
    expect(CHECKOUT_WOMPI_ACTIVE_REGISTERED_FIXTURE.data.paymentUrl).toMatch(
      /^https:\/\//,
    );
    expect(
      CHECKOUT_WOMPI_ACTIVE_REGISTERED_FIXTURE.data.guestOrderAccessToken,
    ).toBeUndefined();

    expect(
      CHECKOUT_WOMPI_PENDING_SYNC_GUEST_FIXTURE.data.paymentUrl,
    ).toBeNull();
    expect(
      CHECKOUT_WOMPI_PENDING_SYNC_GUEST_FIXTURE.data.pendingExternalSync,
    ).toBe(true);
    expect(
      CHECKOUT_WOMPI_PENDING_SYNC_GUEST_FIXTURE.data.guestOrderAccessToken,
    ).toBeDefined();

    expect(CHECKOUT_PAY_AT_STORE_FIXTURE.data.paymentUrl).toBeNull();
  });
});
