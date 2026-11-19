import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { CheckoutIdempotencyStatus } from '../enums/checkout-idempotency-status.enum';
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

describe('OrdersService - Idempotencia de Checkout', () => {
  let service: OrdersService;

  const validKey = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';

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
      name: 'Carlos Gomez',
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

  let mockIdempotencyRepo: any;
  let mockOrderRepo: any;
  let mockProductRepo: any;
  let mockBranchRepo: any;
  let mockCustomerRepo: any;
  let mockGuestCustomerRepo: any;
  let mockVariantConfigRepo: any;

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

  describe('1. Validación de Obligatoriedad de Clave de Idempotencia', () => {
    it('debe rechazar checkout si falta la clave de idempotencia (undefined o vacia)', async () => {
      // Sin pasar clave
      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', undefined as any);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const resp = err.getResponse();
        expect(resp.code || resp.error?.code).toBe('MISSING_IDEMPOTENCY_KEY');
      }

      // Con clave en blanco
      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', '   ');
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const resp = err.getResponse();
        expect(resp.code || resp.error?.code).toBe('MISSING_IDEMPOTENCY_KEY');
      }
    });

    it('debe rechazar checkout si la clave no cumple con el formato UUID v4', async () => {
      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', 'invalid-key-format-123');
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const resp = err.getResponse();
        expect(resp.code || resp.error?.code).toBe('INVALID_IDEMPOTENCY_KEY');
      }
    });
  });

  describe('2. Reuso de Resultado Almacenado (Idempotencia Exitosa)', () => {
    it('debe retornar de inmediato la respuesta almacenada cuando la clave ya fue COMPLETED con el mismo payload', async () => {
      const computedHash = (service as any).generateRequestHash(
        baseCheckoutDto,
        'user-uuid-123',
      );

      const cachedResponse = {
        success: true,
        message: 'Orden creada exitosamente',
        data: {
          id: 'ord-uuid-1',
          orderNumber: 'ABC12345',
          total: '45.00',
        },
      };

      mockIdempotencyRepo.findOne.mockResolvedValueOnce({
        key: validKey,
        requestHash: computedHash,
        status: CheckoutIdempotencyStatus.COMPLETED,
        response: cachedResponse,
      });

      const result = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );

      expect(result).toEqual(cachedResponse);
      // No debe haber entrado en la transacción de base de datos
      expect(mockOrderRepo.manager.transaction).not.toHaveBeenCalled();
    });
  });

  describe('3. Detección de Bloqueo Concurrente (CHECKOUT_ALREADY_PROCESSING)', () => {
    it('debe lanzar ConflictException 409 si la clave de idempotencia se encuentra en estado PROCESSING', async () => {
      const computedHash = (service as any).generateRequestHash(
        baseCheckoutDto,
        'user-uuid-123',
      );

      mockIdempotencyRepo.findOne.mockResolvedValueOnce({
        key: validKey,
        requestHash: computedHash,
        status: CheckoutIdempotencyStatus.PROCESSING,
      });

      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(ConflictException);
        const resp = err.getResponse();
        expect(resp.code || resp.error?.code).toBe('CHECKOUT_ALREADY_PROCESSING');
      }
    });
  });

  describe('4. Rechazo de Reutilización con Payload Diferente (IDEMPOTENCY_KEY_REUSED)', () => {
    it('debe lanzar BadRequestException si la clave de idempotencia se reutiliza con distinto carrito o entrega', async () => {
      mockIdempotencyRepo.findOne.mockResolvedValueOnce({
        key: validKey,
        requestHash: 'hash-completamente-distinto-999',
        status: CheckoutIdempotencyStatus.COMPLETED,
      });

      try {
        await service.checkout(baseCheckoutDto, 'user-uuid-123', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const resp = err.getResponse();
        expect(resp.code || resp.error?.code).toBe('IDEMPOTENCY_KEY_REUSED');
      }
    });

    it('debe rechazar si la misma clave se reutiliza desde otra cuenta de cliente (huella de cliente)', async () => {
      // Calculamos hash con user-uuid-123
      const hashUser1 = (service as any).generateRequestHash(
        baseCheckoutDto,
        'user-uuid-123',
      );

      // El registro existente pertenece a user-uuid-123
      mockIdempotencyRepo.findOne.mockResolvedValueOnce({
        key: validKey,
        requestHash: hashUser1,
        status: CheckoutIdempotencyStatus.COMPLETED,
      });

      // Intento de compra con la misma clave pero por el cliente 'intruder-user-999'
      try {
        await service.checkout(baseCheckoutDto, 'intruder-user-999', validKey);
        expect(true).toBe(false);
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const resp = err.getResponse();
        expect(resp.code || resp.error?.code).toBe('IDEMPOTENCY_KEY_REUSED');
      }
    });
  });

  describe('5. Simulación de Timeout de Red y Múltiples Reintentos Idénticos', () => {
    it('debe responder idempotentemente ante timeout de red seguido de 3 reintentos sucesivos', async () => {
      let savedIdempotencyRecord: any = null;
      let orderCreatedCount = 0;

      const mockSavedOrder: Partial<Order> = {
        id: 'ord-network-timeout-1',
        orderNumber: 'NET99999',
        status: OrderStatus.NEW,
        totalAmount: '45.00',
        subtotal: '45.00',
        discountTotal: '0.00',
        deliveryCost: '0.00',
        items: [],
      };

      const mockProduct = {
        id: 'prod-uuid-1',
        commercialName: 'Camisa Oxford',
        price: '22.50',
        originalPrice: '22.50',
        status: ProductStatus.ACTIVE,
        isActive: true,
        isPublished: true,
        deletedAt: null,
      };

      const mockInventoryDetail = {
        id: 'inv-det-1',
        inventoryId: 'inv-1',
        sku: 'SKU-SHIRT-M-BLU',
        stock: 10,
        unitCost: 15.0,
      };

      const mockInventory = {
        id: 'inv-1',
        stock: 10,
        reserved: 0,
      };

      // Mock de la transacción para el primer intento que sufre timeout tras persistir
      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx = {
          findOne: jest.fn().mockImplementation((entityClass, options) => {
            if (
              entityClass === ProductVariantConfig ||
              entityClass?.name === 'ProductVariantConfig'
            ) {
              return Promise.resolve({
                id: 'var-uuid-1',
                inventoryDetailId: 'inv-det-1',
                product: mockProduct,
                inventoryDetail: mockInventoryDetail,
              });
            }
            if (entityClass === Product) {
              return Promise.resolve(mockProduct);
            }
            if (entityClass === Inventory) {
              return Promise.resolve(mockInventory);
            }
            if (entityClass === InventoryDetail) {
              return Promise.resolve(mockInventoryDetail);
            }
            if (entityClass === Branch || entityClass?.name === 'Branch') {
              return Promise.resolve({
                id: 'branch-uuid-1',
                name: 'Sucursal Central',
                address: 'Av Central 123',
                phone: '2222-3333',
                allowsPickup: true,
                isActive: true,
              });
            }
            return Promise.resolve(null);
          }),
          save: jest.fn().mockImplementation((entityClass, entity) => {
            if (entityClass === Order || entityClass?.name === 'Order') {
              if (!entity || !entity.id) {
                orderCreatedCount++;
              }
              return Promise.resolve(mockSavedOrder);
            }
            return Promise.resolve(entity || entityClass);
          }),
          create: jest.fn().mockImplementation((c, d) => d),
          getRepository: jest.fn().mockReturnValue({
            findOne: jest.fn().mockResolvedValue(null),
          }),
          createQueryBuilder: jest.fn().mockImplementation((entityClass?: any) => {
            const qb: any = {
              insert: jest.fn().mockReturnThis(),
              into: jest.fn().mockReturnThis(),
              values: jest.fn().mockImplementation((vals) => {
                savedIdempotencyRecord = { ...vals };
                return qb;
              }),
              execute: jest.fn().mockResolvedValue({}),
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockImplementation(() => {
                if (entityClass === Inventory) {
                  return Promise.resolve(mockInventory);
                }
                if (entityClass === InventoryDetail) {
                  return Promise.resolve(mockInventoryDetail);
                }
                return Promise.resolve(null);
              }),
              getMany: jest.fn().mockResolvedValue([]),
            };
            return qb;
          }),
          update: jest.fn().mockImplementation((entityClass, criteria, values) => {
            if (savedIdempotencyRecord) {
              Object.assign(savedIdempotencyRecord, values);
            }
            return Promise.resolve({ affected: 1 });
          }),
        };
        return cb(fakeTx);
      });

      // Intento 1: Ejecución inicial
      const response1 = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );
      expect(response1.success).toBe(true);
      expect(response1.data.orderNumber).toBe('NET99999');
      expect(orderCreatedCount).toBe(1);

      // Ahora el registro de idempotencia quedó en COMPLETED
      expect(savedIdempotencyRecord.status).toBe(CheckoutIdempotencyStatus.COMPLETED);
      expect(savedIdempotencyRecord.orderId).toBe('ord-network-timeout-1');

      // Configuramos el mock de findOne para simular que la BD ya tiene el registro COMPLETED
      mockIdempotencyRepo.findOne.mockResolvedValue(savedIdempotencyRecord);

      // Reintento 1 tras timeout de red
      const response2 = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );
      expect(response2).toEqual(response1);
      expect(orderCreatedCount).toBe(1); // Cero órdenes adicionales

      // Reintento 2 tras timeout de red
      const response3 = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );
      expect(response3).toEqual(response1);
      expect(orderCreatedCount).toBe(1);

      // Reintento 3 tras timeout de red
      const response4 = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );
      expect(response4).toEqual(response1);
      expect(orderCreatedCount).toBe(1);
    });
  });

  describe('6. Manejo de Colisión Concurrente 23505 (Unique Constraint Violation)', () => {
    it('debe capturar error SQL 23505 y retornar la respuesta si la transacción paralela completó exitosamente', async () => {
      const computedHash = (service as any).generateRequestHash(
        baseCheckoutDto,
        'user-uuid-123',
      );

      const completedResponse = {
        success: true,
        data: { orderNumber: 'PARALLEL-1', total: '100.00' },
      };

      // Simular que el primer findOne da null (hilos simultáneos entran juntos)
      mockIdempotencyRepo.findOne
        .mockResolvedValueOnce(null) // Primer find previo a tx
        .mockResolvedValueOnce({
          // find dentro del catch 23505
          key: validKey,
          requestHash: computedHash,
          status: CheckoutIdempotencyStatus.COMPLETED,
          response: completedResponse,
        });

      // La transacción lanza error de llave duplicada 23505
      const duplicateKeyError: any = new Error(
        'duplicate key value violates unique constraint "checkout_idempotencies_key_key"',
      );
      duplicateKeyError.code = '23505';

      mockOrderRepo.manager.transaction.mockRejectedValueOnce(duplicateKeyError);

      const result = await service.checkout(
        baseCheckoutDto,
        'user-uuid-123',
        validKey,
      );

      expect(result).toEqual(completedResponse);
    });

    it('debe capturar error SQL 23505 y retornar 409 si la transacción paralela aún sigue en PROCESSING', async () => {
      const computedHash = (service as any).generateRequestHash(
        baseCheckoutDto,
        'user-uuid-123',
      );

      mockIdempotencyRepo.findOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          key: validKey,
          requestHash: computedHash,
          status: CheckoutIdempotencyStatus.PROCESSING,
        });

      const duplicateKeyError: any = new Error(
        'duplicate key value violates unique constraint "checkout_idempotencies_key_key"',
      );
      duplicateKeyError.code = '23505';

      mockOrderRepo.manager.transaction.mockRejectedValueOnce(duplicateKeyError);

      await expect(
        service.checkout(baseCheckoutDto, 'user-uuid-123', validKey),
      ).rejects.toThrow(ConflictException);
    });
  });
});
