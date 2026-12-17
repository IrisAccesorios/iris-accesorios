import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  UnprocessableEntityException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  ConflictException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { Customer } from '../customers/entities/customer.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { Branch } from '../branches/entities/branch.entity';
import { Product } from '../products/entities/product.entity';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryReservation } from '../inventory/entities/inventory-reservation.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { CheckoutSource } from './enums/checkout-source.enum';
import { DeliveryType } from './enums/delivery-type.enum';
import { PaymentMethod } from '../payments/enums/payment-method.enum';
import { PaymentStatus } from '../payments/enums/payment-status.enum';
import { ReservationStatus } from '../inventory/enums/reservation-status.enum';
import { ProductStatus } from '../products/enums/product-status.enum';
import { OrderDelivery } from './entities/order-delivery.entity';
import { Payment } from '../payments/entities/payment.entity';
import { OrderStatus } from './enums/order-status.enum';
import { DeliveryMethod } from './enums/delivery-method.enum';
import { CheckoutIdempotencyStatus } from './enums/checkout-idempotency-status.enum';
import { OrderErrorCode } from './enums/order-error-code.enum';
import { CartItem } from '../cart/entities/cart-item.entity';
import { Cart } from '../cart/entities/cart.entity';
import { CartStatus } from '../cart/enums/cart-status.enum';
import { EcommercePaymentMethodPolicy } from '../payments/wompi/policies/ecommerce-payment-method.policy';
import { WompiConfigService } from '../payments/wompi/config/wompi-config.service';
import { PaymentAttemptStatus } from '../payments/enums/payment-attempt-status.enum';
import { PaymentAttemptEnvironment } from '../payments/enums/payment-attempt-environment.enum';
import { PaymentProvider } from '../payments/enums/payment-provider.enum';
import { ConfigService } from '@nestjs/config';
jest.mock(
  '../../../common/utils/address.util',
  () => ({
    validateDepartmentDistrict: jest.fn().mockReturnValue(true),
  }),
  { virtual: true },
);

