import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { Customer } from '../customers/entities/customer.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { Branch } from '../branches/entities/branch.entity';
import { Product } from '../products/entities/product.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';
import { OrderStatus } from './enums/order-status.enum';
import { DeliveryMethod } from './enums/delivery-method.enum';
import { CreateOrderDto, CreateOrderItemDto } from './dto/create-order.dto';
import { CHECKOUT_CONFIG } from './config/checkout.config';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';

describe('OrdersService - Creación de Pedidos', () => {
  let service: OrdersService;
  let mockOrderRepo: any;
  let mockCustomerRepo: any;
  let mockGuestCustomerRepo: any;
  let mockBranchRepo: any;
  let mockProductRepo: any;
  let mockVariantConfigRepo: any;
  let mockIdempotencyRepo: any;

  const validProductId = '11111111-1111-4111-a111-111111111111';
  const customerId = '22222222-2222-4222-a222-222222222222';
  const otherCustomerId = '33333333-3333-4333-a333-333333333333';
  const branchId = '44444444-4444-4444-a444-444444444444';

  beforeEach(async () => {
    mockOrderRepo = {
      create: jest.fn().mockImplementation((dto) => ({ ...dto })),
      save: jest
        .fn()
        .mockImplementation((entity) =>
          Promise.resolve({ id: 'saved-order-uuid', ...entity }),
        ),
      findOne: jest.fn().mockResolvedValue(null),
      manager: {
        create: jest.fn().mockImplementation((_cls, dto) => ({ ...dto })),
        save: jest.fn().mockImplementation((dto) => Promise.resolve(dto)),
        find: jest.fn().mockResolvedValue([
          {
            id: 'detail-1',
            inventoryId: 'inv-1',
            sku: 'SKU-001',
            unitCost: '15.00',
          },
        ]),
      },
    };

    mockCustomerRepo = {
      findOne: jest.fn().mockImplementation(({ where }) => {
        if (where.id === customerId) {
          return Promise.resolve({
            id: customerId,
            email: 'cliente@example.com',
            fullName: 'Cliente Registrado',
            phone: '+50371111111',
          });
        }
        return Promise.resolve(null);
      }),
    };

    mockGuestCustomerRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest
        .fn()
        .mockImplementation((dto) => ({ id: 'guest-1', ...dto })),
      save: jest
        .fn()
        .mockImplementation((dto) =>
          Promise.resolve({ id: 'guest-1', ...dto }),
        ),
    };

    mockBranchRepo = {
      findOne: jest.fn().mockImplementation(({ where }) => {
        if (where.id === branchId) {
          return Promise.resolve({
            id: branchId,
            name: 'Sucursal Central',
            address: 'Av Principal 123',
            phone: '+50322222222',
            isActive: true,
            allowsPickup: true,
          });
        }
        return Promise.resolve(null);
      }),
    };

    mockProductRepo = {
      findBy: jest.fn().mockImplementation(({ id }) => {
        const ids = id._value || [];
        if (ids.includes(validProductId)) {
          return Promise.resolve([
            {
              id: validProductId,
              commercialName: 'Zapato Deportivo',
              salePrice: '100.00',
              discount: '10.00',
              inventoryId: 'inv-1',
            },
          ]);
        }
        return Promise.resolve([]);
      }),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockIdempotencyRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockImplementation((dto) => Promise.resolve(dto)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
        { provide: getRepositoryToken(Customer), useValue: mockCustomerRepo },
        {
          provide: getRepositoryToken(GuestCustomer),
          useValue: mockGuestCustomerRepo,
        },
        { provide: getRepositoryToken(Branch), useValue: mockBranchRepo },
        { provide: getRepositoryToken(Product), useValue: mockProductRepo },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
        {
          provide: getRepositoryToken(CheckoutIdempotency),
          useValue: mockIdempotencyRepo,
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  describe('DTO Validation y Rechazo de Entradas No Confiables', () => {
    it('debe rechazar campos status, totalAmount y deliveryCost externos usando ValidationPipe con whitelist', async () => {
      const targetPipe = new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
      });

      const maliciousPayload = {
        customerId,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        delivery: {
          department: 'San Salvador',
          district: 'San Salvador',
          city: 'San Salvador',
          addressLine: 'Calle Principal 123',
        },
        items: [
          {
            productId: validProductId,
            quantity: 1,
            price: 0.01,
          },
        ],
        status: OrderStatus.DELIVERED,
        totalAmount: 1.0,
        deliveryCost: 0,
      };

      await expect(
        targetPipe.transform(maliciousPayload, {
          type: 'body',
          metatype: CreateOrderDto,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe validar la estructura correcta de un DTO con campos autorizados', async () => {
      const validPayload = {
        customerId,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        delivery: {
          department: 'San Salvador',
          district: 'San Salvador',
          city: 'San Salvador',
          addressLine: 'Calle Principal 123',
        },
        items: [
          {
            productId: validProductId,
            quantity: 2,
          },
        ],
      };

      const dtoInstance = plainToInstance(CreateOrderDto, validPayload);
      const errors = await validate(dtoInstance);
      expect(errors.length).toBe(0);
    });
  });

  describe('Control de Identidad y Autorización de Propietario', () => {
    it('debe rechazar con ForbiddenException si un usuario autenticado intenta especificar un customerId ajeno', async () => {
      const dto: CreateOrderDto = {
        customerId: otherCustomerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        items: [{ productId: validProductId, quantity: 1 }],
      };

      await expect(service.create(dto, customerId)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('debe rechazar con UnauthorizedException si una petición sin token intenta especificar un customerId', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        items: [{ productId: validProductId, quantity: 1 }],
      };

      await expect(service.create(dto, undefined)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('Derivación Interna de Precios, Costos de Envío y Estado', () => {
    it('debe forzar el estado terminal a NEW e ignorar cualquier estado externo', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        items: [{ productId: validProductId, quantity: 1, sku: 'SKU-001' }],
      };

      const created = await service.create(dto, customerId);

      expect(created.status).toBe(OrderStatus.NEW);
      expect(mockOrderRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          status: OrderStatus.NEW,
        }),
      );
    });

    it('debe derivar subtotal, descuento y precio unitario desde el catálogo de productos y no del cliente', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        items: [{ productId: validProductId, quantity: 2, sku: 'SKU-001' }],
      };

      const created = await service.create(dto, customerId);

      // Producto base: 100.00 con 10% descuento = 90.00 c/u.
      // Subtotal 2 items = 180.00. Pickup deliveryCost = 0.00. Total = 180.00.
      expect(created.subtotal).toBe('180.00');
      expect(created.discountTotal).toBe('20.00');
      expect(created.deliveryCost).toBe('0.00');
      expect(created.totalAmount).toBe('180.00');
    });

    it('debe aplicar tarifa estándar de envío en HOME_DELIVERY si el subtotal no alcanza el umbral de gratuidad', async () => {
      mockProductRepo.findBy.mockResolvedValueOnce([
        {
          id: validProductId,
          commercialName: 'Zapato',
          salePrice: '30.00',
          discount: '0.00',
          inventoryId: 'inv-1',
        },
      ]);

      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        delivery: {
          department: 'San Salvador',
          district: 'San Salvador',
          city: 'San Salvador',
          addressLine: 'Residencial San Luis #10',
        },
        items: [{ productId: validProductId, quantity: 1, sku: 'SKU-001' }],
      };

      const created = await service.create(dto, customerId);

      expect(created.subtotal).toBe('30.00');
      expect(created.deliveryCost).toBe(
        CHECKOUT_CONFIG.STANDARD_SHIPPING_FEE.toFixed(2),
      );
      expect(created.totalAmount).toBe(
        (30.0 + CHECKOUT_CONFIG.STANDARD_SHIPPING_FEE).toFixed(2),
      );
    });

    it('debe otorgar envío gratuito en HOME_DELIVERY si el subtotal supera el umbral de gratuidad', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        delivery: {
          department: 'San Salvador',
          district: 'San Salvador',
          city: 'San Salvador',
          addressLine: 'Residencial San Luis #10',
        },
        items: [{ productId: validProductId, quantity: 1, sku: 'SKU-001' }],
      };

      const created = await service.create(dto, customerId);

      // 90.00 >= FREE_SHIPPING_THRESHOLD (50.00) => envio 0.00
      expect(created.subtotal).toBe('90.00');
      expect(created.deliveryCost).toBe('0.00');
      expect(created.totalAmount).toBe('90.00');
    });
  });

  describe('Ausencia de Recursos y Restricciones de Dominio', () => {
    it('debe lanzar NotFoundException si el producto solicitado no existe', async () => {
      mockProductRepo.findBy.mockResolvedValueOnce([]);

      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        items: [
          { productId: '99999999-9999-4999-a999-999999999999', quantity: 1 },
        ],
      };

      await expect(service.create(dto, customerId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('debe lanzar BadRequestException si falta branchId en modalidad PICKUP', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [{ productId: validProductId, quantity: 1 }],
      };

      await expect(service.create(dto, customerId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException si se envían datos de dirección física en modalidad PICKUP', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        delivery: {
          addressLine: 'Calle No Permitida',
        },
        items: [{ productId: validProductId, quantity: 1 }],
      };

      await expect(service.create(dto, customerId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException si no se proveen detalles de entrega en HOME_DELIVERY', async () => {
      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        items: [{ productId: validProductId, quantity: 1 }],
      };

      await expect(service.create(dto, customerId)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('debe reintentar la generación de orderNumber si ocurre una colisión hasta hallar uno único', async () => {
      mockOrderRepo.findOne
        .mockResolvedValueOnce({ id: 'existing-collision-order' })
        .mockResolvedValueOnce(null);

      const dto: CreateOrderDto = {
        customerId,
        deliveryMethod: DeliveryMethod.PICKUP,
        branchId,
        items: [{ productId: validProductId, quantity: 1, sku: 'SKU-001' }],
      };

      const created = await service.create(dto, customerId);
      expect(created.orderNumber).toBeDefined();
      expect(mockOrderRepo.findOne).toHaveBeenCalledTimes(2);
    });
  });
});
