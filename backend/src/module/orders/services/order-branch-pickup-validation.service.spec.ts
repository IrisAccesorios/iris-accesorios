import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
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
import { OrderEventsPublisherService } from './order-events-publisher.service';
import { InventoryEventsPublisherService } from '../../inventory/services/inventory-events-publisher.service';
import { CustomerAddress } from '../../customers/entities/customer-address.entity';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { User } from '../../users/entities/user.entity';

describe('OrdersService', () => {
  let service: OrdersService;
  let mockOrderRepo: any;
  let mockBranchRepo: any;
  let mockProductRepo: any;
  let mockCustomerRepo: any;
  let mockGuestRepo: any;
  let mockInventoryRepo: any;
  let mockInventoryDetailRepo: any;
  let mockVariantConfigRepo: any;
  let mockIdempotencyRepo: any;
  let mockEventsPublisher: any;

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

  const createFakeTx = (overrides: Record<string, any> = {}) => {
    const savedEntities: any[] = [];
    return {
      savedEntities,
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((cls: any, data: any) => data),
      save: jest.fn().mockImplementation(async (cls: any, entity: any) => {
        savedEntities.push({ cls, entity });
        return entity;
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn().mockImplementation(() => ({
        insert: jest.fn().mockReturnThis(),
        into: jest.fn().mockReturnThis(),
        values: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({}),
        setLock: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue(null),
        getMany: jest.fn().mockResolvedValue([]),
      })),
      getRepository: jest.fn().mockReturnValue({
        findOne: jest.fn().mockResolvedValue(null),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
      }),
      ...overrides,
    };
  };

  beforeEach(async () => {
    mockBranchRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'branch-uuid-1',
        code: 'BR-CENTRAL',
        name: 'Sucursal Central',
        address: 'Calle Principal #123',
        phone: '+50322223333',
        isActive: true,
        allowsPickup: true,
      }),
    };

    mockOrderRepo = {
      manager: {
        transaction: jest.fn(),
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn().mockResolvedValue(null),
        }),
      },
    };

    mockProductRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockCustomerRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockGuestRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockInventoryRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockInventoryDetailRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn().mockResolvedValue(null),
    };

    mockIdempotencyRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation((d) => d),
      save: jest.fn().mockImplementation((d) => Promise.resolve(d)),
      createQueryBuilder: jest.fn().mockReturnValue({
        delete: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 0 }),
      }),
    };

    mockEventsPublisher = {
      publishOrderStatusChanged: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
        { provide: getRepositoryToken(Branch), useValue: mockBranchRepo },
        { provide: getRepositoryToken(Product), useValue: mockProductRepo },
        { provide: getRepositoryToken(Customer), useValue: mockCustomerRepo },
        { provide: getRepositoryToken(GuestCustomer), useValue: mockGuestRepo },
        {
          provide: getRepositoryToken(CheckoutIdempotency),
          useValue: mockIdempotencyRepo,
        },
        { provide: getRepositoryToken(Inventory), useValue: mockInventoryRepo },
        {
          provide: getRepositoryToken(InventoryDetail),
          useValue: mockInventoryDetailRepo,
        },
        {
          provide: getRepositoryToken(ProductVariantConfig),
          useValue: mockVariantConfigRepo,
        },
        { provide: getRepositoryToken(CustomerAddress), useValue: {} },
        { provide: getRepositoryToken(InventoryReservation), useValue: {} },
        { provide: getRepositoryToken(InventoryMovement), useValue: {} },
        { provide: getRepositoryToken(User), useValue: {} },
        {
          provide: OrderEventsPublisherService,
          useValue: mockEventsPublisher,
        },
        {
          provide: InventoryEventsPublisherService,
          useValue: { publishStockChanged: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  describe('Validacion de Sucursal en Checkout de Retiro', () => {
    it('debe persistir el snapshot inmutable de retiro con nombre, direccion y horario en caso exitoso', async () => {
      const activeBranch = {
        id: 'branch-uuid-1',
        code: 'BR-CENTRAL',
        name: 'Sucursal Central',
        address: 'Calle Principal #123, San Salvador',
        phone: '+50322223333',
        isActive: true,
        allowsPickup: true,
      };

      const product = {
        id: 'prod-uuid-1',
        commercialName: 'Camisa Oxford',
        basePrice: '25.00',
        status: ProductStatus.ACTIVE,
        isActive: true,
        isPublished: true,
        deletedAt: null,
      };

      const inventoryDetail = {
        id: 'inv-det-1',
        inventoryId: 'inv-1',
        sku: 'SKU-SHIRT-M-BLU',
        branchId: 'branch-uuid-1',
        stock: 10,
        reservedStock: 0,
        size: 'M',
        color: '#0000FF',
        unitCost: 15.0,
      };

      const inventory = {
        id: 'inv-1',
        stock: 10,
        reserved: 0,
      };

      const variantConfig = {
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        inventoryDetailId: 'inv-det-1',
        priceAdjustment: 0,
        product,
        inventoryDetail,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any, opts: any) => {
          if (cls === Branch) return activeBranch;
          if (cls === ProductVariantConfig) return variantConfig;
          if (cls === Product) return product;
          if (cls === GuestCustomer) return null;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
          if (cls === Inventory) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(inventory),
            };
          }
          if (cls === InventoryDetail) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(inventoryDetail),
            };
          }
          if (cls === Order) {
            return {
              where: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              setLock: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }
          return {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
            getMany: jest.fn().mockResolvedValue([]),
          };
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      const result = await service.checkout(
        baseCheckoutDto,
        undefined,
        validKey,
      );

      expect(result.data?.orderNumber || result.orderNumber).toBeDefined();

      const savedOrders = fakeTx.savedEntities.filter(
        (e: any) => e.cls === Order || e.entity.orderNumber,
      );
      expect(savedOrders.length).toBeGreaterThanOrEqual(1);
      const savedOrder = savedOrders[0].entity;

      expect(savedOrder.contactSnapshot).toBeDefined();
      expect(savedOrder.contactSnapshot.pickupSnapshot).toBeDefined();
      expect(savedOrder.contactSnapshot.pickupSnapshot.branchId).toBe(
        'branch-uuid-1',
      );
      expect(savedOrder.contactSnapshot.pickupSnapshot.branchName).toBe(
        'Sucursal Central',
      );
      expect(savedOrder.contactSnapshot.pickupSnapshot.branchAddress).toBe(
        'Calle Principal #123, San Salvador',
      );
      expect(savedOrder.contactSnapshot.pickupSnapshot.pickupSchedule).toBe(
        'Lunes a Viernes 08:00 - 17:00, Sábados 08:00 - 12:00',
      );
    });

    it('debe rechazar con NotFoundException si la sucursal especificada no existe', async () => {
      mockBranchRepo.findOne.mockResolvedValue(null);

      const dtoWithInexistentBranch: CheckoutDto = {
        ...baseCheckoutDto,
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: '00000000-0000-0000-0000-000000000000',
        },
      };

      await expect(
        service.checkout(dtoWithInexistentBranch, undefined, validKey),
      ).rejects.toThrow(NotFoundException);
    });

    it('debe rechazar con BadRequestException si la sucursal esta inactiva en la seleccion inicial', async () => {
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-uuid-1',
        name: 'Sucursal Inactiva',
        isActive: false,
        allowsPickup: true,
      });

      await expect(
        service.checkout(baseCheckoutDto, undefined, validKey),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con BadRequestException si la sucursal no permite retiro en tienda', async () => {
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-uuid-1',
        name: 'Sucursal Solo Bodega',
        isActive: true,
        allowsPickup: false,
      });

      await expect(
        service.checkout(baseCheckoutDto, undefined, validKey),
      ).rejects.toThrow(BadRequestException);
    });

    it('debe rechazar con ConflictException si la sucursal es deshabilitada entre la seleccion inicial y la transaccion final', async () => {
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-uuid-1',
        name: 'Sucursal Inicialmente Activa',
        isActive: true,
        allowsPickup: true,
      });

      const disabledBranchInTx = {
        id: 'branch-uuid-1',
        name: 'Sucursal Inicialmente Activa',
        isActive: false,
        allowsPickup: true,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Branch) return disabledBranchInTx;
          return null;
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(baseCheckoutDto, undefined, validKey),
      ).rejects.toThrow(ConflictException);
    });

    it('debe rechazar con ConflictException si la variante solicitada pertenece a una sucursal distinta a la seleccionada', async () => {
      const activeBranch = {
        id: 'branch-uuid-1',
        code: 'BR-CENTRAL',
        name: 'Sucursal Central',
        isActive: true,
        allowsPickup: true,
      };

      const product = {
        id: 'prod-uuid-1',
        commercialName: 'Camisa Oxford',
        basePrice: '25.00',
        status: ProductStatus.ACTIVE,
        isActive: true,
        isPublished: true,
        deletedAt: null,
      };

      const inventoryDetailInOtherBranch = {
        id: 'inv-det-other',
        inventoryId: 'inv-other',
        sku: 'SKU-SHIRT-M-BLU',
        branchId: 'branch-san-miguel-uuid',
        stock: 10,
        reservedStock: 0,
      };

      const variantConfig = {
        id: 'var-uuid-1',
        productId: 'prod-uuid-1',
        inventoryDetailId: 'inv-det-other',
        product,
        inventoryDetail: inventoryDetailInOtherBranch,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Branch) return activeBranch;
          if (cls === ProductVariantConfig) return variantConfig;
          if (cls === Product) return product;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
          if (cls === Inventory) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest
                .fn()
                .mockResolvedValue({ id: 'inv-other', stock: 10 }),
            };
          }
          if (cls === InventoryDetail) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(inventoryDetailInOtherBranch),
            };
          }
          return {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
            getMany: jest.fn().mockResolvedValue([]),
          };
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.checkout(baseCheckoutDto, undefined, validKey),
      ).rejects.toThrow(ConflictException);
    });

    it('debe permitir cambiar de sucursal aplicando nueva verificacion de stock y actualizando reservas', async () => {
      const orderId = 'ord-switch-branch';
      const orderNumber = 'SWT12345';
      const oldBranchId = 'branch-uuid-1';
      const newBranchId = 'branch-uuid-2';

      const existingOrder: any = {
        id: orderId,
        orderNumber,
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        customerId: 'customer-uuid-1',
        delivery: {
          id: 'del-1',
          branchId: oldBranchId,
          branchName: 'Sucursal Vieja',
        },
        items: [
          {
            id: 'item-1',
            sku: 'SKU-SHIRT-M-BLU',
            productId: 'prod-uuid-1',
            quantity: 2,
          },
        ],
      };

      const newBranch = {
        id: newBranchId,
        code: 'BR-NUEVA',
        name: 'Sucursal Escalón',
        address: 'Paseo General Escalón #456',
        phone: '+50322558899',
        isActive: true,
        allowsPickup: true,
      };

      const inventoryInNewBranch = {
        id: 'inv-new',
        stock: 15,
        reserved: 0,
      };

      const detailInNewBranch = {
        id: 'inv-det-new',
        inventoryId: 'inv-new',
        sku: 'SKU-SHIRT-M-BLU',
        branchId: newBranchId,
        stock: 15,
        minStock: 2,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Branch) return newBranch;
          if (cls === Inventory) return inventoryInNewBranch;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
          if (cls === InventoryDetail) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(detailInNewBranch),
            };
          }
          if (cls === InventoryReservation) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              getMany: jest.fn().mockResolvedValue([]),
            };
          }
          return {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
            getMany: jest.fn().mockResolvedValue([]),
          };
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      const result = await service.changePickupBranch(orderId, newBranchId);

      expect(result.id).toBe(orderId);
      expect(existingOrder.delivery.branchId).toBe(newBranchId);
      expect(existingOrder.delivery.branchName).toBe('Sucursal Escalón');
      expect(existingOrder.contactSnapshot.pickupSnapshot.branchId).toBe(
        newBranchId,
      );
      expect(existingOrder.contactSnapshot.pickupSnapshot.branchAddress).toBe(
        'Paseo General Escalón #456',
      );
      expect(inventoryInNewBranch.reserved).toBe(2);
    });

    it('debe rechazar changePickupBranch si la nueva sucursal no tiene ofertado el producto', async () => {
      const orderId = 'ord-switch-fail';
      const newBranchId = 'branch-no-product';

      const existingOrder: any = {
        id: orderId,
        orderNumber: 'SWT99887',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
        items: [
          {
            id: 'item-1',
            sku: 'SKU-RARE-ITEM',
            productId: 'prod-rare',
            quantity: 1,
          },
        ],
      };

      const newBranch = {
        id: newBranchId,
        name: 'Sucursal Sin Producto',
        isActive: true,
        allowsPickup: true,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockImplementation(async (cls: any) => {
          if (cls === Order) return existingOrder;
          if (cls === Branch) return newBranch;
          return null;
        }),
        createQueryBuilder: jest.fn().mockImplementation((cls: any) => {
          if (cls === InventoryDetail) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockResolvedValue(null),
            };
          }
          if (cls === InventoryReservation) {
            return {
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              orderBy: jest.fn().mockReturnThis(),
              getMany: jest.fn().mockResolvedValue([]),
            };
          }
          return {
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
            getMany: jest.fn().mockResolvedValue([]),
          };
        }),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.changePickupBranch(orderId, newBranchId),
      ).rejects.toThrow(ConflictException);
    });

    it('debe rechazar changePickupBranch si la orden ya esta en estado terminal o en ruta', async () => {
      const orderId = 'ord-terminal';

      const deliveredOrder: any = {
        id: orderId,
        status: OrderStatus.DELIVERED,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      const fakeTx = createFakeTx({
        findOne: jest.fn().mockResolvedValue(deliveredOrder),
      });

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) =>
        cb(fakeTx),
      );

      await expect(
        service.changePickupBranch(orderId, 'branch-target'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
