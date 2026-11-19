import { Test, TestingModule } from '@nestjs/testing';
import { PosSalesController } from './pos-sales.controller';
import { PosSalesService } from './sales.service';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { PosCheckoutDto } from './dto/pos-checkout.dto';
import { PosSaleResponseDto } from './dto/pos-sale-response.dto';
import { PosCheckoutResponseDto } from './dto/pos-checkout-response.dto';
import { PosItemType } from './enums/pos-item-type.enum';
import { PosPaymentMethod } from './enums/pos-payment-method.enum';
import { TaxClassification } from './enums/tax-classification.enum';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { UsersService } from '../users/users.service';

describe('PosSalesController', () => {
  let controller: PosSalesController;
  let service: PosSalesService;

  const mockSaleResponse: PosSaleResponseDto = {
    id: 'sale-uuid-1',
    saleNumber: 'SALE-1001',
    branchId: null,
    customerId: null,
    summary: {
      subtotal: 35.0,
      discount: 0.0,
      taxableBase: 30.97,
      taxIncluded: 4.03,
      exemptAmount: 0.0,
      nonSubjectAmount: 0.0,
      total: 35.0,
    },
    subtotalAmount: 35.0,
    discountPercentage: 0,
    discountAmount: 0,
    taxableBase: 30.97,
    taxIncluded: 4.03,
    totalAmount: 35.0,
    status: 'COMPLETED',
    createdAt: new Date(),
    details: [
      {
        id: 'det-1',
        itemType: PosItemType.SERVICE,
        productId: null,
        variantId: null,
        serviceId: 'serv-uuid-1',
        itemName: 'Mantenimiento Preventivo',
        sku: null,
        unitPrice: 35.0,
        quantity: 1,
        originalSubtotal: 35.0,
        discountAmount: 0,
        subtotal: 35.0,
        taxClassification: TaxClassification.TAXABLE,
        taxableBase: 30.97,
        taxIncluded: 4.03,
        notes: 'Notas de servicio',
        createdAt: new Date(),
      },
    ],
  };

  const mockCheckoutResponse: PosCheckoutResponseDto = {
    ...mockSaleResponse,
    paymentMethod: PosPaymentMethod.CASH,
    dteType: '01',
    amountReceived: 50.0,
    change: 15.0,
  };

  const mockPosSalesService = {
    createSale: jest.fn().mockResolvedValue(mockSaleResponse),
    processCheckout: jest.fn().mockResolvedValue(mockCheckoutResponse),
  };

  const mockUsersService = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PosSalesController],
      providers: [
        {
          provide: PosSalesService,
          useValue: mockPosSalesService,
        },
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<PosSalesController>(PosSalesController);
    service = module.get<PosSalesService>(PosSalesService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('POST /api/v1/pos/sales', () => {
    it('debe procesar una venta POS con ítems de servicio y retornar el resumen del ticket', async () => {
      const dto: CreatePosSaleDto = {
        items: [
          {
            itemType: PosItemType.SERVICE,
            serviceId: 'serv-uuid-1',
            quantity: 1,
            notes: 'Notas de servicio',
          },
        ],
      };

      const mockUser = { id: 'user-uuid-1', permissions: ['pos.sales.create', 'pos.discounts.apply'] };
      const result = await controller.create(dto, mockUser);

      expect(result).toEqual({ data: mockSaleResponse });
      expect(service.createSale).toHaveBeenCalledWith(dto, 'user-uuid-1', [
        'pos.sales.create',
        'pos.discounts.apply',
      ]);
    });
  });

  describe('POST /api/v1/pos/sales/checkout', () => {
    it('debe orquestar el checkout completo en POS con pago en efectivo y cálculo de vuelto', async () => {
      const dto: PosCheckoutDto = {
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 50.0,
        items: [
          {
            itemType: PosItemType.SERVICE,
            serviceId: 'serv-uuid-1',
            quantity: 1,
            notes: 'Notas de servicio',
          },
        ],
      };

      const mockUser = { id: 'user-uuid-1', permissions: ['pos.sales.create', 'pos.checkout.execute'] };
      const result = await controller.checkout(dto, undefined, undefined, mockUser);

      expect(result).toEqual({ data: mockCheckoutResponse });
      expect(service.processCheckout).toHaveBeenCalledWith(
        dto,
        'user-uuid-1',
        ['pos.sales.create', 'pos.checkout.execute'],
        undefined,
      );
    });
  });
});
