import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrderPricingService } from './order-pricing.service';
import { Customer } from '../../customers/entities/customer.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { OrderErrorCode } from '../enums/order-error-code.enum';

describe('OrderPricingService', () => {
  let service: OrderPricingService;

  const mockQueryBuilder = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
  };

  const mockManager = {
    getRepository: jest.fn().mockReturnValue({
      findOne: jest.fn(),
    }),
    createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
  };

  const mockCustomerRepo = {
    findOne: jest.fn(),
    manager: mockManager,
  };

  const mockBranchRepo = {
    findOne: jest.fn(),
  };

  const mockProductRepo = {
    findOne: jest.fn(),
  };

  const mockVariantConfigRepo = {
    findOne: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderPricingService,
        {
          provide: getRepositoryToken(Customer),
          useValue: mockCustomerRepo,
        },
        {
          provide: getRepositoryToken(Branch),
          useValue: mockBranchRepo,
        },
        {
          provide: getRepositoryToken(Product),
          useValue: mockProductRepo,
        },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
      ],
    }).compile();

    service = module.get<OrderPricingService>(OrderPricingService);
  });

  describe('calculateItemPrice', () => {
    it('debe calcular precio regular sin descuento cuando no hay promocion configurada', () => {
      const product = {
        salePrice: 100,
        discount: 0,
        discountStartsAt: null,
        discountEndsAt: null,
      } as any;

      const result = service.calculateItemPrice(product, 2);

      expect(result.salePrice).toBe(100);
      expect(result.discountPercentage).toBe(0);
      expect(result.discountAmount).toBe(0);
      expect(result.effectivePrice).toBe(100);
      expect(result.lineBaseTotal).toBe(200);
      expect(result.lineTotal).toBe(200);
      expect(result.lineDiscountTotal).toBe(0);
    });

    it('debe aplicar descuento porcentual si la vigencia temporal es valida', () => {
      const now = new Date('2026-10-29T12:00:00Z');
      const product = {
        salePrice: 50,
        discount: 20,
        discountStartsAt: new Date('2026-10-01T00:00:00Z'),
        discountEndsAt: new Date('2026-10-31T23:59:59Z'),
      } as any;

      const result = service.calculateItemPrice(product, 3, now);

      expect(result.salePrice).toBe(50);
      expect(result.discountPercentage).toBe(20);
      expect(result.discountAmount).toBe(10);
      expect(result.effectivePrice).toBe(40);
      expect(result.lineBaseTotal).toBe(150);
      expect(result.lineTotal).toBe(120);
      expect(result.lineDiscountTotal).toBe(30);
    });

    it('debe ignorar descuento si la promocion ha expirado', () => {
      const now = new Date('2026-10-29T12:00:00Z');
      const product = {
        salePrice: 80,
        discount: 15,
        discountStartsAt: new Date('2026-09-01T00:00:00Z'),
        discountEndsAt: new Date('2026-09-30T23:59:59Z'),
      } as any;

      const result = service.calculateItemPrice(product, 1, now);

      expect(result.discountPercentage).toBe(0);
      expect(result.effectivePrice).toBe(80);
      expect(result.lineTotal).toBe(80);
    });

    it('debe ignorar descuento si la fecha de inicio es futura', () => {
      const now = new Date('2026-10-29T12:00:00Z');
      const product = {
        salePrice: 60,
        discount: 25,
        discountStartsAt: new Date('2026-11-01T00:00:00Z'),
        discountEndsAt: new Date('2026-11-30T23:59:59Z'),
      } as any;

      const result = service.calculateItemPrice(product, 2, now);

      expect(result.discountPercentage).toBe(0);
      expect(result.effectivePrice).toBe(60);
      expect(result.lineTotal).toBe(120);
    });
  });

  describe('calculateShippingCost', () => {
    it('debe retornar costo cero para retiro en tienda', () => {
      const result = service.calculateShippingCost(DeliveryMethod.PICKUP, 150);

      expect(result.shippingTotal).toBe('0.00');
      expect(result.freeShippingApplied).toBe(false);
    });

    it('debe cobrar tarifa fija de envio si subtotal no alcanza umbral de envio gratis', () => {
      const result = service.calculateShippingCost(
        DeliveryMethod.HOME_DELIVERY,
        35.0,
      );

      expect(result.shippingTotal).toBe('4.00');
      expect(result.freeShippingApplied).toBe(false);
    });

    it('debe aplicar envio gratis si el subtotal supera o iguala el umbral minimo', () => {
      const result = service.calculateShippingCost(
        DeliveryMethod.HOME_DELIVERY,
        50.0,
      );

      expect(result.shippingTotal).toBe('0.00');
      expect(result.freeShippingApplied).toBe(true);
    });
  });

  describe('checkoutPreview', () => {
    const validCheckoutDto: any = {
      source: CheckoutSource.BUY_NOW,
      paymentMethod: PaymentMethod.CREDIT_CARD,
      delivery: {
        deliveryType: DeliveryType.HOME_DELIVERY,
        departmentId: '06',
        districtId: '0614',
        city: 'San Salvador Centro',
        addressLine: 'Colonia Escalon 123',
      },
      contact: {
        firstName: 'Carlos',
        lastName: 'Gomez',
        email: 'carlos.gomez@empresa.com',
        phone: '+50371234567',
      },
      items: [
        {
          productId: 'prod-uuid-1',
          variantId: 'var-uuid-1',
          quantity: 2,
          priceAtAdded: 25.0,
        },
      ],
    };

    it('debe rechazar pago en tienda con entrega a domicilio', async () => {
      const dto = {
        ...validCheckoutDto,
        paymentMethod: PaymentMethod.PAY_AT_STORE,
        delivery: {
          ...validCheckoutDto.delivery,
          deliveryType: DeliveryType.HOME_DELIVERY,
        },
      };

      await expect(service.checkoutPreview(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe rechazar email con formato no conforme a RFC 5322', async () => {
      const dto = {
        ...validCheckoutDto,
        contact: {
          ...validCheckoutDto.contact,
          email: 'correo-sin-arroba.com',
        },
      };

      await expect(service.checkoutPreview(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe rechazar telefono invalido con INVALID_CONTACT_PHONE y details.field contact.phone', async () => {
      const invalidPhones = ['0000', '01234567', '+50471234567', '7123-4567', '7123456', '712345678'];
      for (const phone of invalidPhones) {
        const dto = {
          ...validCheckoutDto,
          contact: {
            ...validCheckoutDto.contact,
            phone,
          },
        };

        try {
          await service.checkoutPreview(dto);
          fail(`Debería haber fallado para el teléfono: ${phone}`);
        } catch (error: any) {
          expect(error).toBeInstanceOf(BadRequestException);
          const response = error.getResponse();
          expect(response.code).toBe(OrderErrorCode.INVALID_CONTACT_PHONE);
          expect(response.details).toEqual({ field: 'contact.phone' });
        }
      }
    });

    it('debe admitir teléfonos válidos (71234567, 7123 4567, +50371234567) sin persistir datos', async () => {
      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        product: {
          id: 'prod-uuid-1',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          commercialName: 'Producto 1',
          salePrice: 25.0,
          inventory: { stock: 100 },
        },
        inventoryDetail: {
          id: 'inv-1',
          stock: 100,
        },
      });

      const validPhones = ['71234567', '7123 4567', '+50371234567'];
      for (const phone of validPhones) {
        const dto = {
          ...validCheckoutDto,
          contact: {
            ...validCheckoutDto.contact,
            phone,
          },
        };

        const result = await service.checkoutPreview(dto);
        expect(result.success).toBe(true);
        expect(dto.contact.phone).toBe('+50371234567');
      }
    });

    it('debe rechazar DUI con digito verificador invalido', async () => {
      const dto = {
        ...validCheckoutDto,
        contact: {
          ...validCheckoutDto.contact,
          dui: '12345678-0',
        },
      };

      await expect(service.checkoutPreview(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar NotFoundException si la sucursal seleccionada no existe en base de datos', async () => {
      const dto = {
        ...validCheckoutDto,
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: 'branch-non-existent',
        },
      };

      mockBranchRepo.findOne.mockResolvedValue(null);

      await expect(service.checkoutPreview(dto)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('debe lanzar BadRequestException si la sucursal esta inactiva', async () => {
      const dto = {
        ...validCheckoutDto,
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: 'branch-inactive-uuid',
        },
      };

      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-inactive-uuid',
        isActive: false,
        allowsPickup: true,
      });

      await expect(service.checkoutPreview(dto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException si el producto esta inactivo', async () => {
      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        product: {
          id: 'prod-uuid-1',
          commercialName: 'Monitor 4K',
          status: ProductStatus.INACTIVE,
          isActive: false,
          isPublished: true,
          deletedAt: null,
          salePrice: 25.0,
          inventory: { id: 'inv-uuid-1' },
        },
        inventoryDetail: {
          id: 'detail-uuid-1',
          quantity: 10,
          stock: 10,
        },
      });

      await expect(service.checkoutPreview(validCheckoutDto)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar ConflictException si el precio del carrito cambio respecto a catalogo', async () => {
      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        product: {
          id: 'prod-uuid-1',
          commercialName: 'Monitor 4K',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          salePrice: 30.0, // Precio actual cambio a 30 (esperaba 25)
          inventory: { id: 'inv-uuid-1' },
        },
        inventoryDetail: {
          id: 'detail-uuid-1',
          quantity: 10,
          stock: 10,
        },
      });

      await expect(service.checkoutPreview(validCheckoutDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('debe lanzar ConflictException si el stock disponible es insuficiente', async () => {
      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        product: {
          id: 'prod-uuid-1',
          commercialName: 'Monitor 4K',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          salePrice: 25.0,
          inventory: { id: 'inv-uuid-1' },
        },
        inventoryDetail: {
          id: 'detail-uuid-1',
          quantity: 1, // Solicitadas 2 unidades, stock 1
        },
      });

      await expect(service.checkoutPreview(validCheckoutDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('debe calcular exitosamente el resumen preliminar con envio gratis si aplica', async () => {
      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        product: {
          id: 'prod-uuid-1',
          commercialName: 'Monitor 4K',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          salePrice: 25.0,
          inventory: { id: 'inv-uuid-1' },
        },
        inventoryDetail: {
          id: 'detail-uuid-1',
          quantity: 10,
          stock: 10,
        },
      });

      const result = await service.checkoutPreview(validCheckoutDto);

      expect(result.success).toBe(true);
      expect(result.data.subtotal).toBe('50.00');
      expect(result.data.discountTotal).toBe('0.00');
      expect(result.data.shippingTotal).toBe('0.00');
      expect(result.data.total).toBe('50.00');
      expect(result.data.freeShippingApplied).toBe(true);
    });
  });
});
