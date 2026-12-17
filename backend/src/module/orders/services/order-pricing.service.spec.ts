import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrderPricingService } from './order-pricing.service';
import { EcommercePaymentMethodPolicy } from '../../payments/wompi/policies/ecommerce-payment-method.policy';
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
      const invalidPhones = [
        '0000',
        '01234567',
        '+50471234567',
        '7123-4567',
        '7123456',
        '712345678',
      ];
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

    it('debe rechazar checkout con PRICE_CHANGED si la promoción expiró tras agregar el producto al carrito', async () => {
      const now = new Date('2026-11-21T18:00:00.000Z');
      const expiredEnd = new Date('2026-11-20T23:59:59.000Z');

      const checkoutDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [
          {
            variantId: 'detail-uuid-promo',
            quantity: 1,
            priceAtAdded: 80.0, // Precio agregado con descuento previo del 20%
          },
        ],
        contact: {
          email: 'buyer@example.com',
          phone: '+50371234567',
        },
        delivery: {
          deliveryType: DeliveryType.HOME_DELIVERY,
          departmentId: '06',
          districtId: '0614',
          city: 'San Salvador',
          addressLine: 'Colonia Escalón',
        },
        paymentMethod: PaymentMethod.CREDIT_CARD,
      };

      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'detail-uuid-promo',
        productId: 'prod-uuid-promo',
        product: {
          id: 'prod-uuid-promo',
          commercialName: 'Zapatos Oxford',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          salePrice: 100.0,
          discount: 20.0,
          discountStartsAt: new Date('2026-11-01T00:00:00.000Z'),
          discountEndsAt: expiredEnd, // Ya expiró
          inventory: { id: 'inv-uuid-1' },
        },
        inventoryDetail: {
          id: 'detail-uuid-promo',
          quantity: 10,
          stock: 10,
          sku: 'OXFORD-42',
        },
      });

      await expect(service.checkoutPreview(checkoutDto)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('BE-FIX/ALL-07: Consistencia decimal y bordes temporales en cálculo de precio', () => {
    it('debe redondear consistentemente a 2 decimales en casos complejos ($2.65 al 90% y $19.99 al 15%)', () => {
      const product1 = {
        salePrice: 2.65,
        discount: 90,
        discountStartsAt: null,
        discountEndsAt: null,
      } as any;

      const product2 = {
        salePrice: 19.99,
        discount: 15,
        discountStartsAt: null,
        discountEndsAt: null,
      } as any;

      const res1 = service.calculateItemPrice(product1, 1);
      const res2 = service.calculateItemPrice(product2, 1);

      expect(res1.effectivePrice).toBe(0.26);
      expect(res1.discountAmount).toBe(2.39);

      expect(res2.effectivePrice).toBe(16.99);
      expect(res2.discountAmount).toBe(3.0);
    });

    it('debe respetar los bordes exactos de discountStartsAt y discountEndsAt con referenceDate', () => {
      const startsAt = new Date('2026-11-21T12:00:00.000Z');
      const endsAt = new Date('2026-11-21T18:00:00.000Z');

      const product = {
        salePrice: 100,
        discount: 20,
        discountStartsAt: startsAt,
        discountEndsAt: endsAt,
      } as any;

      // 1 ms antes del inicio: inactivo
      const tBefore = new Date('2026-11-21T11:59:59.999Z');
      expect(
        service.calculateItemPrice(product, 1, tBefore).effectivePrice,
      ).toBe(100);

      // Exactamente en el inicio: activo
      expect(
        service.calculateItemPrice(product, 1, startsAt).effectivePrice,
      ).toBe(80);

      // Exactamente en el fin: activo
      expect(
        service.calculateItemPrice(product, 1, endsAt).effectivePrice,
      ).toBe(80);

      // 1 ms después del fin: inactivo
      const tAfter = new Date('2026-11-21T18:00:00.001Z');
      expect(
        service.calculateItemPrice(product, 1, tAfter).effectivePrice,
      ).toBe(100);
    });
  });

  describe('BE-WOMPI-11: Política de métodos, moneda USD, monto mínimo y recálculo por modalidad', () => {
    const createPolicyService = (env: {
      wompiEnabled: boolean;
      payAtStoreEnabled: boolean;
    }): OrderPricingService => {
      const configMock = {
        get: jest.fn((key: string) => {
          if (key === 'WOMPI_ENABLED')
            return env.wompiEnabled ? 'true' : 'false';
          if (key === 'ECOMMERCE_PAY_AT_STORE_ENABLED') {
            return env.payAtStoreEnabled ? 'true' : 'false';
          }
          return undefined;
        }),
      } as unknown as ConfigService;

      const policy = new EcommercePaymentMethodPolicy(configMock);
      return new OrderPricingService(
        mockCustomerRepo as any,
        mockBranchRepo as any,
        mockProductRepo as any,
        mockVariantConfigRepo as any,
        policy,
      );
    };

    const mockActiveVariant = (overrides?: {
      salePrice?: number;
      discount?: number;
      discountStartsAt?: Date | null;
      discountEndsAt?: Date | null;
      isPublished?: boolean;
      status?: ProductStatus;
      isActive?: boolean;
      stock?: number;
    }) => {
      mockVariantConfigRepo.findOne.mockResolvedValue({
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        product: {
          id: 'prod-uuid-1',
          commercialName: 'Pulsera Dorada',
          status: overrides?.status ?? ProductStatus.ACTIVE,
          isActive: overrides?.isActive ?? true,
          isPublished: overrides?.isPublished ?? true,
          deletedAt: null,
          salePrice: overrides?.salePrice ?? 25.0,
          discount: overrides?.discount ?? 0,
          discountStartsAt: overrides?.discountStartsAt ?? null,
          discountEndsAt: overrides?.discountEndsAt ?? null,
          inventory: { id: 'inv-1', stock: overrides?.stock ?? 10 },
        },
        inventoryDetail: {
          id: 'detail-1',
          sku: 'SKU-PUL-01',
          stock: overrides?.stock ?? 10,
        },
      });
    };

    const baseHomeDto = (paymentMethod?: PaymentMethod): any => ({
      source: CheckoutSource.BUY_NOW,
      ...(paymentMethod !== undefined ? { paymentMethod } : {}),
      contact: {
        fullName: 'María Pérez',
        email: 'maria@example.com',
        phone: '+50371234567',
      },
      delivery: {
        deliveryType: DeliveryType.HOME_DELIVERY,
        departmentId: '06',
        districtId: '0614',
        city: 'San Salvador',
        addressLine: 'Colonia Escalón #10',
      },
      items: [
        { productId: 'prod-uuid-1', variantId: 'var-uuid-1', quantity: 1 },
      ],
    });

    const basePickupDto = (
      branchId: string,
      paymentMethod?: PaymentMethod,
    ): any => ({
      source: CheckoutSource.BUY_NOW,
      ...(paymentMethod !== undefined ? { paymentMethod } : {}),
      contact: {
        fullName: 'María Pérez',
        email: 'maria@example.com',
        phone: '+50371234567',
      },
      delivery: {
        deliveryType: DeliveryType.STORE_PICKUP,
        branchId,
      },
      items: [
        { productId: 'prod-uuid-1', variantId: 'var-uuid-1', quantity: 1 },
      ],
    });

    it('expone WOMPI en HOME_DELIVERY cuando WOMPI_ENABLED=true y excluye CARD siempre', async () => {
      const pricing = createPolicyService({
        wompiEnabled: true,
        payAtStoreEnabled: true,
      });
      mockActiveVariant({ salePrice: 25.0 });

      const res = await pricing.checkoutPreview(
        baseHomeDto(PaymentMethod.WOMPI),
      );

      expect(res.success).toBe(true);
      expect(res.data.currency).toBe('USD');
      expect(res.data.minimumOnlineAmount).toBe('0.01');
      expect(res.data.wompiEligible).toBe(true);
      expect(res.data.availablePaymentMethods).toEqual(['WOMPI']);
      expect(res.data.availablePaymentMethods).not.toContain('CARD');
      expect(res.data.total).toBe('29.00');
    });

    it('no ofrece WOMPI ni vuelve a CARD cuando WOMPI_ENABLED=false y rechaza WOMPI explícito', async () => {
      const pricing = createPolicyService({
        wompiEnabled: false,
        payAtStoreEnabled: false,
      });
      mockActiveVariant({ salePrice: 25.0 });

      const previewWithoutMethod = await pricing.checkoutPreview(baseHomeDto());
      expect(previewWithoutMethod.data.availablePaymentMethods).toEqual([]);

      await expect(
        pricing.checkoutPreview(baseHomeDto(PaymentMethod.WOMPI)),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'WOMPI_PAYMENT_DISABLED' }),
      });

      await expect(
        pricing.checkoutPreview(baseHomeDto(PaymentMethod.CARD)),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'HISTORICAL_PAYMENT_METHOD_DEPRECATED',
        }),
      });
    });

    it('habilita PAY_AT_STORE en STORE_PICKUP solo si Iris lo autoriza y lo rechaza en HOME_DELIVERY', async () => {
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-1',
        isActive: true,
        allowsPickup: true,
      });
      mockActiveVariant({ salePrice: 30.0 });

      const authorizedPricing = createPolicyService({
        wompiEnabled: true,
        payAtStoreEnabled: true,
      });

      const pickupRes = await authorizedPricing.checkoutPreview(
        basePickupDto('branch-1', PaymentMethod.PAY_AT_STORE),
      );
      expect(pickupRes.data.availablePaymentMethods).toEqual([
        'WOMPI',
        'PAY_AT_STORE',
      ]);
      expect(pickupRes.data.shippingTotal).toBe('0.00');
      expect(pickupRes.data.total).toBe('30.00');

      await expect(
        authorizedPricing.checkoutPreview(
          baseHomeDto(PaymentMethod.PAY_AT_STORE),
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'INVALID_PAYMENT_COMBINATION',
        }),
      });

      const unauthorizedPricing = createPolicyService({
        wompiEnabled: true,
        payAtStoreEnabled: false,
      });

      const pickupUnauthorizedPreview =
        await unauthorizedPricing.checkoutPreview(basePickupDto('branch-1'));
      expect(pickupUnauthorizedPreview.data.availablePaymentMethods).toEqual([
        'WOMPI',
      ]);

      await expect(
        unauthorizedPricing.checkoutPreview(
          basePickupDto('branch-1', PaymentMethod.PAY_AT_STORE),
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          code: 'PAY_AT_STORE_DISABLED_BY_POLICY',
        }),
      });
    });

    it('recalcula envío al cambiar de dirección HOME_DELIVERY a STORE_PICKUP y evalúa envío gratis tras descuentos vigentes', async () => {
      const pricing = createPolicyService({
        wompiEnabled: true,
        payAtStoreEnabled: true,
      });
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-2',
        isActive: true,
        allowsPickup: true,
      });

      mockActiveVariant({
        salePrice: 55.0,
        discount: 20,
        discountStartsAt: new Date(Date.now() - 86_400_000),
        discountEndsAt: new Date(Date.now() + 86_400_000),
      });

      const homeWithPromo = await pricing.checkoutPreview(
        baseHomeDto(PaymentMethod.WOMPI),
      );
      expect(homeWithPromo.data.subtotal).toBe('55.00');
      expect(homeWithPromo.data.discountTotal).toBe('11.00');
      expect(homeWithPromo.data.freeShippingApplied).toBe(false);
      expect(homeWithPromo.data.shippingTotal).toBe('4.00');
      expect(homeWithPromo.data.total).toBe('48.00');

      const pickupRes = await pricing.checkoutPreview(
        basePickupDto('branch-2', PaymentMethod.WOMPI),
      );
      expect(pickupRes.data.shippingTotal).toBe('0.00');
      expect(pickupRes.data.total).toBe('44.00');
    });

    it('verifica moneda USD, monto mínimo 0.01 USD y bloquea WOMPI cuando total es 0.00', async () => {
      const pricing = createPolicyService({
        wompiEnabled: true,
        payAtStoreEnabled: true,
      });
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-1',
        isActive: true,
        allowsPickup: true,
      });
      mockActiveVariant({ salePrice: 0.0 });

      const zeroPreview = await pricing.checkoutPreview(
        basePickupDto('branch-1'),
      );
      expect(zeroPreview.data.currency).toBe('USD');
      expect(zeroPreview.data.total).toBe('0.00');
      expect(zeroPreview.data.wompiEligible).toBe(false);
      expect(zeroPreview.data.availablePaymentMethods).toEqual([
        'PAY_AT_STORE',
      ]);

      await expect(
        pricing.checkoutPreview(basePickupDto('branch-1', PaymentMethod.WOMPI)),
      ).rejects.toThrow(UnprocessableEntityException);

      mockActiveVariant({ salePrice: 0.01 });
      const minValidPreview = await pricing.checkoutPreview(
        basePickupDto('branch-1', PaymentMethod.WOMPI),
      );
      expect(minValidPreview.data.total).toBe('0.01');
      expect(minValidPreview.data.wompiEligible).toBe(true);
      expect(minValidPreview.data.availablePaymentMethods).toContain('WOMPI');
    });

    it('rechaza SKU no publicado y SKU sin stock suficiente manteniendo el contrato vigente', async () => {
      const pricing = createPolicyService({
        wompiEnabled: true,
        payAtStoreEnabled: false,
      });

      mockActiveVariant({ isPublished: false, stock: 5 });
      await expect(
        pricing.checkoutPreview(baseHomeDto(PaymentMethod.WOMPI)),
      ).rejects.toThrow(BadRequestException);

      mockActiveVariant({ isPublished: true, stock: 0 });
      await expect(
        pricing.checkoutPreview(baseHomeDto(PaymentMethod.WOMPI)),
      ).rejects.toThrow(ConflictException);
    });
  });
});
