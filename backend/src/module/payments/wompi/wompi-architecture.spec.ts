import { BadRequestException } from '@nestjs/common';
import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NeonStorageService } from '../../storage/neon-storage.service';
import { instanceToPlain } from 'class-transformer';
import { Cart } from '../../cart/entities/cart.entity';
import { Order } from '../../orders/entities/order.entity';
import { DeliveryType } from '../../orders/enums/delivery-type.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { PosPaymentMethod } from '../../sales/enums/pos-payment-method.enum';
import { PasswordResetToken } from '../../users/entities/password-reset-token.entity';
import { RefreshToken } from '../../users/entities/refresh-token.entity';
import { User } from '../../users/entities/user.entity';
import { Payment } from '../entities/payment.entity';
import { PaymentAttempt } from '../entities/payment-attempt.entity';
import { PaymentReceipt } from '../entities/payment-receipt.entity';
import { PaymentWebhookEvent } from '../entities/payment-webhook-event.entity';
import { PaymentMethod } from '../enums/payment-method.enum';
import { PaymentStatus } from '../enums/payment-status.enum';
import { PaymentsModule } from '../payments.module';
import {
  EcommercePaymentMethodPolicy,
  MockWompiProvider,
  TargetEcommercePaymentMethod,
  WOMPI_PROVIDER,
  WompiProvider,
} from './index';

