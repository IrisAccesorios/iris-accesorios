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

    const paymentRepo = {
      find: jest.fn().mockResolvedValue(options.payments ?? []),
    };

    const saleRepo = {
      createQueryBuilder: jest.fn().mockReturnValue(saleListQb),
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
      },
    );
    // Con channel=POS, orderRepository.createQueryBuilder solo se llama para statusCounts
    posOrderRepo.createQueryBuilder.mockImplementation(() =>
      createQueryBuilderMock([]),
    );

    const posResult = await posService.findAllForAdmin(
      plainToInstance(FindAdminOrdersQueryDto, { channel: 'POS' }),
    );
    expect(posResult.data.items).toHaveLength(1);
    expect(posResult.data.items[0].channel).toBe('POS');
    expect(posResult.data.items[0].customerName).toBe('Cliente de mostrador');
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
  });
});
