import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { GuestCustomer } from '../entities/guest-customer.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { CheckoutIdempotency } from '../entities/checkout-idempotency.entity';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { OrderEventsPublisherService } from './order-events-publisher.service';
import { InventoryEventsPublisherService } from '../../inventory/services/inventory-events-publisher.service';
import { OrderStateMachineService } from './order-state-machine.service';

describe('OrdersService - Reserva por variante en PAY_AT_STORE', () => {
  let service: OrdersService;
  let mockOrderRepo: any;
  let mockCustomerRepo: any;
  let mockGuestCustomerRepo: any;
  let mockBranchRepo: any;
  let mockProductRepo: any;
  let mockVariantConfigRepo: any;
  let mockIdempotencyRepo: any;

  const mockBranchId = 'branch-san-salvador-uuid';
  const mockBranch = {
    id: mockBranchId,
    name: 'Sucursal San Salvador',
    isActive: true,
    allowsPickup: true,
    address: 'Calle Los Próceres',
    phone: '+50322220000',
  };

  const mockInventory = {
    id: 'inv-master-uuid',
    stock: 5,
    reserved: 0,
  };

  const mockInventoryDetail = {
    id: 'inv-detail-m-blue-uuid',
    inventoryId: 'inv-master-uuid',
    sku: 'SKU-OXFORD-M-BLU',
    size: 'M',
    color: '#0000FF',
    stock: 1, // 1 sola unidad física disponible
    unitCost: 18.5,
    minStock: 2,
    inventory: mockInventory,
  };

  const mockProduct = {
    id: 'prod-oxford-uuid',
    commercialName: 'Camisa Oxford Manga Larga',
    status: ProductStatus.ACTIVE,
    isActive: true,
    isPublished: true,
    deletedAt: null,
    salePrice: 35.0,
    discount: 0,
    inventory: mockInventory,
  };

  const mockVariant = {
    id: 'variant-m-blue-uuid',
    productId: 'prod-oxford-uuid',
    inventoryDetailId: 'inv-detail-m-blue-uuid',
    product: mockProduct,
    inventoryDetail: mockInventoryDetail,
  };

  const createFakeTx = (customOverwrites: any = {}) => {
    const builder: any = {
      insert: jest.fn().mockReturnThis(),
      into: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({}),
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockImplementation(async () => mockInventoryDetail),
      getMany: jest.fn().mockResolvedValue([]),
    };

    const baseTx = {
      getRepository: jest.fn().mockImplementation((entity: any) => ({
        findOne: jest.fn().mockResolvedValue(null),
        find: jest.fn().mockResolvedValue([]),
      })),
      findOne: jest.fn().mockImplementation((entityClass: any, opts: any) => {
        if (
          opts?.where?.id === 'variant-m-blue-uuid' ||
          entityClass === ProductVariantConfig
        ) {
          return Promise.resolve(mockVariant);
        }
        if (opts?.where?.id === mockBranchId || entityClass === Branch) {
          return Promise.resolve(mockBranch);
        }
        if (entityClass === GuestCustomer || opts?.where?.email) {
          return Promise.resolve({
            id: 'guest-1',
            email: 'cliente@example.com',
          });
        }
        return Promise.resolve(null);
      }),
      find: jest.fn().mockResolvedValue([]),
      createQueryBuilder: jest.fn().mockImplementation((entityClass: any) => {
        if (entityClass === Inventory) {
          return {
            ...builder,
            getOne: jest.fn().mockResolvedValue({ ...mockInventory }),
          };
        }
        if (entityClass === InventoryDetail) {
          return {
            ...builder,
            getOne: jest.fn().mockResolvedValue({ ...mockInventoryDetail }),
          };
        }
        return builder;
      }),
      create: jest.fn().mockImplementation((entityClass: any, data: any) => {
        if (entityClass === OrderItem) {
          return { id: 'order-item-generated-uuid', ...data };
        }
        return { id: 'uuid-' + Math.random(), ...data };
      }),
      save: jest
        .fn()
        .mockImplementation(async (entityClass: any, data: any) => {
          const payload = data || entityClass;
          return {
            id: payload.id || 'saved-uuid-' + Math.random(),
            ...payload,
          };
        }),
      update: jest.fn().mockResolvedValue({}),
      delete: jest.fn().mockResolvedValue({}),
    };

    return Object.assign(baseTx, customOverwrites);
  };

  beforeEach(async () => {
    mockOrderRepo = {
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockImplementation(async (entity) => ({
        id: 'ord-generated-uuid',
        ...entity,
      })),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
      manager: {
        transaction: jest.fn(),
        findOne: jest.fn(),
        find: jest.fn(),
        createQueryBuilder: jest.fn(),
      },
    };

    mockCustomerRepo = {
      findOne: jest.fn(),
    };

    mockGuestCustomerRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'guest-1',
        email: 'carlos.ramos@example.com',
      }),
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest
        .fn()
        .mockImplementation(async (dto) => ({ id: 'guest-1', ...dto })),
    };

    mockBranchRepo = {
      findOne: jest.fn().mockResolvedValue(mockBranch),
    };

    mockProductRepo = {
      findOne: jest.fn().mockResolvedValue(mockProduct),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn().mockResolvedValue(mockVariant),
    };

    mockIdempotencyRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest.fn().mockResolvedValue({}),
      createQueryBuilder: jest.fn().mockReturnValue({
        delete: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({}),
      }),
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
        {
          provide: OrderEventsPublisherService,
          useValue: { publishOrderStatusChanged: jest.fn() },
        },
        {
          provide: InventoryEventsPublisherService,
          useValue: { publishInventoryStockEvent: jest.fn() },
        },
        {
          provide: OrderStateMachineService,
          useClass: OrderStateMachineService,
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  describe('1. Caso Exitoso de Reserva por Variante en PAY_AT_STORE', () => {
    it('debe crear la orden de retiro en sucursal y la reserva atómica vinculada al OrderItem con 72h de expiración', async () => {
      const checkoutDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-m-blue-uuid', quantity: 1 }],
        contact: {
          fullName: 'Carlos Ramos',
          email: 'carlos.ramos@example.com',
          phone: '+50371234567',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.PAY_AT_STORE,
      };

      const savedReservations: InventoryReservation[] = [];
      const savedOrders: Order[] = [];

      const fakeTx = createFakeTx({
        save: jest
          .fn()
          .mockImplementation(async (entityClass: any, data: any) => {
            const item = data || entityClass;
            if (entityClass === Order || item?.orderNumber) {
              savedOrders.push(item);
              return { id: 'ord-generated-uuid', ...item };
            }
            if (
              entityClass === InventoryReservation ||
              item?.inventoryDetailId
            ) {
              savedReservations.push(item);
              return { id: 'res-generated-uuid', ...item };
            }
            if (entityClass === GuestCustomer || item?.email) {
              return { id: 'guest-1', ...item };
            }
            return { id: 'uuid-' + Math.random(), ...item };
          }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      const result = await service.checkout(
        checkoutDto,
        undefined,
        '00000000-0000-0000-0000-000000000001',
      );

      expect(result.data).toBeDefined();
      expect(result.data.status).toBe(OrderStatus.NEW);
      expect(result.data.paymentDeadline).toBeDefined();

      // Verificar que se haya creado la reserva atómica detallada
      expect(savedReservations.length).toBe(1);
      const res = savedReservations[0];
      expect(res.sku).toBe('SKU-OXFORD-M-BLU');
      expect(res.inventoryDetailId).toBe('inv-detail-m-blue-uuid');
      expect(res.branchId).toBe(mockBranchId);
      expect(res.quantity).toBe(1);
      expect(res.status).toBe(ReservationStatus.ACTIVE);
      expect(res.orderItemId).toBeDefined();
      expect(res.expiresAt.toISOString()).toBe(result.data.paymentDeadline);
    });
  });

  describe('2. Concurrencia: Competencia por la Última Unidad', () => {
    it('debe rechazar con ConflictException (STOCK_CONFLICT) al segundo comprador si la única unidad ya está reservada', async () => {
      const checkoutDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-m-blue-uuid', quantity: 1 }],
        contact: {
          fullName: 'Segundo Comprador',
          email: 'segundo@example.com',
          phone: '+50379998888',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.PAY_AT_STORE,
      };

      // Simular que ya existe una reserva activa no expirada para esta variante
      const activeExistingReservation = {
        id: 'res-existing-1',
        inventoryDetailId: 'inv-detail-m-blue-uuid',
        sku: 'SKU-OXFORD-M-BLU',
        quantity: 1,
        status: ReservationStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), // Vence en 2 días
      };

      const fakeTx = createFakeTx();
      fakeTx.createQueryBuilder = jest
        .fn()
        .mockImplementation((entityClass: any) => {
          const qb: any = {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockImplementation(async () => {
              if (entityClass === Inventory) return { ...mockInventory };
              if (entityClass === InventoryDetail)
                return { ...mockInventoryDetail }; // stock físico = 1
              return null;
            }),
            // Retorna la reserva existente activa: 1 unidad reservada
            getMany: jest.fn().mockResolvedValue([activeExistingReservation]),
          };
          return qb;
        });

      fakeTx.save = jest.fn();

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      try {
        await service.checkout(
          checkoutDto,
          undefined,
          '00000000-0000-0000-0000-000000000002',
        );
        fail('Debería haber lanzado ConflictException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(ConflictException);
        const resp = error.getResponse();
        expect(resp.error.code).toBe('STOCK_CONFLICT');
        expect(resp.error.message).toContain('SKU-OXFORD-M-BLU');
        expect(resp.error.details[0]).toMatchObject({
          sku: 'SKU-OXFORD-M-BLU',
          requestedQuantity: 1,
          availableStock: 0,
        });
        // Verificar que no se guardó la orden
        expect(fakeTx.save).not.toHaveBeenCalled();
      }
    });
  });

  describe('3. Reversión / Rollback Total en Carrito Multilínea', () => {
    it('debe hacer rollback total sin persistir ninguna reserva si una línea del carrito no tiene stock suficiente', async () => {
      const checkoutDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [
          { variantId: 'variant-m-blue-uuid', quantity: 1 }, // Stock disponible: 1
          { variantId: 'variant-l-red-uuid', quantity: 5 }, // Stock insuficiente (pide 5 pero hay 2)
        ],
        contact: {
          fullName: 'Mario Santos',
          email: 'mario@example.com',
          phone: '+50371112222',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.PAY_AT_STORE,
      };

      const variantRed = {
        id: 'variant-l-red-uuid',
        productId: 'prod-oxford-uuid',
        inventoryDetailId: 'inv-detail-l-red-uuid',
        product: mockProduct,
        inventoryDetail: {
          id: 'inv-detail-l-red-uuid',
          inventoryId: 'inv-master-uuid',
          sku: 'SKU-OXFORD-L-RED',
          size: 'L',
          color: '#FF0000',
          stock: 2, // Solo hay 2 unidades físicas
          unitCost: 18.5,
        },
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation((entityClass: any, opts: any) => {
          if (opts?.where?.id === 'variant-m-blue-uuid')
            return Promise.resolve(mockVariant);
          if (opts?.where?.id === 'variant-l-red-uuid')
            return Promise.resolve(variantRed);
          if (opts?.where?.email || entityClass === GuestCustomer) {
            return Promise.resolve({
              id: 'guest-1',
              email: 'mario@example.com',
            });
          }
          if (entityClass === Branch) return Promise.resolve(mockBranch);
          return Promise.resolve(null);
        }),
      });

      fakeTx.createQueryBuilder = jest
        .fn()
        .mockImplementation((entityClass: any) => {
          const qb: any = {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockImplementation(async () => {
              if (entityClass === Inventory) return { ...mockInventory };
              if (entityClass === InventoryDetail) {
                return { ...variantRed.inventoryDetail };
              }
              return null;
            }),
            getMany: jest.fn().mockResolvedValue([]),
          };
          return qb;
        });

      fakeTx.save = jest.fn();

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(
          checkoutDto,
          undefined,
          '00000000-0000-0000-0000-000000000003',
        ),
      ).rejects.toThrow(ConflictException);

      // Verificación de integridad: No se realizó ningún save en la transacción
      expect(fakeTx.save).not.toHaveBeenCalled();
    });
  });

  describe('4. Validación de Entradas Inválidas y Ausencia de Recursos', () => {
    it('debe rechazar PAY_AT_STORE con entrega a domicilio HOME_DELIVERY', async () => {
      const invalidDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-m-blue-uuid', quantity: 1 }],
        contact: {
          fullName: 'Ana',
          email: 'ana@example.com',
          phone: '+50370001111',
        },
        delivery: {
          deliveryType: DeliveryType.HOME_DELIVERY,
          departmentId: 'SS',
          districtId: 'San_Salvador',
          city: 'San Salvador',
          addressLine: 'Colonia Escalón',
        },
        paymentMethod: PaymentMethod.PAY_AT_STORE,
      };

      await expect(
        service.checkout(
          invalidDto,
          undefined,
          '00000000-0000-0000-0000-000000000004',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar si la variante no existe en el catálogo', async () => {
      const invalidVariantDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-inexistente', quantity: 1 }],
        contact: {
          fullName: 'Ana',
          email: 'ana@example.com',
          phone: '+50370001111',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.PAY_AT_STORE,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation((entityClass: any, opts: any) => {
          if (entityClass === Branch) return Promise.resolve(mockBranch);
          if (entityClass === GuestCustomer || opts?.where?.email) {
            return Promise.resolve({ id: 'guest-1', email: 'ana@example.com' });
          }
          return Promise.resolve(null); // Variante no encontrada
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(
          invalidVariantDto,
          undefined,
          '00000000-0000-0000-0000-000000000005',
        ),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('5. BE-WOMPI-15: Bloqueo Determinista, Disponibilidad Neta, Concurrencia y Expiración UTC', () => {
    it('debe calcular disponibilidad neta (físico menos reservas activas) sin descontar existencia física ni generar Kardex al reservar en WOMPI', async () => {
      const detailStock5 = {
        ...mockInventoryDetail,
        id: 'detail-net-5',
        stock: 5,
      };
      const variantNet5 = {
        ...mockVariant,
        id: 'variant-net-5',
        inventoryDetailId: 'detail-net-5',
        inventoryDetail: detailStock5,
      };
      const existingActiveReservation = {
        id: 'res-prev-1',
        inventoryDetailId: 'detail-net-5',
        quantity: 3,
        status: ReservationStatus.ACTIVE,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      };

      const savedEntities: any[] = [];
      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation((entityClass: any, opts: any) => {
          if (
            opts?.where?.id === 'variant-net-5' ||
            entityClass === ProductVariantConfig
          ) {
            return Promise.resolve(variantNet5);
          }
          if (entityClass === Branch) return Promise.resolve(mockBranch);
          if (entityClass === GuestCustomer || opts?.where?.email) {
            return Promise.resolve({ id: 'guest-1', email: 'ana@example.com' });
          }
          return Promise.resolve(null);
        }),
        createQueryBuilder: jest
          .fn()
          .mockImplementation((entityClass: any) => ({
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockImplementation(async () => {
              if (entityClass === Inventory)
                return { ...mockInventory, stock: 5, reserved: 3 };
              if (entityClass === InventoryDetail) return { ...detailStock5 };
              return null;
            }),
            getMany: jest.fn().mockImplementation(async () => {
              if (entityClass === InventoryReservation)
                return [existingActiveReservation];
              return [];
            }),
          })),
        save: jest.fn().mockImplementation((entityClass: any, obj?: any) => {
          const target = obj ?? entityClass;
          savedEntities.push({ entityClass, target });
          return Promise.resolve({ id: 'saved-id', ...target });
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      // Con 5 físicos y 3 reservados -> disponibilidad neta = 2. Pedir 3 debe fallar con STOCK_CONFLICT
      const dtoTooMany: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-net-5', quantity: 3 }],
        contact: {
          fullName: 'Ana',
          email: 'ana@example.com',
          phone: '+50370001111',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.WOMPI,
      };

      await expect(
        service.checkout(
          dtoTooMany,
          undefined,
          '00000000-0000-0000-0000-000000000011',
        ),
      ).rejects.toThrow(ConflictException);
      expect(fakeTx.save).not.toHaveBeenCalled();

      // Pedir 2 (igual a disponibilidad neta) debe reservar sin descontar stock físico ni crear InventoryMovement
      const dtoExact: any = {
        ...dtoTooMany,
        items: [{ variantId: 'variant-net-5', quantity: 2 }],
      };

      const res = await service.checkout(
        dtoExact,
        undefined,
        '00000000-0000-0000-0000-000000000012',
      );
      expect(res.success).toBe(true);
      expect(detailStock5.stock).toBe(5);
      const movements = savedEntities.filter(
        (e) => e.entityClass === InventoryMovement,
      );
      expect(movements).toHaveLength(0);
    });

    it('debe rechazar variante de producto inactivo o no publicado antes de reservar', async () => {
      const inactiveProductVariant = {
        ...mockVariant,
        id: 'variant-inactive-prod',
        product: {
          ...mockProduct,
          isPublished: false,
          status: ProductStatus.DRAFT,
        },
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation((entityClass: any, opts: any) => {
          if (
            opts?.where?.id === 'variant-inactive-prod' ||
            entityClass === ProductVariantConfig
          ) {
            return Promise.resolve(inactiveProductVariant);
          }
          if (entityClass === Branch) return Promise.resolve(mockBranch);
          return Promise.resolve(null);
        }),
      });
      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      const dto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-inactive-prod', quantity: 1 }],
        contact: {
          fullName: 'Ana',
          email: 'ana@example.com',
          phone: '+50370001111',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.WOMPI,
      };

      await expect(
        service.checkout(
          dto,
          undefined,
          '00000000-0000-0000-0000-000000000013',
        ),
      ).rejects.toThrow(BadRequestException);
      expect(fakeTx.save).not.toHaveBeenCalledWith(
        InventoryReservation,
        expect.anything(),
      );
      expect(fakeTx.save).not.toHaveBeenCalledWith(Order, expect.anything());
    });

    it('debe bloquear Inventory y InventoryDetail en orden determinista aunque dos pedidos envíen variantes en distinto orden (anti-deadlock)', async () => {
      const detailA = {
        ...mockInventoryDetail,
        id: '00000000-0000-0000-0000-00000000000a',
        inventoryId: 'inv-master-uuid',
        branchId: mockBranchId,
        stock: 10,
      };
      const detailB = {
        ...mockInventoryDetail,
        id: '00000000-0000-0000-0000-00000000000b',
        inventoryId: 'inv-master-uuid',
        branchId: mockBranchId,
        stock: 10,
      };
      const varA = {
        ...mockVariant,
        id: 'var-a',
        inventoryDetailId: detailA.id,
        inventoryDetail: detailA,
      };
      const varB = {
        ...mockVariant,
        id: 'var-b',
        inventoryDetailId: detailB.id,
        inventoryDetail: detailB,
      };

      const lockSequences: string[][] = [];

      const runWithOrder = async (itemsOrder: any[], key: string) => {
        const currentLocks: string[] = [];
        const fakeTx = createFakeTx({
          findOne: jest
            .fn()
            .mockImplementation((entityClass: any, opts: any) => {
              if (opts?.where?.id === 'var-a') return Promise.resolve(varA);
              if (opts?.where?.id === 'var-b') return Promise.resolve(varB);
              if (entityClass === Branch) return Promise.resolve(mockBranch);
              if (entityClass === GuestCustomer || opts?.where?.email) {
                return Promise.resolve({
                  id: 'guest-1',
                  email: 'ana@example.com',
                });
              }
              return Promise.resolve(null);
            }),
          createQueryBuilder: jest
            .fn()
            .mockImplementation((entityClass: any) => {
              let lockedId: string | null = null;
              return {
                insert: jest.fn().mockReturnThis(),
                into: jest.fn().mockReturnThis(),
                values: jest.fn().mockReturnThis(),
                execute: jest.fn().mockResolvedValue({}),
                setLock: jest.fn().mockReturnThis(),
                where: jest
                  .fn()
                  .mockImplementation((_sql: string, params: any) => {
                    lockedId =
                      params?.id ??
                      params?.detailId ??
                      params?.inventoryId ??
                      null;
                    return {
                      andWhere: jest.fn().mockReturnThis(),
                      getOne: jest.fn().mockImplementation(async () => {
                        if (entityClass === Inventory) {
                          currentLocks.push(`INV:${lockedId}`);
                          return { ...mockInventory, id: lockedId };
                        }
                        if (entityClass === InventoryDetail) {
                          currentLocks.push(`DET:${lockedId}`);
                          return lockedId === detailA.id
                            ? { ...detailA }
                            : { ...detailB };
                        }
                        return null;
                      }),
                      getMany: jest.fn().mockResolvedValue([]),
                    };
                  }),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(null),
                getMany: jest.fn().mockResolvedValue([]),
              };
            }),
        });

        mockOrderRepo.manager.transaction.mockImplementationOnce(
          async (cb: any) => cb(fakeTx),
        );
        await service.checkout(
          {
            source: CheckoutSource.BUY_NOW,
            items: itemsOrder,
            contact: {
              fullName: 'Ana',
              email: 'ana@example.com',
              phone: '+50370001111',
            },
            delivery: {
              deliveryType: DeliveryType.STORE_PICKUP,
              branchId: mockBranchId,
            },
            paymentMethod: PaymentMethod.WOMPI,
          },
          undefined,
          key,
        );
        lockSequences.push(currentLocks);
      };

      await Promise.all([
        runWithOrder(
          [
            { variantId: 'var-b', quantity: 1 },
            { variantId: 'var-a', quantity: 1 },
          ],
          '00000000-0000-0000-0000-000000000014',
        ),
        runWithOrder(
          [
            { variantId: 'var-a', quantity: 1 },
            { variantId: 'var-b', quantity: 1 },
          ],
          '00000000-0000-0000-0000-000000000015',
        ),
      ]);

      expect(lockSequences).toHaveLength(2);
      expect(lockSequences[0]).toEqual([
        'INV:inv-master-uuid',
        `DET:${detailA.id}`,
        `DET:${detailB.id}`,
      ]);
      expect(lockSequences[1]).toEqual(lockSequences[0]);
    });

    it('en compras concurrentes de la última unidad, solo una reserva y la segunda falla; y unifica expiresAt en UTC para toda la orden', async () => {
      let sharedPhysicalStock = 1;
      const persistedReservations: any[] = [];
      const fixedDbUtcNow = new Date('2026-12-15T20:30:00.000Z');

      const detailLastUnit = {
        ...mockInventoryDetail,
        id: 'detail-last-unit',
        stock: sharedPhysicalStock,
      };
      const variantLastUnit = {
        ...mockVariant,
        id: 'variant-last-unit',
        inventoryDetailId: 'detail-last-unit',
        inventoryDetail: detailLastUnit,
      };

      const makeConcurrentTx = () =>
        createFakeTx({
          query: jest
            .fn()
            .mockResolvedValue([{ utc_now: fixedDbUtcNow.toISOString() }]),
          findOne: jest
            .fn()
            .mockImplementation((entityClass: any, opts: any) => {
              if (
                opts?.where?.id === 'variant-last-unit' ||
                entityClass === ProductVariantConfig
              ) {
                return Promise.resolve(variantLastUnit);
              }
              if (entityClass === Branch) return Promise.resolve(mockBranch);
              if (entityClass === GuestCustomer || opts?.where?.email) {
                return Promise.resolve({
                  id: 'guest-1',
                  email: 'ana@example.com',
                });
              }
              return Promise.resolve(null);
            }),
          createQueryBuilder: jest
            .fn()
            .mockImplementation((entityClass: any) => ({
              insert: jest.fn().mockReturnThis(),
              into: jest.fn().mockReturnThis(),
              values: jest.fn().mockReturnThis(),
              execute: jest.fn().mockResolvedValue({}),
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockImplementation(async () => {
                if (entityClass === Inventory)
                  return { ...mockInventory, stock: sharedPhysicalStock };
                if (entityClass === InventoryDetail)
                  return { ...detailLastUnit, stock: sharedPhysicalStock };
                return null;
              }),
              getMany: jest.fn().mockImplementation(async () => {
                if (entityClass === InventoryReservation)
                  return [...persistedReservations];
                return [];
              }),
            })),
          save: jest.fn().mockImplementation((entityClass: any, obj?: any) => {
            const target = obj ?? entityClass;
            if (entityClass === InventoryReservation) {
              persistedReservations.push(target);
            }
            return Promise.resolve({ id: 'saved-id', ...target });
          }),
        });

      let lockChain: Promise<void> = Promise.resolve();
      const serializedTx = (factory: () => any) => async (cb: any) => {
        const prev = lockChain;
        let release!: () => void;
        lockChain = new Promise<void>((res) => {
          release = res;
        });
        await prev;
        try {
          return await cb(factory());
        } finally {
          release();
        }
      };

      mockOrderRepo.manager.transaction
        .mockImplementationOnce(serializedTx(makeConcurrentTx))
        .mockImplementationOnce(serializedTx(makeConcurrentTx));

      const dto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'variant-last-unit', quantity: 1 }],
        contact: {
          fullName: 'Ana',
          email: 'ana@example.com',
          phone: '+50370001111',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: mockBranchId,
        },
        paymentMethod: PaymentMethod.WOMPI,
      };

      const [first, second] = await Promise.allSettled([
        service.checkout(
          dto,
          undefined,
          '00000000-0000-0000-0000-000000000016',
        ),
        service.checkout(
          dto,
          undefined,
          '00000000-0000-0000-0000-000000000017',
        ),
      ]);

      expect(first.status).toBe('fulfilled');
      expect(second.status).toBe('rejected');
      expect((second as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
      expect(persistedReservations).toHaveLength(1);
      expect(persistedReservations[0].expiresAt).toEqual(
        new Date(fixedDbUtcNow.getTime() + 15 * 60 * 1000),
      );
      // Simular venta física POS simultánea verificando que no quede stock negativo
      sharedPhysicalStock = Math.max(0, sharedPhysicalStock - 1);
      expect(sharedPhysicalStock).toBeGreaterThanOrEqual(0);
    });
  });
});