describe('BE-WOMPI-01 Architecture & Channel Limits', () => {
  describe('PaymentsModule DI resolution without Wompi credentials', () => {
    let moduleRef: TestingModule;
    let wompiProvider: WompiProvider;
    let policy: EcommercePaymentMethodPolicy;

    beforeAll(async () => {
      const mockRepository = {
        findOne: jest.fn(),
        find: jest.fn(),
        create: jest.fn(),
        save: jest.fn(),
        manager: {
          transaction: jest.fn(),
        },
      };

      @Global()
      @Module({
        providers: [
          {
            provide: DataSource,
            useValue: {
              transaction: jest.fn(),
              getRepository: jest.fn(() => mockRepository),
              createQueryRunner: jest.fn(),
            },
          },
          {
            provide: NeonStorageService,
            useValue: {
              upload: jest.fn(),
              getObject: jest.fn(),
              headObject: jest.fn(),
              getSignedDownloadUrl: jest.fn(),
            },
          },
        ],
        exports: [DataSource, NeonStorageService],
      })
      class MockDataSourceModule {}

      moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [
              () => ({
                // Solo secreto JWT sintético para AuthModule; cero credenciales Wompi
                JWT_SECRET: 'unit-test-only-jwt-secret',
                JWT_EXPIRES_IN: '15m',
              }),
            ],
          }),
          MockDataSourceModule,
          PaymentsModule,
        ],
      })
        .overrideProvider(getRepositoryToken(Payment))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(PaymentAttempt))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(PaymentReceipt))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(PaymentWebhookEvent))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(Order))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(User))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(Cart))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(RefreshToken))
        .useValue(mockRepository)
        .overrideProvider(getRepositoryToken(PasswordResetToken))
        .useValue(mockRepository)
        .compile();

      wompiProvider = moduleRef.get<WompiProvider>(WOMPI_PROVIDER);
      policy = moduleRef.get<EcommercePaymentMethodPolicy>(
        EcommercePaymentMethodPolicy,
      );
    });

    afterAll(async () => {
      if (moduleRef) {
        await moduleRef.close();
      }
    });

    it('should resolve WOMPI_PROVIDER to MockWompiProvider without WOMPI_CLIENT_ID or WOMPI_CLIENT_SECRET', () => {
      expect(process.env.WOMPI_CLIENT_ID).toBeUndefined();
      expect(process.env.WOMPI_CLIENT_SECRET).toBeUndefined();
      expect(wompiProvider).toBeDefined();
      expect(wompiProvider).toBeInstanceOf(MockWompiProvider);
    });

    it('should execute deterministic MockWompiProvider lifecycle (createLink -> getLink -> disableLink -> getTransaction -> getReceipt)', async () => {
      const created = await wompiProvider.createLink({
        amount: 49.95,
        currency: 'USD',
        reference: 'A7K29P4Q',
        description: 'Pedido A7K29P4Q - Iris Accesorios',
        customerEmail: 'cliente@example.com',
      });

      expect(created.linkId).toContain('mock-wompi-link-A7K29P4Q');
      expect(created.status).toBe('ACTIVE');
      expect(created.amount).toBe('49.95');
      expect(created.currency).toBe('USD');
      expect(created.urlEnlace).toContain(created.linkId);

      const fetched = await wompiProvider.getLink(created.linkId);
      expect(fetched.linkId).toBe(created.linkId);
      expect(fetched.status).toBe('ACTIVE');

      const disabled = await wompiProvider.disableLink(created.linkId);
      expect(disabled.disabled).toBe(true);
      expect(disabled.status).toBe('DISABLED');

      const afterDisable = await wompiProvider.getLink(created.linkId);
      expect(afterDisable.status).toBe('DISABLED');

      const tx = await wompiProvider.getTransaction('mock-tx-1001');
      expect(tx.transactionId).toBe('mock-tx-1001');
      expect(tx.status).toBe('PENDING');
      expect(tx.isSandbox).toBe(true);

      const receipt = await wompiProvider.getReceipt('mock-tx-1001');
      expect(receipt.contentType).toBe('application/pdf');
      expect(receipt.content.toString('utf-8')).toContain('%PDF-1.4');
      expect(receipt.byteLength).toBe(receipt.content.byteLength);
    });

    it('should resolve EcommercePaymentMethodPolicy via DI with PAY_AT_STORE disabled by default', () => {
      expect(policy).toBeDefined();
      expect(policy.isPayAtStoreAuthorized()).toBe(false);
    });
  });

  describe('EcommercePaymentMethodPolicy channel rules', () => {
    it('should allow WOMPI for both HOME_DELIVERY and STORE_PICKUP when WOMPI_ENABLED=true', () => {
      const policy = new EcommercePaymentMethodPolicy();

      expect(
        policy.assertAllowedForNewCheckout(
          TargetEcommercePaymentMethod.WOMPI,
          DeliveryType.HOME_DELIVERY,
          { wompiEnabled: true },
        ),
      ).toBe(TargetEcommercePaymentMethod.WOMPI);

      expect(
        policy.assertAllowedForNewCheckout(
          TargetEcommercePaymentMethod.WOMPI,
          DeliveryType.STORE_PICKUP,
          { wompiEnabled: true },
        ),
      ).toBe(TargetEcommercePaymentMethod.WOMPI);
    });

    it('should reject CARD and unsupported online methods for new Ecommerce checkouts', () => {
      const policy = new EcommercePaymentMethodPolicy();

      expect(() =>
        policy.assertAllowedForNewCheckout(
          PaymentMethod.CARD,
          DeliveryType.HOME_DELIVERY,
        ),
      ).toThrow(BadRequestException);

      expect(() =>
        policy.assertAllowedForNewCheckout(
          'PAYPAL',
          DeliveryType.HOME_DELIVERY,
        ),
      ).toThrow(BadRequestException);
    });

    it('should always block PAY_AT_STORE on HOME_DELIVERY and allow on STORE_PICKUP only when authorized', () => {
      const configDisabled = {
        get: jest.fn().mockReturnValue('false'),
      } as unknown as ConfigService;
      const disabledPolicy = new EcommercePaymentMethodPolicy(configDisabled);

      expect(() =>
        disabledPolicy.assertAllowedForNewCheckout(
          PaymentMethod.PAY_AT_STORE,
          DeliveryType.HOME_DELIVERY,
        ),
      ).toThrow(BadRequestException);

      expect(() =>
        disabledPolicy.assertAllowedForNewCheckout(
          PaymentMethod.PAY_AT_STORE,
          DeliveryType.STORE_PICKUP,
        ),
      ).toThrow(BadRequestException);

      const configEnabled = {
        get: jest.fn().mockReturnValue('true'),
      } as unknown as ConfigService;
      const authorizedPolicy = new EcommercePaymentMethodPolicy(configEnabled);

      expect(() =>
        authorizedPolicy.assertAllowedForNewCheckout(
          PaymentMethod.PAY_AT_STORE,
          DeliveryType.HOME_DELIVERY,
        ),
      ).toThrow(BadRequestException);

      expect(
        authorizedPolicy.assertAllowedForNewCheckout(
          PaymentMethod.PAY_AT_STORE,
          DeliveryType.STORE_PICKUP,
        ),
      ).toBe(TargetEcommercePaymentMethod.PAY_AT_STORE);
    });
  });

  describe('Historical CARD order read-only compatibility & POS enum immutability', () => {
    it('should read and serialize a historical order with PaymentMethod.CARD without mutating state or invoking Wompi', () => {
      const wompiSpyProvider: WompiProvider = {
        createLink: jest.fn(),
        getLink: jest.fn(),
        disableLink: jest.fn(),
        getTransaction: jest.fn(),
        getReceipt: jest.fn(),
      };
      const policy = new EcommercePaymentMethodPolicy();

      const historicalOrder = Object.freeze({
        id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
        orderNumber: 'HIST0001',
        status: OrderStatus.DELIVERED,
        totalAmount: '85.00',
        payment: Object.freeze({
          id: 'b0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
          orderId: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
          paymentMethod: PaymentMethod.CARD,
          status: PaymentStatus.APPROVED,
          amount: '85.00',
          currency: 'USD',
          cardLastFour: '4242',
          cardBrand: 'Visa',
        }),
      });

      const readView = policy.toReadOnlyOrderPaymentView(
        historicalOrder.payment,
      );
      const serialized = instanceToPlain({
        orderNumber: historicalOrder.orderNumber,
        status: historicalOrder.status,
        payment: readView,
      });

      expect(policy.isHistoricalReadOnlyMethod(PaymentMethod.CARD)).toBe(true);
      expect(policy.requiresOnlineGateway(PaymentMethod.CARD)).toBe(false);
      expect(readView.isHistoricalReadOnly).toBe(true);
      expect(readView.requiresWompiSync).toBe(false);
      expect(serialized).toEqual({
        orderNumber: 'HIST0001',
        status: OrderStatus.DELIVERED,
        payment: {
          paymentMethod: 'CARD',
          status: PaymentStatus.APPROVED,
          amount: '85.00',
          currency: 'USD',
          isHistoricalReadOnly: true,
          requiresWompiSync: false,
          cardLastFour: '4242',
          cardBrand: 'Visa',
        },
      });
      expect(historicalOrder.status).toBe(OrderStatus.DELIVERED);
      expect(historicalOrder.payment.status).toBe(PaymentStatus.APPROVED);
      expect(wompiSpyProvider.createLink).not.toHaveBeenCalled();
      expect(wompiSpyProvider.getLink).not.toHaveBeenCalled();
      expect(wompiSpyProvider.getTransaction).not.toHaveBeenCalled();
    });

    it('should preserve PosPaymentMethod values strictly as CASH, CARD, TRANSFER', () => {
      expect(PosPaymentMethod.CASH).toBe('CASH');
      expect(PosPaymentMethod.CARD).toBe('CARD');
      expect(PosPaymentMethod.TRANSFER).toBe('TRANSFER');
      expect(Object.values(PosPaymentMethod)).toEqual([
        'CASH',
        'CARD',
        'TRANSFER',
      ]);
    });
  });
});
