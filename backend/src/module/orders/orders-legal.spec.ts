import { Test, TestingModule } from '@nestjs/testing';
import { OrdersService } from './orders.service';
import { AdminOrdersController } from './admin-orders.controller';
import { LegalAcceptanceService } from '../legal/services/legal-acceptance.service';
import { LegalDocType } from '../legal/dto/legal-acceptance.dto';
import {
  LegalAcceptanceRequiredException,
  LegalDocumentVersionChangedException,
  LegalReacceptanceRequiredException,
} from '../legal/exceptions/legal-domain.exceptions';
import { CheckoutSource } from './enums/checkout-source.enum';
import { DeliveryType } from './enums/delivery-type.enum';
import { PaymentMethod } from '../payments/enums/payment-method.enum';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { Customer } from '../customers/entities/customer.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { Branch } from '../branches/entities/branch.entity';
import { Product } from '../products/entities/product.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';

describe('Orders Legal Acceptance Integration (*.spec.ts)', () => {
  let ordersService: OrdersService;
  let adminOrdersController: AdminOrdersController;
  let legalAcceptanceService: jest.Mocked<Partial<LegalAcceptanceService>>;
  let orderRepository: jest.Mocked<Partial<any>>;

  const validCheckoutDto = {
    source: CheckoutSource.BUY_NOW,
    items: [
      {
        variantId: '123e4567-e89b-12d3-a456-426614174000',
        quantity: 1,
      },
    ],
    contact: {
      fullName: 'Comprador Invitado',
      email: 'invitado@test.com',
      phone: '+50371234567',
    },
    delivery: {
      deliveryType: DeliveryType.HOME_DELIVERY,
      departmentId: 'SS',
      districtId: 'SS-01',
      city: 'San Salvador',
      addressLine: 'Colonia Escalón',
    },
    paymentMethod: PaymentMethod.WOMPI,
    legalAcceptances: [
      { type: LegalDocType.TERMS, versionId: 'terms-v1', accepted: true },
      { type: LegalDocType.PRIVACY, versionId: 'privacy-v1', accepted: true },
    ],
  };

  beforeEach(async () => {
    legalAcceptanceService = {
      assertCustomerCanCheckout: jest.fn(),
      validateAcceptances: jest.fn(),
      recordOrderAcceptances: jest.fn(),
      getOrderAcceptances: jest.fn(),
    };

    orderRepository = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      manager: {
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn().mockResolvedValue(null),
        }),
        transaction: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminOrdersController],
      providers: [
        OrdersService,
        { provide: LegalAcceptanceService, useValue: legalAcceptanceService },
        { provide: getRepositoryToken(Order), useValue: orderRepository },
        { provide: getRepositoryToken(Customer), useValue: {} },
        { provide: getRepositoryToken(GuestCustomer), useValue: {} },
        { provide: getRepositoryToken(Branch), useValue: {} },
        { provide: getRepositoryToken(Product), useValue: {} },
        { provide: getRepositoryToken(ProductVariantConfig), useValue: {} },
        { provide: getRepositoryToken(CheckoutIdempotency), useValue: {} },
      ],
    }).compile();

    ordersService = module.get<OrdersService>(OrdersService);
    adminOrdersController = module.get<AdminOrdersController>(
      AdminOrdersController,
    );
  });

  describe('BE-04: Guest Checkout Legal Acceptance', () => {
    it('debe validar aceptaciones de términos y privacidad para compras de invitados', async () => {
      (
        legalAcceptanceService.validateAcceptances as jest.Mock
      ).mockRejectedValue(new LegalAcceptanceRequiredException());

      await expect(
        ordersService.checkout(
          { ...validCheckoutDto, legalAcceptances: [] } as any,
          undefined, // userId undefined -> Guest
          'b284dbca-9d10-4497-a681-4560b37c02b1',
        ),
      ).rejects.toThrow(LegalAcceptanceRequiredException);

      expect(legalAcceptanceService.validateAcceptances).toHaveBeenCalledWith(
        [],
      );
    });

    it('debe rechazar con 409 si la versión legal del invitado ha cambiado', async () => {
      (
        legalAcceptanceService.validateAcceptances as jest.Mock
      ).mockRejectedValue(new LegalDocumentVersionChangedException());

      await expect(
        ordersService.checkout(
          validCheckoutDto as any,
          undefined,
          'b284dbca-9d10-4497-a681-4560b37c02b1',
        ),
      ).rejects.toThrow(LegalDocumentVersionChangedException);
    });
  });

  describe('BE-03: Authenticated Customer Legal Gate in Checkout', () => {
    it('debe bloquear el checkout si el cliente autenticado tiene aceptaciones pendientes (409)', async () => {
      (
        legalAcceptanceService.assertCustomerCanCheckout as jest.Mock
      ).mockRejectedValue(new LegalReacceptanceRequiredException());

      await expect(
        ordersService.checkout(
          validCheckoutDto as any,
          'customer-uuid-1', // Cliente autenticado
          'b284dbca-9d10-4497-a681-4560b37c02b1',
        ),
      ).rejects.toThrow(LegalReacceptanceRequiredException);

      expect(
        legalAcceptanceService.assertCustomerCanCheckout,
      ).toHaveBeenCalledWith('customer-uuid-1');
    });
  });

  describe('BE-05: Admin Orders Detail Legal Evidence', () => {
    it('findOneForAdmin debe exponer legalAcceptances registradas en la orden', async () => {
      const mockOrder = {
        id: 'order-uuid-1',
        orderNumber: 'ORD-1234',
        customerId: null,
        contactSnapshot: {
          fullName: 'Comprador Invitado',
          email: 'invitado@test.com',
          legalAcceptances: [
            { type: 'TERMS', versionId: 'terms-v1', accepted: true },
            { type: 'PRIVACY', versionId: 'privacy-v1', accepted: true },
          ],
        },
      };

      (orderRepository.findOne as jest.Mock).mockResolvedValue(mockOrder);

      const res = await adminOrdersController.findOne('ORD-1234');

      expect(res.success).toBe(true);
      expect(res.data.customerType).toBe('GUEST');
      expect(res.data.legalAcceptances).toEqual(
        mockOrder.contactSnapshot.legalAcceptances,
      );
      expect(res.data.legalAcceptances).toHaveLength(2);
    });

    it('findOneForAdmin debe retornar datos enriquecidos (acceptedAt, publishedAt, historicalContentAvailable) si getOrderLegalAcceptanceDetails está implementado', async () => {
      const mockOrder = {
        id: 'order-uuid-2',
        orderNumber: 'ORD-5678',
        customerId: null,
        contactSnapshot: {
          fullName: 'Invitado',
          email: 'inv@test.com',
          legalAcceptances: [
            { type: 'TERMS', versionId: 'terms-v1', accepted: true },
          ],
        },
      };

      (orderRepository.findOne as jest.Mock).mockResolvedValue(mockOrder);
      (legalAcceptanceService as any).getOrderLegalAcceptanceDetails = jest
        .fn()
        .mockResolvedValue([
          {
            documentType: 'TERMS',
            versionId: 'terms-v1',
            acceptedAt: '2026-11-18T20:30:00.000Z',
            publishedAt: '2026-11-18T18:00:00.000Z',
            historicalContentAvailable: true,
          },
        ]);

      const res = await adminOrdersController.findOne('ORD-5678');

      expect(res.success).toBe(true);
      expect(res.data.legalAcceptances[0].acceptedAt).toBe(
        '2026-11-18T20:30:00.000Z',
      );
      expect(res.data.legalAcceptances[0].publishedAt).toBe(
        '2026-11-18T18:00:00.000Z',
      );
      expect(res.data.legalAcceptances[0].historicalContentAvailable).toBe(
        true,
      );
    });
  });
});
