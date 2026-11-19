import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { CheckoutDto } from '../dto/checkout.dto';
import { Product } from '../../products/entities/product.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { GuestCustomer } from '../entities/guest-customer.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';

describe('OrdersService', () => {
  let service: OrdersService;

  const validKey = '11111111-2222-3333-4444-555555555555';

  const baseCheckoutDto: CheckoutDto = {
    source: CheckoutSource.BUY_NOW,
    items: [
      {
        productId: 'prod-uuid-1',
        variantId: 'var-uuid-1',
        quantity: 2,
        sku: 'SKU-SHIRT-M-BLU',
      },
    ],
    contact: {
      fullName: 'Carlos Gomez',
      email: 'carlos.gomez@empresa.com',
      phone: '+50371234567',
      dui: '00000000-0',
    },
    delivery: {
      deliveryType: DeliveryType.STORE_PICKUP,
      branchId: 'branch-uuid-1',
    },
    paymentMethod: PaymentMethod.PAY_AT_STORE,
  };

  const defaultMockProduct = {
    id: 'prod-uuid-1',
    commercialName: 'Camisa Oxford',
    salePrice: '50.00',
    discount: 0,
    status: ProductStatus.ACTIVE,
    isActive: true,
    isPublished: true,
    deletedAt: null,
  };

  const defaultMockInventoryDetail = {
    id: 'inv-det-1',
    inventoryId: 'inv-1',
    sku: 'SKU-SHIRT-M-BLU',
    stock: 10,
    unitCost: 20.0,
    branchId: 'branch-uuid-1',
  };

  const defaultMockInventory = {
    id: 'inv-1',
    stock: 10,
    reserved: 0,
  };

  let mockIdempotencyRepo: any;
  let mockOrderRepo: any;
  let mockProductRepo: any;
  let mockBranchRepo: any;
  let mockCustomerRepo: any;
  let mockGuestCustomerRepo: any;
  let mockVariantConfigRepo: any;

  function createFakeTx(overrides: any = {}) {
    const fakeTx: any = {
      findOne: jest.fn().mockImplementation((cls, opt) => {
        if (overrides.findOne) {
          const res = overrides.findOne(cls, opt);
          if (res !== undefined) return res;
        }
        if (
          cls === ProductVariantConfig ||
          cls?.name === 'ProductVariantConfig'
        ) {
          return Promise.resolve({
            id: 'var-uuid-1',
            productId: 'prod-uuid-1',
            inventoryDetailId: 'inv-det-1',
            product: defaultMockProduct,
            inventoryDetail: defaultMockInventoryDetail,
          });
        }
        if (cls === Product) return Promise.resolve(defaultMockProduct);
        if (cls === Inventory) return Promise.resolve(defaultMockInventory);
        if (cls === InventoryDetail)
          return Promise.resolve(defaultMockInventoryDetail);
        if (cls === Branch || cls?.name === 'Branch') {
          return Promise.resolve({
            id: 'branch-uuid-1',
            name: 'Sucursal Central',
            allowsPickup: true,
            isActive: true,
          });
        }
        return Promise.resolve(null);
      }),
      create: jest.fn().mockImplementation((cls, dto) => {
        if (overrides.create) overrides.create(cls, dto);
        return { id: 'uuid-gen', ...dto };
      }),
      save: jest.fn().mockImplementation((cls, ent) => {
        if (overrides.save) return overrides.save(cls, ent);
        if (cls === Order || cls?.name === 'Order') {
          return Promise.resolve({
            id: 'ord-123',
            orderNumber: 'ORD12345',
            totalAmount: '100.00',
            status: OrderStatus.NEW,
            items: ent?.items || [],
          });
        }
        return Promise.resolve(ent || cls);
      }),
      getRepository: jest.fn().mockReturnValue({
        findOne: jest.fn().mockResolvedValue(null),
      }),
      createQueryBuilder: jest.fn().mockImplementation((entityClass?: any) => {
        if (overrides.createQueryBuilder) {
          const res = overrides.createQueryBuilder(entityClass);
          if (res !== undefined) return res;
        }
        const qb: any = {
          insert: jest.fn().mockReturnThis(),
          into: jest.fn().mockReturnThis(),
          values: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockImplementation(() => {
            if (entityClass === Inventory)
              return Promise.resolve(defaultMockInventory);
            if (entityClass === InventoryDetail)
              return Promise.resolve(defaultMockInventoryDetail);
            return Promise.resolve(null);
          }),
          getMany: jest.fn().mockResolvedValue([]),
        };
        return qb;
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    return fakeTx;
  }

  beforeEach(async () => {
    mockIdempotencyRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockReturnValue({
        delete: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 0 }),
      }),
    };

    mockOrderRepo = {
      manager: {
        transaction: jest.fn(),
      },
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    mockProductRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockBranchRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'branch-uuid-1',
        name: 'Sucursal Central',
        address: 'Av Central 123',
        phone: '2222-3333',
        allowsPickup: true,
        isActive: true,
      }),
    };

    mockCustomerRepo = {
      findOne: jest.fn().mockImplementation((options: any) => {
        return Promise.resolve({
          id: options?.where?.id || 'user-uuid-123',
          totalOrders: 0,
          totalSpent: '0.00',
          isActive: true,
        });
      }),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    };

    mockGuestCustomerRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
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

  describe('Revalidación de Precios y Promociones', () => {
    it('debe crear la orden con los precios vigentes de la base de datos ignorando precios externos', async () => {
      const mockProduct = {
        ...defaultMockProduct,
        salePrice: '50.00',
        discount: 10, // 10% descuento -> 45.00 efectivo
        discountStartsAt: new Date(Date.now() - 3600000),
        discountEndsAt: new Date(Date.now() + 3600000),
      };

      let persistedOrderItem: any = null;

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: mockProduct,
              inventoryDetail: defaultMockInventoryDetail,
            });
          }
          if (cls === Product) return Promise.resolve(mockProduct);
          return undefined;
        },
        create: (cls: any, dto: any) => {
          if (cls === OrderItem || cls?.name === 'OrderItem') {
            persistedOrderItem = dto;
          }
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      const response = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );

      expect(response.success).toBe(true);
      expect(persistedOrderItem).toBeDefined();
      expect(persistedOrderItem.unitPrice).toBe(45); // Recalculado 50 - 10%
      expect(persistedOrderItem.salePriceSnapshot).toBe(50);
      expect(persistedOrderItem.discountSnapshot).toBe(10);
      expect(persistedOrderItem.unitCostSnapshot).toBe(20);
    });

    it('debe lanzar ConflictException 409 cuando se detecta fluctuación de precio', async () => {
      const mockProduct = {
        ...defaultMockProduct,
        salePrice: '60.00', // Subió de 50.00 a 60.00
      };

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: mockProduct,
              inventoryDetail: defaultMockInventoryDetail,
            });
          }
          if (cls === Product) return Promise.resolve(mockProduct);
          return undefined;
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      // El cliente envía priceAtAdded = 50.00 pero en BD cuesta 60.00
      const dtoWithStalePrice: CheckoutDto = {
        ...baseCheckoutDto,
        items: [
          {
            productId: 'prod-uuid-1',
            variantId: 'var-uuid-1',
            quantity: 2,
            priceAtAdded: '50.00',
          },
        ],
      };

      try {
        await service.checkout(dtoWithStalePrice, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const res = err.getResponse();
        expect(res.error?.code || res.code).toBe('PRICE_CHANGED');
        expect(res.error?.details?.items).toBeDefined();
      }
    });

    it('debe ajustar el precio efectivo al precio regular si la promoción ya expiró', async () => {
      const mockProduct = {
        ...defaultMockProduct,
        salePrice: '50.00',
        discount: 20, // 20% descuento
        discountStartsAt: new Date(Date.now() - 7200000),
        discountEndsAt: new Date(Date.now() - 3600000), // Venció hace 1 hora
      };

      let persistedOrderItem: any = null;

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: mockProduct,
              inventoryDetail: defaultMockInventoryDetail,
            });
          }
          if (cls === Product) return Promise.resolve(mockProduct);
          return undefined;
        },
        create: (cls: any, dto: any) => {
          if (cls === OrderItem || cls?.name === 'OrderItem') {
            persistedOrderItem = dto;
          }
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      const response = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );

      expect(response.success).toBe(true);
      expect(persistedOrderItem.unitPrice).toBe(50); // Precio regular
      expect(persistedOrderItem.discountSnapshot).toBe(0);
    });
  });

  describe('Verificación de Disponibilidad y Bloqueo Transaccional', () => {
    it('debe lanzar ConflictException 409 cuando el stock disponible neto es insuficiente', async () => {
      const mockInventoryDetail = {
        ...defaultMockInventoryDetail,
        stock: 2, // Físico = 2
      };

      // Reserva activa previa de 1 unidad -> Disponible neto = 1
      const mockActiveReservation = {
        id: 'res-1',
        inventoryDetailId: 'inv-det-1',
        quantity: 1,
        status: ReservationStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 3600000),
      };

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: defaultMockProduct,
              inventoryDetail: mockInventoryDetail,
            });
          }
          if (cls === InventoryDetail)
            return Promise.resolve(mockInventoryDetail);
          return undefined;
        },
        createQueryBuilder: (entityClass?: any) => {
          const qb: any = {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockImplementation(() => {
              if (entityClass === Inventory)
                return Promise.resolve({ id: 'inv-1', stock: 2 });
              if (entityClass === InventoryDetail)
                return Promise.resolve(mockInventoryDetail);
              return Promise.resolve(null);
            }),
            getMany: jest.fn().mockResolvedValue([mockActiveReservation]),
          };
          return qb;
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      // El usuario solicita quantity = 2 pero disponible neto = 1
      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const res = err.getResponse();
        expect(res.error?.code || res.code).toBe('STOCK_CONFLICT');
      }
    });

    it('debe realizar rollback y no persistir orden ni pagos si falla la disponibilidad', async () => {
      const mockInventoryDetail = {
        ...defaultMockInventoryDetail,
        stock: 0, // Agotado
      };

      const fakeSave = jest.fn();

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: defaultMockProduct,
              inventoryDetail: mockInventoryDetail,
            });
          }
          if (cls === InventoryDetail)
            return Promise.resolve(mockInventoryDetail);
          return undefined;
        },
        save: fakeSave,
        createQueryBuilder: (entityClass?: any) => ({
          insert: jest.fn().mockReturnThis(),
          into: jest.fn().mockReturnThis(),
          values: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockImplementation(() => {
            if (entityClass === Inventory)
              return Promise.resolve({ id: 'inv-1', stock: 0 });
            if (entityClass === InventoryDetail)
              return Promise.resolve(mockInventoryDetail);
            return Promise.resolve(null);
          }),
          getMany: jest.fn().mockResolvedValue([]),
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(baseCheckoutDto, 'user-uuid-123', validKey),
      ).rejects.toThrow(ConflictException);

      // Verificación de no-persistencia de orden ni pagos
      expect(fakeSave).not.toHaveBeenCalled();
    });
  });

  describe('Pertenencia de Variante a Producto y Sucursal', () => {
    it('debe rechazar con BadRequestException si la variante no pertenece al producto especificado', async () => {
      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-OTRO', // Producto diferente al solicitado
              inventoryDetailId: 'inv-det-1',
              product: {
                ...defaultMockProduct,
                id: 'prod-uuid-OTRO',
              },
              inventoryDetail: defaultMockInventoryDetail,
            });
          }
          return undefined;
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      // El DTO solicita prod-uuid-1 pero la variante pertenece a prod-uuid-OTRO
      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const res = err.getResponse();
        expect(res.code || res.error?.code).toBe('VARIANT_PRODUCT_MISMATCH');
      }
    });

    it('debe rechazar con ConflictException 409 si la variante pertenece a una sucursal distinta a la seleccionada', async () => {
      const mockInventoryDetail = {
        ...defaultMockInventoryDetail,
        branchId: 'branch-san-miguel', // Sucursal diferente
      };

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: defaultMockProduct,
              inventoryDetail: mockInventoryDetail,
            });
          }
          if (cls === InventoryDetail)
            return Promise.resolve(mockInventoryDetail);
          return undefined;
        },
        createQueryBuilder: (entityClass?: any) => ({
          insert: jest.fn().mockReturnThis(),
          into: jest.fn().mockReturnThis(),
          values: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockImplementation(() => {
            if (entityClass === Inventory)
              return Promise.resolve({ id: 'inv-1', stock: 10 });
            if (entityClass === InventoryDetail)
              return Promise.resolve(mockInventoryDetail);
            return Promise.resolve(null);
          }),
          getMany: jest.fn().mockResolvedValue([]),
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      // El usuario seleccionó branch-uuid-1 pero el inventario está en branch-san-miguel
      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const res = err.getResponse();
        expect(res.error?.code || res.code).toBe('BRANCH_MISMATCH');
      }
    });
  });

  describe('Validación de Entradas y Ausencia de Recursos', () => {
    it('debe lanzar NotFoundException si la variante solicitada no existe', async () => {
      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve(null); // No existe
          }
          return undefined;
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(baseCheckoutDto, 'user-uuid-123', validKey),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe lanzar BadRequestException si el producto asociado se encuentra inactivo', async () => {
      const mockProduct = {
        ...defaultMockProduct,
        status: ProductStatus.INACTIVE,
        isActive: false,
      };

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: mockProduct,
              inventoryDetail: defaultMockInventoryDetail,
            });
          }
          return undefined;
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(baseCheckoutDto, 'user-uuid-123', validKey),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar checkout si la lista de ítems está vacía en BUY_NOW', async () => {
      const emptyDto: CheckoutDto = {
        ...baseCheckoutDto,
        items: [],
      };

      const fakeTx = createFakeTx();
      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(emptyDto, 'user-uuid-123', validKey),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Límites de Cantidades y Garantía de No-Cargo Previo', () => {
    it('debe permitir compra exitosa cuando la cantidad solicitada es exactamente igual al stock disponible neto', async () => {
      const mockInventoryDetail = {
        ...defaultMockInventoryDetail,
        stock: 2, // Físico = 2, solicitado = 2
      };

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: defaultMockProduct,
              inventoryDetail: mockInventoryDetail,
            });
          }
          if (cls === InventoryDetail)
            return Promise.resolve(mockInventoryDetail);
          return undefined;
        },
        save: (cls: any, ent: any) => {
          if (cls === Order || cls?.name === 'Order') {
            return Promise.resolve({
              id: 'ord-limit-1',
              orderNumber: 'ORDLIMIT1',
              totalAmount: '100.00',
              status: OrderStatus.NEW,
              items: ent?.items || [],
            });
          }
          return Promise.resolve(ent || cls);
        },
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      const response = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );

      expect(response.success).toBe(true);
      expect(response.data.orderNumber).toBe('ORDLIMIT1');
    });

    it('no debe invocar la creación de pagos ni cargos si alguna validación previa falla', async () => {
      const mockInventoryDetail = {
        ...defaultMockInventoryDetail,
        stock: 0, // Stock insuficiente
      };

      const fakePaymentCreate = jest.fn();

      const fakeTx = createFakeTx({
        findOne: (cls: any) => {
          if (
            cls === ProductVariantConfig ||
            cls?.name === 'ProductVariantConfig'
          ) {
            return Promise.resolve({
              id: 'var-uuid-1',
              productId: 'prod-uuid-1',
              inventoryDetailId: 'inv-det-1',
              product: defaultMockProduct,
              inventoryDetail: mockInventoryDetail,
            });
          }
          if (cls === InventoryDetail)
            return Promise.resolve(mockInventoryDetail);
          return undefined;
        },
        create: (cls: any, dto: any) => {
          if (cls === Payment || cls?.name === 'Payment') {
            fakePaymentCreate(dto);
          }
        },
        createQueryBuilder: (entityClass?: any) => ({
          insert: jest.fn().mockReturnThis(),
          into: jest.fn().mockReturnThis(),
          values: jest.fn().mockReturnThis(),
          execute: jest.fn().mockResolvedValue({}),
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockImplementation(() => {
            if (entityClass === Inventory)
              return Promise.resolve({ id: 'inv-1', stock: 0 });
            if (entityClass === InventoryDetail)
              return Promise.resolve(mockInventoryDetail);
            return Promise.resolve(null);
          }),
          getMany: jest.fn().mockResolvedValue([]),
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation((cb: any) =>
        cb(fakeTx),
      );

      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
      }

      // Verificación estricta: nunca se debió intentar crear un Payment ni cargo
      expect(fakePaymentCreate).not.toHaveBeenCalled();
    });
  });
});
