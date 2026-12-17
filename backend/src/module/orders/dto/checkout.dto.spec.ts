import {
  BadRequestException,
  HttpStatus,
  ValidationPipe,
} from '@nestjs/common';
import { CheckoutDto, CheckoutPreviewDto } from './checkout.dto';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { MAX_CHECKOUT_ITEM_QUANTITY } from '../utils/checkout-payload-guard.util';

describe('BE-WOMPI-12 — CheckoutDto & CheckoutPreviewDto Validation', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    errorHttpStatusCode: HttpStatus.BAD_REQUEST,
    exceptionFactory: (errors) =>
      new BadRequestException({
        code: 'VALIDATION_ERROR',
        details: errors.map((e) => e.property),
      }),
  });

  const validWompiBuyNowPayload = {
    source: CheckoutSource.BUY_NOW,
    items: [
      {
        variantId: '123e4567-e89b-12d3-a456-426614174000',
        quantity: 2,
        priceAtAdded: '25.00',
      },
    ],
    contact: {
      fullName: 'María Pérez',
      email: 'maria.perez@example.com',
      phone: '+50371234567',
    },
    delivery: {
      deliveryType: DeliveryType.HOME_DELIVERY,
      departmentId: '06',
      districtId: '0614',
      city: 'San Salvador',
      addressLine: 'Colonia Escalón #123',
    },
    paymentMethod: PaymentMethod.WOMPI,
  };

  it('acepta payload mínimo válido con WOMPI sin card, PAN ni CVV', async () => {
    const validated = await pipe.transform(validWompiBuyNowPayload, {
      type: 'body',
      metatype: CheckoutDto,
    });

    expect(validated).toBeInstanceOf(CheckoutDto);
    expect(validated.paymentMethod).toBe(PaymentMethod.WOMPI);
    expect(validated.card).toBeUndefined();
  });

  it('acepta CheckoutPreviewDto sin paymentMethod', async () => {
    const { paymentMethod: _omitted, ...previewPayload } =
      validWompiBuyNowPayload;
    const validated = await pipe.transform(previewPayload, {
      type: 'body',
      metatype: CheckoutPreviewDto,
    });

    expect(validated).toBeInstanceOf(CheckoutPreviewDto);
    expect(validated.paymentMethod).toBeUndefined();
  });

  it.each([
    [
      'card',
      { cardLastFour: '4242', cardBrand: 'Visa', simulateSuccess: true },
    ],
    ['cardNumber', '4242424242424242'],
    ['pan', '4242424242424242'],
    ['cvv', '123'],
    ['cardLastFour', '4242'],
    ['cardBrand', 'Visa'],
    ['cardToken', 'tok_sandbox_123'],
    ['simulateSuccess', true],
  ])(
    'rechaza campo de tarjeta o simulación "%s" con HTTP 400',
    async (field, value) => {
      await expect(
        pipe.transform(
          {
            ...validWompiBuyNowPayload,
            [field]: value,
          },
          { type: 'body', metatype: CheckoutDto },
        ),
      ).rejects.toThrow(BadRequestException);
    },
  );

  it.each([
    ['total', '1.00'],
    ['totalAmount', '1.00'],
    ['subtotal', '1.00'],
    ['discountTotal', '99.00'],
    ['shippingTotal', '0.00'],
    ['customerId', '99999999-9999-4999-8999-999999999999'],
  ])(
    'rechaza campo manipulado por el cliente "%s" con HTTP 400',
    async (field, value) => {
      await expect(
        pipe.transform(
          {
            ...validWompiBuyNowPayload,
            [field]: value,
          },
          { type: 'body', metatype: CheckoutDto },
        ),
      ).rejects.toThrow(BadRequestException);
    },
  );

  it('rechaza CheckoutSource fuera de enum, cantidades negativas/cero/excesivas y contacto o entrega incompletos', async () => {
    await expect(
      pipe.transform(
        { ...validWompiBuyNowPayload, source: 'INVALID_SOURCE' },
        { type: 'body', metatype: CheckoutDto },
      ),
    ).rejects.toThrow(BadRequestException);

    for (const badQty of [0, -1, 1.5, MAX_CHECKOUT_ITEM_QUANTITY + 1]) {
      await expect(
        pipe.transform(
          {
            ...validWompiBuyNowPayload,
            items: [
              {
                variantId: '123e4567-e89b-12d3-a456-426614174000',
                quantity: badQty,
              },
            ],
          },
          { type: 'body', metatype: CheckoutDto },
        ),
      ).rejects.toThrow(BadRequestException);
    }

    await expect(
      pipe.transform(
        {
          ...validWompiBuyNowPayload,
          contact: {
            fullName: '',
            email: 'invalid-email',
            phone: '',
          },
        },
        { type: 'body', metatype: CheckoutDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          ...validWompiBuyNowPayload,
          delivery: {
            deliveryType: DeliveryType.HOME_DELIVERY,
            departmentId: '06',
          },
        },
        { type: 'body', metatype: CheckoutDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          ...validWompiBuyNowPayload,
          delivery: {
            deliveryType: DeliveryType.STORE_PICKUP,
          },
        },
        { type: 'body', metatype: CheckoutDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
