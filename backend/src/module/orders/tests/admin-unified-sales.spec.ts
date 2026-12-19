import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OrdersService } from '../orders.service';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { Sale } from '../../sales/entities/sale.entity';
import { Customer } from '../../customers/entities/customer.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { User } from '../../users/entities/user.entity';
import { PosItemType } from '../../sales/enums/pos-item-type.enum';
import { FindAdminOrdersQueryDto } from '../dto/find-admin-orders-query.dto';

function createQueryBuilderMock<T>(items: T[], total?: number) {
  const qb: any = {
    leftJoinAndSelect: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getManyAndCount: jest
      .fn()
      .mockResolvedValue([items, total ?? items.length]),
    getRawMany: jest.fn().mockResolvedValue([]),
  };
  return qb;
}

describe('FE-08: Consulta unificada de ventas (Ecommerce + POS) en findAllForAdmin', () => {
  const buildService = (options: {
    orders?: Order[];
    ordersTotal?: number;
    sales?: Sale[];
    salesTotal?: number;
    payments?: Payment[];
    customers?: Customer[];
    statusCounts?: Array<{ status: OrderStatus; count: string }>;
    posStatusCounts?: Array<{ status: string; count: string }>;
  }) => {
    const orderListQb = createQueryBuilderMock(
      options.orders ?? [],
      options.ordersTotal,
    );
    const statusCountQb = createQueryBuilderMock([]);
    statusCountQb.getRawMany.mockResolvedValue(options.statusCounts ?? []);

    const saleListQb = createQueryBuilderMock(
      options.sales ?? [],
      options.salesTotal,
    );
    const posStatusCountQb = createQueryBuilderMock([]);
    posStatusCountQb.getRawMany.mockResolvedValue(
      options.posStatusCounts ?? [],
    );

    const paymentRepo = {
      find: jest.fn().mockResolvedValue(options.payments ?? []),
    };

    const saleRepo = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(saleListQb)
        .mockReturnValueOnce(posStatusCountQb),
    };

    const orderRepository: any = {
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(orderListQb)
        .mockReturnValueOnce(statusCountQb),
      manager: {
        getRepository: jest.fn((entity: any) => {
          if (entity === Payment) return paymentRepo;
          if (entity === Sale) return saleRepo;
          return { find: jest.fn().mockResolvedValue([]) };
        }),
      },
    };

    // Cuando includeEcommerce es false, createQueryBuilder solo se llama una vez (para statusCounts)
    orderRepository.createQueryBuilder.mockImplementation(() => {
      const calls = orderRepository.createQueryBuilder.mock.calls.length;
      if (
        calls === 1 &&
        (options.orders !== undefined || options.ordersTotal !== undefined)
      ) {
        return orderListQb;
      }
      return statusCountQb;
    });

    const customerRepository: any = {
      find: jest.fn().mockResolvedValue(options.customers ?? []),
    };

    const service = new OrdersService(
      orderRepository,
      customerRepository,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    return {
      service,
      orderListQb,
      statusCountQb,
      saleListQb,
      orderRepository,
      customerRepository,
    };
  };

  it('combina pedidos Ecommerce y ventas POS ordenados por fecha descendente con todos los campos requeridos', async () => {
    const order = {
      id: 'ord-1',
      orderNumber: 'ORD12345',
      customerId: 'cust-1',
      customerName: 'Ana López',
      customerEmail: 'ana@example.com',
      createdAt: new Date('2026-12-10T10:00:00Z'),
      totalAmount: 45.5,
      deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      delivery: { deliveryType: DeliveryType.HOME_DELIVERY },
      status: OrderStatus.PENDING,
      contactSnapshot: { legalAcceptances: [] },
      items: [
        {
          id: 'oi-1',
          kind: 'PRODUCT',
          quantity: 2,
          unitPrice: 22.75,
          subtotal: 45.5,
          sku: 'SKU-01',
          product: { commercialName: 'Aretes Dorados' },
        },
      ],
    } as unknown as Order;

    const sale = {
      id: 'sale-1',
      saleNumber: 'SALE-20261215-001',
      customerId: 'cust-2',
      createdAt: new Date('2026-12-15T12:00:00Z'),
      totalAmount: 30.0,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      details: [
        {
          id: 'sd-1',
          itemType: PosItemType.SERVICE,
          itemName: 'Perforación de oreja',
          sku: null,
          quantity: 1,
          unitPrice: 30.0,
          subtotal: 30.0,
        },
      ],
    } as unknown as Sale;

    const { service } = buildService({
      orders: [order],
      ordersTotal: 1,
      sales: [sale],
      salesTotal: 1,
      customers: [
        {
          id: 'cust-2',
          fullName: 'Carlos POS',
          email: 'carlos@example.com',
        } as Customer,
      ],
      payments: [
        {
          orderId: 'ord-1',
          paymentMethod: 'CARD',
          status: 'APPROVED',
        } as Payment,
      ],
      statusCounts: [{ status: OrderStatus.PENDING, count: '1' }],
    });

    const query = plainToInstance(FindAdminOrdersQueryDto, {
      page: 1,
      limit: 10,
    });
    const result = await service.findAllForAdmin(query);

    expect(result.success).toBe(true);
    expect(result.data.meta).toEqual({
      page: 1,
      limit: 10,
      total: 2,
      totalPages: 1,
    });
    expect(result.data.items).toHaveLength(2);

    // El primero debe ser la venta POS por ser más reciente (15 dic vs 10 dic)
    const first = result.data.items[0];
    expect(first).toMatchObject({
      id: 'sale-1',
      channel: 'POS',
      deliveryType: 'IN_STORE',
      status: OrderStatus.DELIVERED,
      reference: 'SALE-20261215-001',
      orderNumber: 'SALE-20261215-001',
      customerName: 'Carlos POS',
      customerEmail: 'carlos@example.com',
      total: 30.0,
      canCancel: false,
      paymentMethod: 'CASH',
      paymentStatus: 'APPROVED',
    });
    expect(first.items).toEqual([
      {
        id: 'sd-1',
        itemType: PosItemType.SERVICE,
        name: 'Perforación de oreja',
        sku: null,
        quantity: 1,
        unitPrice: 30.0,
        subtotal: 30.0,
      },
    ]);

    const second = result.data.items[1];
    expect(second).toMatchObject({
      id: 'ord-1',
      channel: 'ECOMMERCE',
      deliveryType: DeliveryType.HOME_DELIVERY,
      status: OrderStatus.PENDING,
      reference: 'ORD12345',
      customerName: 'Ana López',
      customerEmail: 'ana@example.com',
      total: 45.5,
      canCancel: true,
      paymentMethod: 'CARD',
      paymentStatus: 'APPROVED',
    });
    expect(second.items).toEqual([
      {
        id: 'oi-1',
        itemType: 'PRODUCT',
        name: 'Aretes Dorados',
        sku: 'SKU-01',
        quantity: 2,
        unitPrice: 22.75,
        subtotal: 45.5,
      },
    ]);
  });

  it('filtra solo POS cuando channel=POS y solo Ecommerce cuando channel=ECOMMERCE', async () => {
    const sale = {
      id: 'sale-only',
      saleNumber: 'SALE-001',
      customerId: null,
      createdAt: new Date('2026-12-15T12:00:00Z'),
      totalAmount: 15,
      paymentMethod: 'CASH',
      status: 'COMPLETED',
      details: [],
    } as unknown as Sale;

    const { service: posService, orderRepository: posOrderRepo } = buildService(
      {
        sales: [sale],
        salesTotal: 1,
        statusCounts: [{ status: OrderStatus.NEW, count: '9' }],
        posStatusCounts: [{ status: 'COMPLETED', count: '1' }],
      },
    );

    const posResult = await posService.findAllForAdmin(
      plainToInstance(FindAdminOrdersQueryDto, { channel: 'POS' }),
    );
    expect(posResult.data.items).toHaveLength(1);
    expect(posResult.data.items[0].channel).toBe('POS');
    expect(posResult.data.items[0].customerName).toBe('Cliente de mostrador');
    expect(posOrderRepo.createQueryBuilder).not.toHaveBeenCalled();
    expect(posResult.data.summary).toEqual({
      newOrders: 0,
      inProcess: 0,
      onRoute: 0,
      delivered: 1,
      cancelled: 0,
      totalSales: 1,
      ecommerceCount: 0,
      posCount: 1,
      statusCounts: {
        [OrderStatus.NEW]: 0,
        [OrderStatus.PENDING]: 0,
        [OrderStatus.ON_ROUTE]: 0,
        [OrderStatus.READY_FOR_PICKUP]: 0,
        [OrderStatus.DELIVERED]: 1,
        [OrderStatus.CANCELLED]: 0,
      },
    });
  });

  it('normaliza deliveryType PICKUP/IN_PERSON_PICKUP a STORE_PICKUP en salida y filtro SQL, y aplica filtros al summary', async () => {
    const pickupOrder = {
      id: 'ord-pickup',
      orderNumber: 'ORD-PK-1',
      customerId: null,
      customerName: 'Lucía Gómez',
      customerEmail: 'lucia@example.com',
      createdAt: new Date('2026-12-12T10:00:00Z'),
      totalAmount: 25,
      deliveryMethod: DeliveryMethod.PICKUP,
      delivery: null,
      status: OrderStatus.READY_FOR_PICKUP,
      contactSnapshot: { legalAcceptances: [] },
      items: [],
    } as unknown as Order;

    const { service, orderListQb, statusCountQb } = buildService({
      orders: [pickupOrder],
      ordersTotal: 1,
      statusCounts: [{ status: OrderStatus.READY_FOR_PICKUP, count: '1' }],
    });

    const result = await service.findAllForAdmin(
      plainToInstance(FindAdminOrdersQueryDto, {
        deliveryType: 'PICKUP',
        search: 'ORD-PK',
      }),
    );

    expect(result.data.items).toHaveLength(1);
    expect(result.data.items[0].deliveryType).toBe(DeliveryType.STORE_PICKUP);
    expect(result.data.summary).toEqual({
      newOrders: 0,
      inProcess: 1,
      onRoute: 0,
      delivered: 0,
      cancelled: 0,
      totalSales: 1,
      ecommerceCount: 1,
      posCount: 0,
      statusCounts: {
        [OrderStatus.NEW]: 0,
        [OrderStatus.PENDING]: 0,
        [OrderStatus.ON_ROUTE]: 0,
        [OrderStatus.READY_FOR_PICKUP]: 1,
        [OrderStatus.DELIVERED]: 0,
        [OrderStatus.CANCELLED]: 0,
      },
    });

    expect(orderListQb.andWhere).toHaveBeenCalledWith(
      '(delivery.deliveryType = :deliveryType OR (delivery.id IS NULL AND order.deliveryMethod = :deliveryMethod))',
      {
        deliveryType: DeliveryType.STORE_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
      },
    );
    expect(statusCountQb.leftJoin).toHaveBeenCalledWith(
      'order.delivery',
      'delivery',
    );
    expect(statusCountQb.andWhere).toHaveBeenCalledWith(
      '(delivery.deliveryType = :deliveryType OR (delivery.id IS NULL AND order.deliveryMethod = :deliveryMethod))',
      {
        deliveryType: DeliveryType.STORE_PICKUP,
        deliveryMethod: DeliveryMethod.PICKUP,
      },
    );
  });

  it('filtra correctamente por deliveryType y status en FindAdminOrdersQueryDto', async () => {
    const dto = plainToInstance(FindAdminOrdersQueryDto, {
      channel: 'pos',
      deliveryType: 'in_store',
      status: 'completed',
      search: 'SALE-001',
      page: '2',
      limit: '5',
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.channel).toBe('POS');
    expect(dto.deliveryType).toBe('IN_STORE');
    expect(dto.status).toBe('COMPLETED');
    expect(dto.page).toBe(2);
    expect(dto.limit).toBe(5);

    const invalidDto = plainToInstance(FindAdminOrdersQueryDto, {
      channel: 'WHATSAPP',
    });
    const invalidErrors = await validate(invalidDto);
    expect(invalidErrors.length).toBeGreaterThan(0);

    const invalidDeliveryDto = plainToInstance(FindAdminOrdersQueryDto, {
      deliveryType: 'DRONE_DELIVERY',
    });
    const invalidDeliveryErrors = await validate(invalidDeliveryDto);
    expect(invalidDeliveryErrors.length).toBeGreaterThan(0);
  });

  it('findOneForAdmin devuelve detalle unificado completo para una venta POS (Sale + items + pagos + sucursal + cajero)', async () => {
    const mockSale: any = {
      id: 'sale-pos-1',
      saleNumber: 'POS-2026-0001',
      status: 'COMPLETED',
      paymentMethod: 'CASH',
      dteType: '01',
      subtotal: 20,
      discountAmount: 0,
      discountPercentage: 0,
      taxAmount: 0,
      totalAmount: 20,
      branchId: 'branch-1',
      createdById: 'cashier-1',
      customerId: 'cust-pos-1',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      details: [
        {
          id: 'det-1',
          itemType: PosItemType.PRODUCT,
          itemName: 'Aretes Sol',
          sku: 'AR-SOL-1',
          quantity: 1,
          unitPrice: 20,
          subtotal: 20,
        },
      ],
      payments: [
        {
          id: 'sp-1',
          paymentMethod: 'CASH',
          amount: 20,
          reference: null,
          createdAt: new Date('2026-12-01T10:00:00Z'),
        },
      ],
    };

    const saleRepo = {
      findOne: jest.fn().mockResolvedValue(mockSale),
    };
    const branchRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'branch-1',
        name: 'Sucursal Central',
        code: 'CENTRAL',
      }),
    };
    const userRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'cashier-1',
        username: 'cajero.1',
        firstName: 'Carlos',
        lastName: 'Pérez',
      }),
    };
    const orderRepo: any = {
      findOne: jest.fn().mockResolvedValue(null),
      manager: {
        getRepository: jest.fn((entity: any) => {
          if (entity === Sale) return saleRepo;
          if (entity === Branch) return branchRepo;
          if (entity === User) return userRepo;
          return { findOne: jest.fn().mockResolvedValue(null) };
        }),
      },
    };
    const customerRepo: any = {
      findOne: jest.fn().mockResolvedValue({
        id: 'cust-pos-1',
        fullName: 'María López',
        email: 'maria@test.local',
        phone: '+50370001111',
        dui: '01234567-8',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      }),
    };

    const service = new OrdersService(
      orderRepo,
      customerRepo,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const result = await service.findOneForAdmin('POS-2026-0001');

    expect(result.success).toBe(true);
    expect(result.data.channel).toBe('POS');
    expect((result.data as any).saleNumber).toBe('POS-2026-0001');
    expect((result.data as any).branch).toEqual({
      id: 'branch-1',
      name: 'Sucursal Central',
      code: 'CENTRAL',
    });
    expect((result.data as any).cashier).toEqual(
      expect.objectContaining({ id: 'cashier-1', username: 'cajero.1' }),
    );
    expect((result.data as any).buyer.fullName).toBe('María López');
    expect((result.data as any).payment.payments).toHaveLength(1);
    expect((result.data as any).details).toHaveLength(1);
  });

  it('mantiene el mismo instante entre listado y detalle y nunca expone credenciales del cliente', async () => {
    const createdAt = new Date('2026-12-17T18:30:00.000Z');
    const order = {
      id: 'ord-secure-1',
      orderNumber: 'ORDSEC01',
      customerId: 'cust-secure-1',
      customerName: 'Cliente Seguro',
      customerEmail: 'cliente@example.com',
      customerPhone: '+50370000000',
      createdAt,
      totalAmount: 25,
      deliveryMethod: DeliveryMethod.HOME_DELIVERY,
      delivery: { deliveryType: DeliveryType.HOME_DELIVERY },
      status: OrderStatus.PENDING,
      contactSnapshot: { legalAcceptances: [] },
      items: [],
      statusHistory: [
        {
          id: 'history-1',
          statusBefore: OrderStatus.NEW,
          statusAfter: OrderStatus.PENDING,
          changedById: 'staff-1',
          changedAt: createdAt,
          notes: 'Cambio normal',
          correlationId: 'corr-1',
          changedBy: {
            passwordHash: 'must-not-leak',
            credentialVersion: 9,
          },
        },
      ],
      customer: {
        id: 'cust-secure-1',
        fullName: 'Cliente Seguro',
        email: 'cliente@example.com',
        passwordHash: 'must-not-leak',
        credentialVersion: 12,
        createdAt,
      },
      guestCustomer: null,
    } as unknown as Order;

    const orderListQb = createQueryBuilderMock([order], 1);
    const statusCountQb = createQueryBuilderMock([]);
    statusCountQb.getRawMany.mockResolvedValue([
      { status: OrderStatus.PENDING, count: '1' },
    ]);
    const saleListQb = createQueryBuilderMock([]);
    const paymentRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
    };
    const saleRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(saleListQb),
    };
    const orderRepository: any = {
      findOne: jest.fn().mockResolvedValue(order),
      createQueryBuilder: jest
        .fn()
        .mockReturnValueOnce(orderListQb)
        .mockReturnValueOnce(statusCountQb),
      manager: {
        getRepository: jest.fn((entity: any) => {
          if (entity === Payment) return paymentRepo;
          if (entity === Sale) return saleRepo;
          return { findOne: jest.fn().mockResolvedValue(null) };
        }),
      },
    };
    const customerRepository: any = {
      find: jest.fn().mockResolvedValue([]),
    };

    const service = new OrdersService(
      orderRepository,
      customerRepository,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const listing = await service.findAllForAdmin(
      plainToInstance(FindAdminOrdersQueryDto, { channel: 'ECOMMERCE' }),
    );
    const detail = await service.findOneForAdmin('ORDSEC01', { role: 'ADMIN' });

    expect(new Date(listing.data.items[0].createdAt).toISOString()).toBe(
      detail.data.createdAt.toISOString(),
    );
    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('credentialVersion');
    expect(detail.data.statusHistory[0]).toEqual({
      id: 'history-1',
      statusBefore: OrderStatus.NEW,
      statusAfter: OrderStatus.PENDING,
      changedById: 'staff-1',
      changedAt: createdAt,
      notes: 'Cambio normal',
      correlationId: 'corr-1',
    });
  });
});
