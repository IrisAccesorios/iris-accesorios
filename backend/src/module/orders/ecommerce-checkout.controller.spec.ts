import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  HttpStatus,
  ValidationPipe,
} from '@nestjs/common';
import { EcommerceCheckoutController } from './ecommerce-checkout.controller';
import { OrdersService } from './orders.service';
import { CheckoutPreviewDto } from './dto/checkout.dto';
import { CheckoutSource } from './enums/checkout-source.enum';
import { DeliveryType } from './enums/delivery-type.enum';
import { PaymentMethod } from '../payments/enums/payment-method.enum';
import { CHECKOUT_PREVIEW_FIXTURES } from './__fixtures__/checkout-preview.fixtures';

describe('EcommerceCheckoutController', () => {
  let controller: EcommerceCheckoutController;
  let ordersService: any;

  beforeEach(async () => {
    ordersService = {
      checkoutPreview: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EcommerceCheckoutController],
      providers: [{ provide: OrdersService, useValue: ordersService }],
    }).compile();

    controller = module.get<EcommerceCheckoutController>(
      EcommerceCheckoutController,
    );
  });

  it('debe estar definido el controlador', () => {
    expect(controller).toBeDefined();
  });

  describe('preview', () => {
    it('debe llamar a ordersService.checkoutPreview con WOMPI y exponer metadata de métodos habilitados', async () => {
      const checkoutDto: CheckoutPreviewDto = {
        source: CheckoutSource.BUY_NOW,
        items: [
          {
            variantId: '123e4567-e89b-12d3-a456-426614174000',
            quantity: 1,
            priceAtAdded: '25.00',
          },
        ],
        contact: {
          fullName: 'Pedro Lopez',
          email: 'pedro@example.com',
          phone: '+50379999999',
        },
        delivery: {
          deliveryType: DeliveryType.HOME_DELIVERY,
          departmentId: '06',
          districtId: '0614',
          city: 'San Salvador',
          addressLine: 'Calle Principal #1',
        },
        paymentMethod: PaymentMethod.WOMPI,
      };

      const req = { user: { id: 'user-uuid-123' } };
      const xCartToken = 'cart-token-456';
      const mockResult =
        CHECKOUT_PREVIEW_FIXTURES.HOME_DELIVERY.responses.wompiEnabledSuccess
          .body;

      ordersService.checkoutPreview.mockResolvedValue(mockResult);

      const result = await controller.preview(checkoutDto, req, xCartToken);

      expect(ordersService.checkoutPreview).toHaveBeenCalledWith(
        checkoutDto,
        'user-uuid-123',
        'cart-token-456',
      );
      expect(result).toEqual(mockResult);
      expect(result.data.availablePaymentMethods).toEqual(['WOMPI']);
      expect(result.data.currency).toBe('USD');
    });

    it('debe aceptar CheckoutPreviewDto sin paymentMethod vía ValidationPipe para descubrir métodos disponibles', async () => {
      const pipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.BAD_REQUEST,
      });

      const payloadWithoutMethod = {
        source: CheckoutSource.CART,
        contact: {
          fullName: 'Ana Martínez',
          email: 'ana@example.com',
          phone: '+50371112222',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: '123e4567-e89b-12d3-a456-426614174888',
        },
      };

      const validated = await pipe.transform(payloadWithoutMethod, {
        type: 'body',
        metatype: CheckoutPreviewDto,
      });

      expect(validated).toBeInstanceOf(CheckoutPreviewDto);
      expect(validated.paymentMethod).toBeUndefined();
    });

    it('debe propagar errores de política (CARD, WOMPI_PAYMENT_DISABLED, PAY_AT_STORE_DISABLED_BY_POLICY)', async () => {
      ordersService.checkoutPreview.mockRejectedValueOnce(
        new BadRequestException(
          CHECKOUT_PREVIEW_FIXTURES.HOME_DELIVERY.responses
            .cardRejectedPermanently.body.error,
        ),
      );

      await expect(
        controller.preview(
          {
            ...CHECKOUT_PREVIEW_FIXTURES.HOME_DELIVERY.request,
            paymentMethod: PaymentMethod.CARD,
          } as any,
          { user: undefined },
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'HISTORICAL_PAYMENT_METHOD_DEPRECATED',
        }),
      });
    });
  });
});