describe('OrdersService - Orquestación Atómica de Checkout e Idempotencia Rigurosa', () => {
  let service: OrdersService;
  let mockOrderRepo: any;
  let mockUserRepo: any;
  let mockGuestCustomerRepo: any;
  let mockBranchRepo: any;
  let mockProductRepo: any;
  let mockVariantConfigRepo: any;
  let mockIdempotencyRepo: any;

  beforeEach(async () => {
    mockOrderRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest
        .fn()
        .mockImplementation((dto) => ({ id: 'order-uuid-1', ...dto })),
      save: jest
        .fn()
        .mockImplementation((entity) =>
          Promise.resolve({ id: 'order-uuid-1', ...entity }),
        ),
      manager: {
        transaction: jest.fn(),
        create: jest
          .fn()
          .mockImplementation((cls, dto) => ({ id: 'generated-uuid', ...dto })),
        save: jest
          .fn()
          .mockImplementation((cls, dto) => Promise.resolve(dto || cls)),
      },
    };

    mockUserRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'user-uuid-123',
        isActive: true,
        totalOrders: 2,
        totalSpent: '200.00',
      }),
    };

    mockGuestCustomerRepo = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((dto) => dto),
      save: jest
        .fn()
        .mockImplementation((dto) =>
          Promise.resolve({ id: 'guest-uuid', ...dto }),
        ),
    };

    mockBranchRepo = {
      findOne: jest.fn(),
    };

    mockProductRepo = {
      findOne: jest.fn(),
    };

    mockVariantConfigRepo = {
      findOne: jest.fn().mockImplementation(async (options: any) => {
        const prod = (await mockProductRepo.findOne(options)) || {
          id: options?.where?.id || 'prod-uuid-1',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          commercialName: 'Producto 1',
          salePrice: 10.0,
          inventory: { stock: 100 },
        };
        return {
          id: options?.where?.id || 'prod-uuid-1',
          product: prod,
          inventoryDetail: {
            id: 'inv-detail-1',
            stock: 100,
            unitCost: 5.0,
            inventory: { stock: 100 },
          },
        };
      }),
    };

    mockIdempotencyRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        delete: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({}),
      }),
      findOne: jest.fn().mockResolvedValue(null),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
        { provide: getRepositoryToken(Customer), useValue: mockUserRepo },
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

  it('debe estar definido el servicio', () => {
    expect(service).toBeDefined();
  });

  describe('Manejo Riguroso de Idempotencia (Requerimientos 2, 15, 16, 17)', () => {
    const checkoutDto: any = {
      source: CheckoutSource.BUY_NOW,
      items: [{ variantId: 'prod-uuid-1', quantity: 1 }],
      contact: {
        fullName: 'Pedro Perez',
        email: 'pedro@example.com',
        phone: '+50370000000',
      },
      delivery: {
        deliveryType: DeliveryType.STORE_PICKUP,
        branchId: 'branch-1',
      },
      paymentMethod: PaymentMethod.PAY_AT_STORE,
    };
    const validKey = '123e4567-e89b-12d3-a456-426614174000';

    it('debe lanzar ConflictException IDEMPOTENCY_KEY_REUSED si se reutiliza la key con diferente payload', async () => {
      mockBranchRepo.findOne.mockResolvedValueOnce({
        id: 'branch-1',
        isActive: true,
        allowsPickup: true,
      });
      mockIdempotencyRepo.findOne.mockResolvedValue({
        key: validKey,
        requestHash: 'diferente-hash-payload',
        status: CheckoutIdempotencyStatus.COMPLETED,
      });

      try {
        await service.checkout(checkoutDto, undefined, validKey);
        fail('Debería haber lanzado ConflictException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(ConflictException);
        const res = error.getResponse();
        expect(res.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      }
    });

    it('debe lanzar ConflictException CHECKOUT_ALREADY_PROCESSING si la key está en estado PROCESSING', async () => {
      mockBranchRepo.findOne.mockResolvedValueOnce({
        id: 'branch-1',
        isActive: true,
        allowsPickup: true,
      });
      const computedHash = (service as any).generateRequestHash(checkoutDto);
      mockIdempotencyRepo.findOne.mockResolvedValue({
        key: validKey,
        requestHash: computedHash,
        status: CheckoutIdempotencyStatus.PROCESSING,
      });

      try {
        await service.checkout(checkoutDto, undefined, validKey);
        fail('Debería haber lanzado ConflictException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(ConflictException);
        const res = error.getResponse();
        expect(res.error.code).toBe('CHECKOUT_ALREADY_PROCESSING');
      }
    });

    it('debe retornar la respuesta almacenada sin re-procesar el checkout si la key está COMPLETED con el mismo hash', async () => {
      mockBranchRepo.findOne.mockResolvedValueOnce({
        id: 'branch-1',
        isActive: true,
        allowsPickup: true,
      });
      const computedHash = (service as any).generateRequestHash(checkoutDto);
      const cachedResponseBody = {
        success: true,
        data: { orderNumber: 'A7K29P4Q', total: '100.00' },
      };

      mockIdempotencyRepo.findOne.mockResolvedValue({
        key: validKey,
        requestHash: computedHash,
        status: CheckoutIdempotencyStatus.COMPLETED,
        response: cachedResponseBody,
      });

      const result = await service.checkout(checkoutDto, undefined, validKey);
      expect(result).toEqual(cachedResponseBody);
      expect(mockOrderRepo.manager.transaction).not.toHaveBeenCalled();
    });
  });

  describe('Validación y Normalización Telefónica de Contacto (BE-FIX/ALL-01)', () => {
    const validKey = '123e4567-e89b-12d3-a456-426614174000';
    const baseDto: any = {
      source: CheckoutSource.BUY_NOW,
      items: [{ variantId: 'prod-uuid-1', quantity: 1 }],
      contact: {
        fullName: 'Consumidor Final',
        email: 'consumidor@example.com',
        phone: '+50371234567',
      },
      delivery: {
        deliveryType: DeliveryType.STORE_PICKUP,
        branchId: 'branch-1',
      },
      paymentMethod: PaymentMethod.PAY_AT_STORE,
    };

    it('debe rechazar checkout si contact.phone es inválido sin iniciar transacción ni persistir', async () => {
      const invalidPhones = [
        '0000',
        '01234567',
        '+50471234567',
        '7123-4567',
        '7123456',
        '712345678',
        'texto',
        '',
      ];
      for (const phone of invalidPhones) {
        const dto = {
          ...baseDto,
          contact: {
            ...baseDto.contact,
            phone,
          },
        };

        try {
          await service.checkout(dto, undefined, validKey);
          fail(
            `Debería haber lanzado BadRequestException para el teléfono: ${phone}`,
          );
        } catch (error: any) {
          expect(error).toBeInstanceOf(BadRequestException);
          const res = error.getResponse();
          expect(res.code).toBe(OrderErrorCode.INVALID_CONTACT_PHONE);
          expect(res.details).toEqual({ field: 'contact.phone' });
          expect(mockOrderRepo.manager.transaction).not.toHaveBeenCalled();
        }
      }
    });

    it('debe normalizar y persistir el teléfono canónico +503XXXXXXXX en customerPhone, contactSnapshot y guestCustomer', async () => {
      mockIdempotencyRepo.findOne.mockResolvedValue(null);
      mockBranchRepo.findOne.mockResolvedValue({
        id: 'branch-1',
        name: 'Sucursal Central',
        isActive: true,
        allowsPickup: true,
      });

      const mockProduct = {
        id: 'prod-uuid-1',
        productId: 'prod-uuid-1',
        status: ProductStatus.ACTIVE,
        isActive: true,
        isPublished: true,
        deletedAt: null,
        commercialName: 'Producto 1',
        salePrice: 10,
        inventory: { stock: 10, reserved: 0 },
      };

      let savedOrder: any = null;
      let savedGuest: any = null;
      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          getRepository: jest.fn().mockImplementation((entity: any) => {
            if (entity === ProductVariantConfig) {
              return {
                findOne: jest.fn().mockResolvedValue({
                  id: 'prod-uuid-1',
                  product: mockProduct,
                  inventoryDetail: { id: 'inv-1', stock: 10, unitCost: 5.0 },
                }),
              };
            }
            if (entity === Product) {
              return {
                findOne: jest.fn().mockResolvedValue(mockProduct),
                save: jest
                  .fn()
                  .mockImplementation((p: any) => Promise.resolve(p)),
              };
            }
            if (entity === Inventory) {
              return {
                findOne: jest
                  .fn()
                  .mockResolvedValue({ id: 'inv-1', stock: 10, reserved: 0 }),
                save: jest
                  .fn()
                  .mockImplementation((i: any) => Promise.resolve(i)),
              };
            }
            if (entity === InventoryMovement) {
              return {
                create: jest.fn().mockImplementation((m: any) => m),
                save: jest
                  .fn()
                  .mockImplementation((m: any) => Promise.resolve(m)),
              };
            }
            if (entity === InventoryReservation) {
              return {
                create: jest
                  .fn()
                  .mockImplementation((r: any) => ({ ...r, id: 'res-1' })),
                save: jest
                  .fn()
                  .mockImplementation((r: any) => Promise.resolve(r)),
              };
            }
            return {
              findOne: jest.fn().mockResolvedValue(null),
              save: jest
                .fn()
                .mockImplementation((x: any) => Promise.resolve(x)),
            };
          }),
          findOne: jest.fn().mockImplementation((entity: any, opts: any) => {
            if (entity === Branch) {
              return Promise.resolve({
                id: 'branch-1',
                name: 'Sucursal Central',
                isActive: true,
                allowsPickup: true,
              });
            }
            if (entity === GuestCustomer) return Promise.resolve(null);
            if (entity === ProductVariantConfig) {
              return Promise.resolve({
                id: 'prod-uuid-1',
                product: mockProduct,
                inventoryDetail: {
                  id: 'inv-1',
                  stock: 10,
                  unitCost: 5.0,
                  inventory: {
                    id: 'inv-1',
                    stock: 10,
                    reserved: 0,
                    unitCost: 5.0,
                  },
                },
              });
            }
            return Promise.resolve(null);
          }),
          create: jest.fn().mockImplementation((entity: any, data: any) => {
            return { ...data, id: 'mock-id' };
          }),
          createQueryBuilder: jest.fn().mockReturnValue({
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            orUpdate: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue(true),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue({
              id: 'inv-1',
              stock: 10,
              reserved: 0,
              unitCost: 5.0,
            }),
          }),
          save: jest.fn().mockImplementation((entity: any, obj?: any) => {
            const target = obj !== undefined ? obj : entity;
            if (target && target.orderNumber) {
              savedOrder = target;
            }
            if (
              entity === GuestCustomer ||
              (target && target.email && target.name && !target.orderNumber)
            ) {
              savedGuest = target;
            }
            return Promise.resolve(target);
          }),
        };
        return cb(fakeTx);
      });

      const inputPhones = ['71234567', '7123 4567', '+50371234567'];
      for (const phone of inputPhones) {
        savedOrder = null;
        savedGuest = null;
        const dto = {
          ...baseDto,
          contact: {
            ...baseDto.contact,
            phone,
          },
        };

        const result = await service.checkout(dto, undefined, validKey);
        expect(result.success).toBe(true);
        expect(savedOrder).not.toBeNull();
        expect(savedOrder.customerPhone).toBe('+50371234567');
        expect(savedOrder.contactSnapshot.phone).toBe('+50371234567');
        if (savedGuest) {
          expect(savedGuest.phone).toBe('+50371234567');
        }
      }
    });

    it('debe mantener paridad en validación entre checkoutPreview y checkout', async () => {
      const invalidDto = {
        ...baseDto,
        contact: {
          ...baseDto.contact,
          phone: '+50471234567',
        },
      };

      // Ambos deben rechazar con INVALID_CONTACT_PHONE y details.field contact.phone
      try {
        await service.checkoutPreview(invalidDto);
        fail('checkoutPreview debería haber rechazado');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect(err.getResponse().code).toBe(
          OrderErrorCode.INVALID_CONTACT_PHONE,
        );
        expect(err.getResponse().details).toEqual({ field: 'contact.phone' });
      }

      try {
        await service.checkout(invalidDto, undefined, validKey);
        fail('checkout debería haber rechazado');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect(err.getResponse().code).toBe(
          OrderErrorCode.INVALID_CONTACT_PHONE,
        );
        expect(err.getResponse().details).toEqual({ field: 'contact.phone' });
      }
    });
  });

  describe('Métricas de Customer y Marca de Conteo (Requerimientos 13, 14)', () => {
    it('debe incrementar totalOrders, totalSpent y lastOrderAt del Customer una sola vez usando customerMetricsCountedAt', async () => {
      const checkoutDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'prod-uuid-1', quantity: 1, priceAtAdded: 100 }],
        contact: {
          fullName: 'Cliente Registrado',
          email: 'cliente@example.com',
          phone: '+50370000000',
        },
        delivery: {
          deliveryType: DeliveryType.STORE_PICKUP,
          branchId: 'branch-1',
        },
        paymentMethod: PaymentMethod.PAY_AT_STORE,
      };

      const mockUser = {
        id: 'user-uuid-123',
        totalOrders: 2,
        totalSpent: '200.00',
        lastOrderAt: null,
      };

      const mockBranch = {
        id: 'branch-1',
        name: 'Sucursal 1',
        isActive: true,
        allowsPickup: true,
      };
      mockBranchRepo.findOne.mockResolvedValue(mockBranch);

      const mockInventory = {
        id: 'inv-1',
        stock: 10,
        reserved: 0,
        unitCost: 15.0,
      };
      const mockProduct = {
        id: 'prod-uuid-1',
        productId: 'prod-uuid-1',
        status: ProductStatus.ACTIVE,
        isActive: true,
        isPublished: true,
        deletedAt: null,
        commercialName: 'Producto 1',
        salePrice: 100,
        inventory: mockInventory,
      };

      const createdCheckoutOrders: any[] = [];
      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          getRepository: jest.fn().mockImplementation((entity: any) => {
            if (entity === ProductVariantConfig) {
              return {
                findOne: jest.fn().mockResolvedValue({
                  id: 'prod-uuid-1',
                  product: mockProduct,
                  inventoryDetail: {
                    id: 'inv-1',
                    stock: 10,
                    unitCost: 5.0,
                    inventory: mockInventory,
                  },
                }),
              };
            }
            return { findOne: jest.fn().mockResolvedValue(null) };
          }),
          createQueryBuilder: jest.fn().mockReturnValue({
            insert: jest.fn().mockReturnThis(),
            into: jest.fn().mockReturnThis(),
            values: jest.fn().mockReturnThis(),
            execute: jest.fn().mockResolvedValue({}),
            setLock: jest.fn().mockReturnThis(),
            where: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(mockInventory),
          }),
          findOne: jest
            .fn()
            .mockImplementation((entityClass: any, options: any) => {
              if (
                entityClass === Customer ||
                options?.where?.id === 'user-uuid-123'
              )
                return Promise.resolve(mockUser);
              if (options?.where?.id === 'branch-1')
                return Promise.resolve(mockBranch);
              if (
                entityClass === ProductVariantConfig ||
                options?.where?.id === 'prod-uuid-1'
              ) {
                return Promise.resolve({
                  id: 'prod-uuid-1',
                  product: mockProduct,
                  inventoryDetail: {
                    id: 'inv-1',
                    inventoryId: 'inv-1',
                    stock: 10,
                    unitCost: 15.0,
                    inventory: mockInventory,
                  },
                });
              }
              return Promise.resolve(null);
            }),
          create: jest.fn().mockImplementation((cls: any, dto: any) => {
            if (cls === Order) createdCheckoutOrders.push(dto);
            return { id: 'uuid-gen', ...dto };
          }),
          save: jest
            .fn()
            .mockImplementation((clsOrObj: any, obj?: any) =>
              Promise.resolve(obj || clsOrObj),
            ),
          delete: jest.fn().mockResolvedValue({}),
        };
        return cb(fakeTx);
      });

      const result: any = await service.checkout(
        checkoutDto,
        'user-uuid-123',
        '123e4567-e89b-12d3-a456-426614174000',
      );
      expect(result).toBeDefined();
      expect(result.success).toBe(true);
      expect(createdCheckoutOrders).toHaveLength(1);
      expect(createdCheckoutOrders[0]).toEqual(
        expect.objectContaining({
          channel: 'ONLINE',
          contactSnapshot: expect.objectContaining({ webCheckout: true }),
        }),
      );

      // Verificación de incremento de métricas
      expect(mockUser.totalOrders).toBe(3);
      expect(mockUser.totalSpent).toBe('300.00'); // 200 + 100
      expect(mockUser.lastOrderAt).toBeDefined();
    });
  });

  describe('Máquina de Estados Canónica e INVALID_STATUS_TRANSITION', () => {
    it('debe rechazar READY_FOR_PICKUP para órdenes con entrega HOME_DELIVERY', async () => {
      const existingOrder = {
        id: 'order-123',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockResolvedValue(existingOrder),
        };
        return cb(fakeTx);
      });

      try {
        await service.updateStatus('order-123', {
          status: OrderStatus.READY_FOR_PICKUP,
        });
        fail('Debería haber lanzado BadRequestException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(BadRequestException);
        const res = error.getResponse();
        expect(res.error.code).toBe('INVALID_STATUS_TRANSITION');
      }
    });

    it('debe rechazar ON_ROUTE para órdenes con entrega PICKUP / STORE_PICKUP', async () => {
      const existingOrder = {
        id: 'order-456',
        status: OrderStatus.PENDING,
        deliveryMethod: DeliveryMethod.PICKUP,
      };

      mockOrderRepo.manager.transaction.mockImplementation(async (cb: any) => {
        const fakeTx: any = {
          findOne: jest.fn().mockResolvedValue(existingOrder),
        };
        return cb(fakeTx);
      });

      try {
        await service.updateStatus('order-456', {
          status: OrderStatus.ON_ROUTE,
        });
        fail('Debería haber lanzado BadRequestException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(BadRequestException);
        const res = error.getResponse();
        expect(res.error.code).toBe('INVALID_STATUS_TRANSITION');
      }
    });

    describe('updateStatusByOrderNumber e Idempotencia', () => {
      it('debe realizar No-Op sin guardar en BD ni generar evento si previousStatus === newStatus', async () => {
        const existingOrder = {
          id: 'order-uuid-1',
          orderNumber: 'A7K29P4Q',
          status: OrderStatus.PENDING,
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        };

        const fakeSave = jest.fn();
        const fakeCreate = jest.fn();

        mockOrderRepo.manager.transaction.mockImplementation(
          async (cb: any) => {
            const fakeTx: any = {
              findOne: jest.fn().mockResolvedValue(existingOrder),
              save: fakeSave,
              create: fakeCreate,
            };
            return cb(fakeTx);
          },
        );

        const result = await service.updateStatusByOrderNumber('A7K29P4Q', {
          status: OrderStatus.PENDING,
        });

        expect(result.status).toBe(OrderStatus.PENDING);
        expect(fakeSave).not.toHaveBeenCalled();
        expect(fakeCreate).not.toHaveBeenCalled();
        expect((result as any).domainEvent).toBeUndefined();
      });

      it('debe lanzar NotFoundException con ORDER_NOT_FOUND si la orden no existe', async () => {
        mockOrderRepo.manager.transaction.mockImplementation(
          async (cb: any) => {
            const fakeTx: any = {
              findOne: jest.fn().mockResolvedValue(null),
            };
            return cb(fakeTx);
          },
        );

        try {
          await service.updateStatusByOrderNumber('INEXISTENT', {
            status: OrderStatus.ON_ROUTE,
          });
          fail('Debería haber lanzado NotFoundException');
        } catch (error: any) {
          expect(error).toBeInstanceOf(NotFoundException);
          const res = error.getResponse();
          expect(res.error.code).toBe('ORDER_NOT_FOUND');
        }
      });

      it('debe realizar la transición persistiendo en BD y adjuntando OrderStatusChangedEvent en éxito', async () => {
        const existingOrder = {
          id: 'order-uuid-99',
          orderNumber: 'A7K29P4Q',
          customerId: 'customer-uuid-88',
          status: OrderStatus.PENDING,
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        };

        const fakeSave = jest
          .fn()
          .mockImplementation((cls, entity) => Promise.resolve(entity));
        const fakeCreate = jest.fn().mockImplementation((cls, data) => data);

        mockOrderRepo.manager.transaction.mockImplementation(
          async (cb: any) => {
            const fakeTx: any = {
              findOne: jest.fn().mockResolvedValue(existingOrder),
              save: fakeSave,
              create: fakeCreate,
            };
            return cb(fakeTx);
          },
        );

        const result = await service.updateStatusByOrderNumber(
          'A7K29P4Q',
          { status: OrderStatus.ON_ROUTE },
          'admin-user-id',
        );

        expect(result.status).toBe(OrderStatus.ON_ROUTE);
        expect(fakeSave).toHaveBeenCalled();
        expect(result.domainEvent).toBeDefined();
        expect(result.domainEvent?.previousStatus).toBe(OrderStatus.PENDING);
        expect(result.domainEvent?.newStatus).toBe(OrderStatus.ON_ROUTE);
        expect(result.domainEvent?.orderNumber).toBe('A7K29P4Q');
        expect(result.domainEvent?.customerId).toBe('customer-uuid-88');
      });

      it('no debe emitir evento ni notificar si la transacción de BD sufre un rollback', async () => {
        const existingOrder = {
          id: 'order-uuid-rollback',
          orderNumber: 'RB123456',
          status: OrderStatus.PENDING,
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        };

        let eventEmittedOrReturned = false;

        mockOrderRepo.manager.transaction.mockImplementation(
          async (cb: any) => {
            const fakeTx: any = {
              findOne: jest.fn().mockResolvedValue(existingOrder),
              save: jest
                .fn()
                .mockRejectedValue(new Error('DB_CONSTRAINT_ERROR')),
              create: jest.fn().mockImplementation((cls, data) => data),
            };
            return await cb(fakeTx);
          },
        );

        try {
          const result = await service.updateStatusByOrderNumber('RB123456', {
            status: OrderStatus.ON_ROUTE,
          });
          if ((result as any).domainEvent) {
            eventEmittedOrReturned = true;
          }
          fail('Debería haber abortado por el error de base de datos');
        } catch (error: any) {
          expect(error.message).toBe('DB_CONSTRAINT_ERROR');
        }

        expect(eventEmittedOrReturned).toBe(false);
      });

      it('debe manejar dos peticiones simultáneas sobre la misma orden emitiendo solo 1 evento', async () => {
        const mutableOrder = {
          id: 'order-uuid-conc',
          orderNumber: 'CONC1234',
          customerId: 'cust-123',
          status: OrderStatus.PENDING,
          deliveryMethod: DeliveryMethod.HOME_DELIVERY,
        };

        let txChain = Promise.resolve();

        mockOrderRepo.manager.transaction.mockImplementation((cb: any) => {
          const promise = txChain.then(async () => {
            const fakeTx: any = {
              findOne: jest
                .fn()
                .mockImplementation(() => Promise.resolve({ ...mutableOrder })),
              save: jest.fn().mockImplementation((cls, entity) => {
                if (entity.status) {
                  mutableOrder.status = entity.status;
                }
                return Promise.resolve(entity);
              }),
              create: jest.fn().mockImplementation((cls, data) => data),
            };
            return await cb(fakeTx);
          });
          txChain = promise.catch(() => {});
          return promise;
        });

        const [res1, res2] = await Promise.all([
          service.updateStatusByOrderNumber('CONC1234', {
            status: OrderStatus.ON_ROUTE,
          }),
          service.updateStatusByOrderNumber('CONC1234', {
            status: OrderStatus.ON_ROUTE,
          }),
        ]);

        const eventsGenerated = [res1.domainEvent, res2.domainEvent].filter(
          Boolean,
        );
        expect(eventsGenerated.length).toBe(1);
        expect(eventsGenerated[0]?.previousStatus).toBe(OrderStatus.PENDING);
        expect(eventsGenerated[0]?.newStatus).toBe(OrderStatus.ON_ROUTE);
      });
    });
  });

  describe('Pruebas Unitarias de Lógica de Negocio y Reglas de Checkout', () => {
    let mockCartRepo: any;

    beforeEach(() => {
      mockCartRepo = {
        findOne: jest.fn(),
        delete: jest.fn(),
      };
      mockOrderRepo.manager.getRepository = jest
        .fn()
        .mockImplementation((cls) => {
          if (cls.name === 'Cart') return mockCartRepo;
          return {};
        });
    });

    describe('CART vs BUY_NOW y Clientes vs Invitados', () => {
      it('debe rechazar items enviados manualmente en CART', async () => {
        const dto: any = {
          source: CheckoutSource.CART,
          items: [{ variantId: 'prod-uuid-1', quantity: 2 }],
          contact: {
            fullName: 'Invitado',
            email: 'guest@example.com',
            phone: '+50370000000',
          },
          delivery: {
            deliveryType: DeliveryType.STORE_PICKUP,
            branchId: 'branch-1',
          },
          paymentMethod: PaymentMethod.PAY_AT_STORE,
        };

        // Si es CART, debe obtener del carrito activo. Si el carrito está vacío o no se encuentra, arroja error
        mockCartRepo.findOne.mockResolvedValue(null);
        await expect(
          service.checkoutPreview(dto, undefined, '123'),
        ).rejects.toThrow();
      });

      it('debe validar que un carrito vacío no pueda completar checkout', async () => {
        const dto: any = {
          source: CheckoutSource.CART,
          contact: {
            fullName: 'Invitado',
            email: 'guest@example.com',
            phone: '+50370000000',
          },
          delivery: {
            deliveryType: DeliveryType.STORE_PICKUP,
            branchId: 'branch-1',
          },
          paymentMethod: PaymentMethod.PAY_AT_STORE,
        };

        mockCartRepo.findOne.mockResolvedValue({ id: 1, items: [] });
        await expect(
          service.checkoutPreview(dto, undefined, '1'),
        ).rejects.toThrow();
      });
    });

    describe('Preview de Checkout sin Efectos Secundarios', () => {
      it('debe calcular correctamente los totales y no mutar la base de datos', async () => {
        const dto: any = {
          source: CheckoutSource.BUY_NOW,
          items: [
            { variantId: 'prod-uuid-1', quantity: 2, priceAtAdded: 10.0 },
          ],
          contact: {
            fullName: 'Juan',
            email: 'juan@example.com',
            phone: '+50370000000',
          },
          delivery: {
            deliveryType: DeliveryType.STORE_PICKUP,
            branchId: 'branch-1',
          },
          paymentMethod: PaymentMethod.PAY_AT_STORE,
        };

        const mockBranch = {
          id: 'branch-1',
          name: 'Sucursal Central',
          isActive: true,
          allowsPickup: true,
        };
        mockBranchRepo.findOne.mockResolvedValue(mockBranch);

        const mockProduct = {
          id: 'prod-uuid-1',
          productId: 'prod-uuid-1',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          commercialName: 'Producto 1',
          salePrice: 10.0,
          inventory: { stock: 100 },
        };
        mockProductRepo.findOne.mockResolvedValue(mockProduct);

        const previewResult = await service.checkoutPreview(dto, undefined);
        expect(previewResult.success).toBe(true);
        expect(previewResult.data.subtotal).toBe('20.00');
        expect(previewResult.data.discountTotal).toBe('0.00');
        expect(previewResult.data.shippingTotal).toBe('0.00');
        expect(previewResult.data.total).toBe('20.00');
        expect(previewResult.data.freeShippingApplied).toBe(false);
      });
    });

    describe('HOME_DELIVERY vs STORE_PICKUP y Envío Gratuito', () => {
      it('debe aplicar la tarifa de envío estándar en HOME_DELIVERY si el subtotal es 49.99', async () => {
        const dto: any = {
          source: CheckoutSource.BUY_NOW,
          items: [
            { variantId: 'prod-uuid-1', quantity: 1, priceAtAdded: 49.99 },
          ],
          contact: {
            fullName: 'Juan',
            email: 'juan@example.com',
            phone: '+50370000000',
          },
          delivery: {
            deliveryType: DeliveryType.HOME_DELIVERY,
            departmentId: 'SS',
            districtId: 'San_Salvador',
            city: 'San Salvador',
            addressLine: 'Calle 1',
          },
          paymentMethod: PaymentMethod.WOMPI,
        };

        const mockProduct = {
          id: 'prod-uuid-1',
          productId: 'prod-uuid-1',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          commercialName: 'Producto 1',
          salePrice: 49.99,
          inventory: { stock: 100 },
        };
        mockProductRepo.findOne.mockResolvedValue(mockProduct);

        const previewResult = await service.checkoutPreview(dto, undefined);
        expect(previewResult.data.freeShippingApplied).toBe(false);
        expect(previewResult.data.shippingTotal).toBe('4.00');
        expect(previewResult.data.total).toBe('53.99');
      });

      it('debe aplicar envío gratuito si el subtotal es exactamente 50.00', async () => {
        const dto: any = {
          source: CheckoutSource.BUY_NOW,
          items: [
            { variantId: 'prod-uuid-1', quantity: 1, priceAtAdded: 50.0 },
          ],
          contact: {
            fullName: 'Juan',
            email: 'juan@example.com',
            phone: '+50370000000',
          },
          delivery: {
            deliveryType: DeliveryType.HOME_DELIVERY,
            departmentId: 'SS',
            districtId: 'San_Salvador',
            city: 'San Salvador',
            addressLine: 'Calle 1',
          },
          paymentMethod: PaymentMethod.WOMPI,
        };

        const mockProduct = {
          id: 'prod-uuid-1',
          productId: 'prod-uuid-1',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          commercialName: 'Producto 1',
          salePrice: 50.0,
          inventory: { stock: 100 },
        };
        mockProductRepo.findOne.mockResolvedValue(mockProduct);

        const previewResult = await service.checkoutPreview(dto, undefined);
        expect(previewResult.data.freeShippingApplied).toBe(true);
        expect(previewResult.data.shippingTotal).toBe('0.00');
        expect(previewResult.data.total).toBe('50.00');
      });
    });

    describe('CARD vs PAY_AT_STORE', () => {
      it('debe rechazar PAY_AT_STORE con HOME_DELIVERY', async () => {
        const dto: any = {
          source: CheckoutSource.BUY_NOW,
          items: [{ variantId: 'prod-uuid-1', quantity: 1 }],
          contact: {
            fullName: 'Juan',
            email: 'juan@example.com',
            phone: '+50370000000',
          },
          delivery: {
            deliveryType: DeliveryType.HOME_DELIVERY,
            departmentId: 'SS',
            districtId: 'San_Salvador',
            city: 'San Salvador',
            addressLine: 'Calle 1',
          },
          paymentMethod: PaymentMethod.PAY_AT_STORE,
        };

        await expect(service.checkoutPreview(dto, undefined)).rejects.toThrow();
      });
    });

    describe('BE-WOMPI-12: Blindaje de checkout contra campos de tarjeta, CARD y acceso de invitado', () => {
      const validKey = '123e4567-e89b-12d3-a456-426614174000';
      const baseWompiDto: any = {
        source: CheckoutSource.BUY_NOW,
        items: [{ variantId: 'prod-uuid-1', quantity: 1 }],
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
          addressLine: 'Colonia Escalón #123',
        },
        paymentMethod: PaymentMethod.WOMPI,
      };

      it('rechaza con CARD_DATA_NOT_ALLOWED cualquier payload con card, pan, cvv o simulateSuccess sin tocar BD', async () => {
        for (const forbidden of [
          {
            card: {
              cardLastFour: '4242',
              cardBrand: 'Visa',
              simulateSuccess: true,
            },
          },
          { pan: '4242424242424242' },
          { cvv: '123' },
          { simulateSuccess: false },
        ]) {
          await expect(
            service.checkout(
              { ...baseWompiDto, ...forbidden },
              undefined,
              validKey,
            ),
          ).rejects.toMatchObject({
            response: expect.objectContaining({
              code: 'CARD_DATA_NOT_ALLOWED',
            }),
          });
        }
        expect(mockOrderRepo.manager.transaction).not.toHaveBeenCalled();
      });

      it('rechaza PaymentMethod.CARD en checkout con HISTORICAL_PAYMENT_METHOD_DEPRECATED sin tocar BD', async () => {
        await expect(
          service.checkout(
            { ...baseWompiDto, paymentMethod: PaymentMethod.CARD },
            undefined,
            validKey,
          ),
        ).rejects.toMatchObject({
          response: expect.objectContaining({
            code: 'HISTORICAL_PAYMENT_METHOD_DEPRECATED',
          }),
        });
        expect(mockOrderRepo.manager.transaction).not.toHaveBeenCalled();
      });

      it('impide a un invitado consultar una orden ajena si X-Order-Access-Token no coincide', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce({
          id: 'ord-guest-1',
          orderNumber: 'GST12345',
          customerId: null,
          guestOrderAccessTokenHash: 'expected-sha256-hash',
        });

        await expect(
          service.findOneByOrderNumber(
            'GST12345',
            undefined,
            'token-incorrecto',
          ),
        ).rejects.toMatchObject({
          response: expect.objectContaining({
            error: expect.objectContaining({ code: 'ORDER_FORBIDDEN' }),
          }),
        });
      });
    });

    describe('BE-WOMPI-13: Creación transaccional de pedido pendiente WOMPI', () => {
      const validKey = '223e4567-e89b-12d3-a456-426614174000';

      const createWompiTestService = () => {
        const configMock = {
          get: jest.fn((key: string) => {
            if (key === 'WOMPI_ENABLED') return 'true';
            if (key === 'WOMPI_ENV') return 'test';
            if (key === 'WOMPI_CLIENT_ID') return 'client-id-unit-xyz';
            if (key === 'WOMPI_CLIENT_SECRET') return 'client-secret-unit-xyz';
            if (key === 'WOMPI_WEBHOOK_SECRET')
              return 'webhook-secret-unit-xyz';
            if (key === 'WOMPI_WEBHOOK_URL') {
              return 'https://api.iris.sv/api/v1/payments/wompi/webhook';
            }
            if (key === 'WOMPI_REDIRECT_URL') {
              return 'https://iris.sv/checkout/resultado';
            }
            if (key === 'WOMPI_RETURN_URL') {
              return 'https://iris.sv/checkout/retorno';
            }
            if (key === 'APP_BASE_URL') {
              return 'https://api.iris.sv';
            }
            if (key === 'WOMPI_ALLOWED_RETURN_ORIGINS') {
              return 'https://iris.sv';
            }
            if (key === 'WOMPI_RESERVATION_TTL_MINUTES') return '15';
            if (key === 'ECOMMERCE_PAY_AT_STORE_ENABLED') return 'true';
            return undefined;
          }),
        } as unknown as ConfigService;

        const wompiConfig = new WompiConfigService(configMock);
        const policy = new EcommercePaymentMethodPolicy(
          configMock,
          wompiConfig,
        );
        const attemptRepoMock = {
          resolveConfiguredEnvironment: jest
            .fn()
            .mockReturnValue(PaymentAttemptEnvironment.TEST),
          createAttempt: jest.fn(async (input: any) => ({
            id: 'attempt-wompi-1',
            paymentId: input.paymentId,
            provider: input.provider ?? PaymentProvider.WOMPI,
            merchantReference: input.merchantReference,
            status: PaymentAttemptStatus.CREATING,
            expiresAt: input.expiresAt,
            environment: input.environment,
          })),
        };
        const outboxMock = {
          enqueue: jest.fn(),
          processPendingEvents: jest.fn().mockResolvedValue(undefined),
        };
        const eventsPublisherMock = {
          publishOrderStatusChanged: jest.fn(),
        };

        const wompiService = new OrdersService(
          mockOrderRepo,
          mockUserRepo,
          mockGuestCustomerRepo,
          mockBranchRepo,
          mockProductRepo,
          mockVariantConfigRepo,
          mockIdempotencyRepo,
          eventsPublisherMock as any,
          undefined,
          undefined,
          undefined,
          outboxMock as any,
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          policy,
          attemptRepoMock as any,
          wompiConfig,
        );

        return {
          wompiService,
          attemptRepoMock,
          outboxMock,
          eventsPublisherMock,
        };
      };

      it('crea atómicamente Order (NEW), Payment (WOMPI/PENDING), reservas activas y PaymentAttempt (CREATING) sin descuento físico, Kardex, métricas ni vaciado de carrito, cerrando tx antes de HTTP', async () => {
        const {
          wompiService,
          attemptRepoMock,
          outboxMock,
          eventsPublisherMock,
        } = createWompiTestService();
        mockIdempotencyRepo.findOne.mockResolvedValue(null);

        const customerEntity = {
          id: 'cust-wompi-1',
          email: 'cliente@iris.sv',
          fullName: 'Lucía Morales',
          phone: '+50371234567',
          isActive: true,
          totalOrders: 2,
          totalSpent: '50.00',
        };
        mockUserRepo.findOne.mockResolvedValue(customerEntity);

        const cartEntity = {
          id: 'cart-wompi-1',
          customerId: 'cust-wompi-1',
          status: CartStatus.ACTIVE,
          items: [
            {
              variantId: 'var-wompi-1',
              quantity: 2,
              product: { id: 'prod-wompi-1' },
              variantConfig: {
                inventoryDetail: {
                  id: 'detail-wompi-1',
                  sku: 'SKU-WOMPI-1',
                  size: 'M',
                  color: 'Dorado',
                },
              },
            },
          ],
        };

        const inventoryRecord = {
          id: 'inv-wompi-1',
          stock: 10,
          reserved: 0,
        };
        const inventoryDetailRecord = {
          id: 'detail-wompi-1',
          inventoryId: 'inv-wompi-1',
          sku: 'SKU-WOMPI-1',
          size: 'M',
          color: 'Dorado',
          stock: 10,
          unitCost: 8.0,
        };
        const productRecord = {
          id: 'prod-wompi-1',
          commercialName: 'Collar Dorado',
          status: ProductStatus.ACTIVE,
          isActive: true,
          isPublished: true,
          deletedAt: null,
          salePrice: 25.0,
          discount: 0,
          inventory: inventoryRecord,
        };

        const savedEntities: Array<{ cls: any; entity: any }> = [];
        const deletedEntities: any[] = [];
        let txCommitted = false;

        mockOrderRepo.manager.transaction.mockImplementationOnce(
          async (cb: any) => {
            const tx: any = {
              createQueryBuilder: jest.fn().mockImplementation((cls?: any) => ({
                insert: jest.fn().mockReturnThis(),
                into: jest.fn().mockReturnThis(),
                values: jest.fn().mockReturnThis(),
                execute: jest.fn().mockResolvedValue({ affected: 1 }),
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest
                  .fn()
                  .mockResolvedValue(
                    cls === Inventory ? inventoryRecord : inventoryDetailRecord,
                  ),
                getMany: jest.fn().mockResolvedValue([]),
              })),
              findOne: jest.fn().mockImplementation(async (cls: any) => {
                if (cls === Cart) return cartEntity;
                if (cls === Customer) return customerEntity;
                if (cls === ProductVariantConfig) {
                  return {
                    id: 'var-wompi-1',
                    productId: 'prod-wompi-1',
                    inventoryDetailId: 'detail-wompi-1',
                    product: productRecord,
                    inventoryDetail: inventoryDetailRecord,
                  };
                }
                return null;
              }),
              create: jest.fn().mockImplementation((_cls: any, data: any) => ({
                ...data,
              })),
              save: jest
                .fn()
                .mockImplementation(async (cls: any, entity: any) => {
                  const persisted = {
                    id:
                      entity.id ||
                      (cls === Order
                        ? 'ord-wompi-1'
                        : cls === Payment
                          ? 'pay-wompi-1'
                          : 'ent-1'),
                    ...entity,
                  };
                  savedEntities.push({ cls, entity: persisted });
                  return persisted;
                }),
              update: jest.fn().mockResolvedValue({ affected: 1 }),
              delete: jest.fn().mockImplementation(async (cls: any) => {
                deletedEntities.push(cls);
                return { affected: 1 };
              }),
            };
            const out = await cb(tx);
            txCommitted = true;
            return out;
          },
        );

        const result = await wompiService.checkout(
          {
            source: CheckoutSource.CART,
            contact: {
              fullName: 'Lucía Morales',
              email: 'cliente@iris.sv',
              phone: '+50371234567',
            },
            delivery: {
              deliveryType: DeliveryType.HOME_DELIVERY,
              departmentId: '06',
              districtId: '0614',
              city: 'San Salvador',
              addressLine: 'Colonia Escalón #45',
            },
            paymentMethod: PaymentMethod.WOMPI,
          },
          'cust-wompi-1',
          validKey,
        );

        expect(txCommitted).toBe(true);
        expect(result.success).toBe(true);
        expect(result.data.status).toBe(OrderStatus.NEW);
        expect(result.data.paymentMethod).toBe(PaymentMethod.WOMPI);
        expect(result.data.paymentStatus).toBe(PaymentStatus.PENDING);
        expect(result.data.paymentAttemptId).toBe('attempt-wompi-1');
        expect(result.data.paymentAttemptStatus).toBe(
          PaymentAttemptStatus.CREATING,
        );
        expect(result.data.merchantReference).toContain('IRIS-');
        expect(result.data.currency).toBe('USD');

        expect(attemptRepoMock.createAttempt).toHaveBeenCalledTimes(1);
        expect(attemptRepoMock.createAttempt).toHaveBeenCalledWith(
          expect.objectContaining({
            paymentId: 'pay-wompi-1',
            provider: PaymentProvider.WOMPI,
            environment: PaymentAttemptEnvironment.TEST,
          }),
          expect.any(Object),
        );

        expect(inventoryDetailRecord.stock).toBe(10);
        expect(
          savedEntities.filter((e) => e.cls === InventoryMovement),
        ).toHaveLength(0);
        expect(
          savedEntities.filter((e) => e.cls === InventoryReservation),
        ).toHaveLength(1);
        expect(deletedEntities).not.toContain(CartItem);
        expect(customerEntity.totalOrders).toBe(2);
        expect(customerEntity.totalSpent).toBe('50.00');
        expect(outboxMock.enqueue).not.toHaveBeenCalled();
        expect(
          eventsPublisherMock.publishOrderStatusChanged,
        ).not.toHaveBeenCalled();
      });

      it('hace rollback completo ante stock insuficiente o fallo inesperado de BD sin exponer SQL crudo', async () => {
        const { wompiService, attemptRepoMock } = createWompiTestService();
        mockIdempotencyRepo.findOne.mockResolvedValue(null);

        mockOrderRepo.manager.transaction.mockImplementationOnce(
          async (cb: any) => {
            const tx: any = {
              createQueryBuilder: jest.fn().mockImplementation((cls?: any) => ({
                insert: jest.fn().mockReturnThis(),
                into: jest.fn().mockReturnThis(),
                values: jest.fn().mockReturnThis(),
                execute: jest.fn().mockResolvedValue({ affected: 1 }),
                setLock: jest.fn().mockReturnThis(),
                where: jest.fn().mockReturnThis(),
                andWhere: jest.fn().mockReturnThis(),
                getOne: jest.fn().mockResolvedValue(
                  cls === Inventory
                    ? { id: 'inv-1', stock: 1, reserved: 0 }
                    : {
                        id: 'detail-1',
                        inventoryId: 'inv-1',
                        sku: 'SKU-LOW',
                        stock: 1,
                        unitCost: 5,
                      },
                ),
                getMany: jest.fn().mockResolvedValue([]),
              })),
              findOne: jest.fn().mockImplementation(async (cls: any) => {
                if (cls === ProductVariantConfig) {
                  return {
                    id: 'var-1',
                    productId: 'prod-1',
                    inventoryDetailId: 'detail-1',
                    product: {
                      id: 'prod-1',
                      commercialName: 'Aretes',
                      status: ProductStatus.ACTIVE,
                      isActive: true,
                      isPublished: true,
                      deletedAt: null,
                      salePrice: 15,
                      inventory: { id: 'inv-1' },
                    },
                    inventoryDetail: {
                      id: 'detail-1',
                      inventoryId: 'inv-1',
                      sku: 'SKU-LOW',
                      stock: 1,
                      unitCost: 5,
                    },
                  };
                }
                return null;
              }),
              create: jest.fn((_c: any, d: any) => d),
              save: jest.fn(),
            };
            return cb(tx);
          },
        );

        await expect(
          wompiService.checkout(
            {
              source: CheckoutSource.BUY_NOW,
              items: [{ variantId: 'var-1', quantity: 5 }],
              contact: {
                fullName: 'Lucía Morales',
                email: 'cliente@iris.sv',
                phone: '+50371234567',
              },
              delivery: {
                deliveryType: DeliveryType.HOME_DELIVERY,
                departmentId: '06',
                districtId: '0614',
                city: 'San Salvador',
                addressLine: 'Colonia Escalón #45',
              },
              paymentMethod: PaymentMethod.WOMPI,
            },
            undefined,
            validKey,
          ),
        ).rejects.toThrow(ConflictException);
        expect(attemptRepoMock.createAttempt).not.toHaveBeenCalled();

        mockOrderRepo.manager.transaction.mockRejectedValueOnce(
          new Error('FATAL: INSERT INTO "orders" violated relation constraint'),
        );

        try {
          await wompiService.checkout(
            {
              source: CheckoutSource.BUY_NOW,
              items: [{ variantId: 'var-1', quantity: 1 }],
              contact: {
                fullName: 'Lucía Morales',
                email: 'cliente@iris.sv',
                phone: '+50371234567',
              },
              delivery: {
                deliveryType: DeliveryType.HOME_DELIVERY,
                departmentId: '06',
                districtId: '0614',
                city: 'San Salvador',
                addressLine: 'Colonia Escalón #45',
              },
              paymentMethod: PaymentMethod.WOMPI,
            },
            undefined,
            validKey,
          );
          fail('Debió normalizar el error de persistencia');
        } catch (err: any) {
          const body = err.getResponse();
          expect(body.code).toBe('CHECKOUT_PERSISTENCE_ERROR');
          expect(JSON.stringify(body)).not.toContain('INSERT INTO');
        }
      });
    });
  });
});
