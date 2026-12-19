import dataSource from '../src/database/data-source';
import { Customer } from '../src/module/customers/entities/customer.entity';
import { Order } from '../src/module/orders/entities/order.entity';
import { OrderStatusHistory } from '../src/module/orders/entities/order-status-history.entity';
import { DeliveryMethod } from '../src/module/orders/enums/delivery-method.enum';
import { DeliveryType } from '../src/module/orders/enums/delivery-type.enum';
import { OrderStatus } from '../src/module/orders/enums/order-status.enum';

describe('FE-07 / FE-04 / FE-08 — Validación real contra PostgreSQL', () => {
  beforeAll(async () => {
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }
  });

  afterAll(async () => {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('FE-07: order_status_history acepta changedById=null para cancelación CUSTOMER y rechaza UUID de customer inexistente en users (FK 23503)', async () => {
    const fkRows: Array<{ conname: string; def: string }> =
      await dataSource.query(
        'SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = $1::regclass AND contype = $2',
        ['order_status_history', 'f'],
      );
    expect(
      fkRows.some(
        (r) =>
          r.def.includes('FOREIGN KEY (changed_by_id)') &&
          r.def.includes('REFERENCES users(id)'),
      ),
    ).toBe(true);

    const qr = dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();

    try {
      const customerRepo = qr.manager.getRepository(Customer);
      const orderRepo = qr.manager.getRepository(Order);
      const historyRepo = qr.manager.getRepository(OrderStatusHistory);

      const suffix = Date.now().toString().slice(-8);
      const customer = await customerRepo.save(
        customerRepo.create({
          fullName: 'FE07 PG Integration Customer',
          dui: `${suffix}-0`,
          phone: '+50370008888',
          email: `fe07-pg-${suffix}@test.local`,
          passwordHash: 'hashed-test-password',
          isActive: true,
        }),
      );

      const order = await orderRepo.save(
        orderRepo.create({
          orderNumber: `PG${suffix.slice(-6)}`,
          customerId: customer.id,
          customerEmail: customer.email,
          customerName: customer.fullName,
          status: OrderStatus.NEW,
          deliveryMethod: DeliveryMethod.PICKUP,
          subtotal: 15,
          deliveryCost: 0,
          totalAmount: 15,
        }),
      );

      // 1) changedById = null debe persistir sin violar FK
      const validHistory = await historyRepo.save(
        historyRepo.create({
          order,
          statusBefore: OrderStatus.NEW,
          statusAfter: OrderStatus.CANCELLED,
          changedById: null,
          notes: 'Cancelación por cliente (FE-07 PG test)',
        }),
      );
      expect(validHistory.id).toBeDefined();
      expect(validHistory.changedById).toBeNull();
      expect(validHistory.statusAfter).toBe(OrderStatus.CANCELLED);

      // 2) Pasar customer.id en changedById debe fallar con 23503 (FK hacia users)
      await qr.query('SAVEPOINT before_invalid_fk');
      await expect(
        historyRepo.save(
          historyRepo.create({
            order,
            statusBefore: OrderStatus.NEW,
            statusAfter: OrderStatus.CANCELLED,
            changedById: customer.id,
            notes: 'Intento inválido con customer.id en changedById',
          }),
        ),
      ).rejects.toMatchObject({ driverError: { code: '23503' } });
      await qr.query('ROLLBACK TO SAVEPOINT before_invalid_fk');
    } finally {
      await qr.rollbackTransaction();
      await qr.release();
    }
  });

  it('FE-08: consulta de filtro deliveryType STORE_PICKUP/PICKUP ejecuta sin error de enum en PostgreSQL', async () => {
    const orderRepo = dataSource.getRepository(Order);
    const [rows, count] = await orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.delivery', 'delivery')
      .where(
        '(delivery.deliveryType = :deliveryType OR (delivery.id IS NULL AND order.deliveryMethod = :deliveryMethod))',
        {
          deliveryType: DeliveryType.STORE_PICKUP,
          deliveryMethod: DeliveryMethod.PICKUP,
        },
      )
      .take(5)
      .getManyAndCount();

    expect(Array.isArray(rows)).toBe(true);
    expect(typeof count).toBe('number');
  });

  it('FE-04: no existen productos DISCONTINUED o soft-deleted con inventory_id no nulo en PostgreSQL', async () => {
    const rows: Array<{ cnt: number }> = await dataSource.query(
      'SELECT COUNT(*)::int AS cnt FROM products WHERE inventory_id IS NOT NULL AND (status = $1 OR deleted_at IS NOT NULL)',
      ['DISCONTINUED'],
    );
    expect(rows[0]?.cnt).toBe(0);
  });
});
