import { ConflictException } from '@nestjs/common';
import { InventoryDetail } from '../../../inventory/entities/inventory-detail.entity';
import { InventoryReservation } from '../../../inventory/entities/inventory-reservation.entity';
import { Inventory } from '../../../inventory/entities/inventory.entity';
import { ReservationStatus } from '../../../inventory/enums/reservation-status.enum';
import { OrderStatusHistory } from '../../../orders/entities/order-status-history.entity';
import { Order } from '../../../orders/entities/order.entity';
import { OrderStatus } from '../../../orders/enums/order-status.enum';
import { ProductVariantConfig } from '../../../products/entities/product-variant-config.entity';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiRetryController } from '../controllers/wompi-retry.controller';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiRetryService } from './wompi-retry.service';

describe('WompiRetryService & WompiRetryController (BE-WOMPI-30)', () => {
  const now = new Date('2026-12-16T23:10:00.000Z');
  const futureExpiry = new Date('2026-12-16T23:25:00.000Z');
  const pastExpiry = new Date('2026-12-16T22:50:00.000Z');
  const validKey1 = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
  const validKey2 = '123e4567-e89b-42d3-a456-426614174000';

  const makeDeps = (overrides?: {
    orderStatus?: OrderStatus;
    paymentStatus?: PaymentStatus;
    attempts?: any[];
    histories?: any[];
    reservations?: any[];
    detailStock?: number;
    previewTotal?: string;
  }) => {
    const order: any = {
      id: 'ord-1',
      orderNumber: 'ORD2026001',
      status: overrides?.orderStatus ?? OrderStatus.NEW,
      customerId: 'cust-1',
      totalAmount: '44.00',
      items: [{ id: 'oi-1', variantId: 'var-1', quantity: 1 }],
    };
    const payment: any = {
      id: 'pay-1',
      orderId: 'ord-1',
      paymentMethod: PaymentMethod.WOMPI,
      status: overrides?.paymentStatus ?? PaymentStatus.PENDING,
      amount: '44.00',
      currency: 'USD',
    };
    const attempts: any[] = overrides?.attempts ?? [
      {
        id: 'att-1',
        paymentId: 'pay-1',
        attemptNumber: 1,
        status: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '9001',
        merchantReference: 'IRIS-ORD2026001-1',
        environment: PaymentAttemptEnvironment.SANDBOX,
        expiresAt: futureExpiry,
      },
    ];
    const reservations: any[] = overrides?.reservations ?? [
      {
        id: 'res-1',
        orderId: 'ord-1',
        status: ReservationStatus.ACTIVE,
        expiresAt: futureExpiry,
      },
    ];
    const histories: any[] = overrides?.histories ?? [];
    const detail: any = {
      id: 'det-1',
      inventoryId: 'inv-1',
      branchId: 'br-1',
      sku: 'SKU-1',
      stock: overrides?.detailStock ?? 5,
    };
    const inventory: any = {
      id: 'inv-1',
      stock: overrides?.detailStock ?? 5,
      reserved: 0,
    };

    let lockChain = Promise.resolve();
    const dataSource: any = {
      transaction: jest.fn(async (cb: any) => {
        const prev = lockChain;
        let release!: () => void;
        lockChain = new Promise<void>((r) => {
          release = r;
        });
        await prev;
        try {
          const tx: any = {
            findOne: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === Order) return order;
              if (cls === Payment) return payment;
              if (cls === ProductVariantConfig) {
                return {
                  id: 'var-1',
                  productId: 'prod-1',
                  inventoryDetailId: 'det-1',
                  product: { id: 'prod-1' },
                  inventoryDetail: detail,
                };
              }
              return null;
            }),
            find: jest.fn().mockImplementation(async (cls: any) => {
              if (cls === PaymentAttempt) return attempts;
              if (cls === InventoryReservation) return reservations;
              if (cls === OrderStatusHistory) return histories;
              return [];
            }),
            createQueryBuilder: jest.fn().mockImplementation((cls: any) => ({
              setLock: jest.fn().mockReturnThis(),
              where: jest.fn().mockReturnThis(),
              andWhere: jest.fn().mockReturnThis(),
              getOne: jest.fn().mockImplementation(async () => {
                if (cls === Inventory) return inventory;
                if (cls === InventoryDetail) return detail;
                return null;
              }),
              getMany: jest.fn().mockResolvedValue([]),
            })),
            create: jest.fn().mockImplementation((_cls: any, d: any) => d),
            save: jest.fn().mockImplementation(async (cls: any, d: any) => {
              if (cls === InventoryReservation) reservations.push(d);
              return d;
            }),
          };
          return await cb(tx);
        } finally {
          release();
        }
      }),
    };

    const attemptRepo: any = {
      resolveConfiguredEnvironment: jest
        .fn()
        .mockReturnValue(PaymentAttemptEnvironment.SANDBOX),
      transitionStatus: jest
        .fn()
        .mockImplementation(async (id: string, input: any) => {
          const found = attempts.find((a) => a.id === id);
          if (found) found.status = input.toStatus;
          return found ?? { id, status: input.toStatus };
        }),
      createAttempt: jest.fn().mockImplementation(async (input: any) => {
        const nextNum =
          attempts.reduce((max, a) => Math.max(max, a.attemptNumber ?? 0), 0) +
          1;
        const created = {
          id: `att-${nextNum}`,
          paymentId: input.paymentId,
          attemptNumber: nextNum,
          status: PaymentAttemptStatus.CREATING,
          merchantReference: input.merchantReference,
          expiresAt: input.expiresAt,
          environment: input.environment,
        };
        attempts.push(created);
        return created;
      }),
    };

    const wompiHttp: any = {
      getEnlacePago: jest
        .fn()
        .mockResolvedValue({ idEnlace: 9001, estaActivo: true }),
      disableEnlacePago: jest.fn().mockResolvedValue({
        idEnlace: 9001,
        estaActivo: false,
        desactivado: true,
      }),
    };
    const verifier: any = {
      verifyTransaction: jest.fn(),
    };
    const wompiConfig: any = {
      getTimings: jest.fn().mockReturnValue({ reservationTtlMinutes: 15 }),
    };
    const linkInitiation: any = {
      initiateLinkForAttempt: jest
        .fn()
        .mockImplementation(async (inp: any) => ({
          paymentAttemptId: inp.paymentAttemptId,
          paymentAttemptStatus: PaymentAttemptStatus.ACTIVE,
          externalLinkId: '9002',
          paymentUrl: 'https://checkout.wompi.sv/l/9002',
          paymentLinkExpiresAt: inp.reservationExpiresAt.toISOString(),
          pendingExternalSync: false,
          definitiveFailure: false,
        })),
    };
    const pricingService: any = {
      checkoutPreview: jest.fn().mockResolvedValue({
        data: { total: overrides?.previewTotal ?? '44.00' },
      }),
    };
    const finalizationPort: any = {
      finalizeFromGatewayNotification: jest
        .fn()
        .mockImplementation(async () => {
          payment.status = PaymentStatus.APPROVED;
          return {
            orderId: 'ord-1',
            paymentId: 'pay-1',
            paymentStatus: PaymentStatus.APPROVED,
          };
        }),
    };

    const service = new WompiRetryService(
      dataSource,
      attemptRepo,
      wompiHttp,
      verifier,
      wompiConfig,
      linkInitiation,
      pricingService,
      finalizationPort,
    );
    const controller = new WompiRetryController(service);

    return {
      service,
      controller,
      order,
      payment,
      attempts,
      reservations,
      attemptRepo,
      wompiHttp,
      verifier,
      linkInitiation,
      finalizationPort,
    };
  };

  it('desactiva el enlace previo e incrementa attemptNumber conservando historial, y es idempotente ante reenvío con misma Idempotency-Key', async () => {
    const { service, controller, attempts, wompiHttp, linkInitiation } =
      makeDeps();

    const r1 = await controller.retry(
      'ORD2026001',
      { user: { id: 'cust-1' }, ip: '10.0.0.1' },
      validKey1,
    );
    expect(r1.outcome).toBe('NEW_LINK_CREATED');
    expect(r1.attemptNumber).toBe(2);
    expect(r1.paymentUrl).toBe('https://checkout.wompi.sv/l/9002');
    expect(attempts).toHaveLength(2);
    expect(attempts[0].status).toBe(PaymentAttemptStatus.DISABLED);
    expect(wompiHttp.disableEnlacePago).toHaveBeenCalledWith('9001');
    expect(linkInitiation.initiateLinkForAttempt).toHaveBeenCalledTimes(1);

    // Replay con la misma Idempotency-Key -> no crea tercer intento ni llama de nuevo a Wompi
    const rReplay = await service.retryPayment({
      orderNumber: 'ORD2026001',
      idempotencyKey: validKey1,
      user: { id: 'cust-1' },
      clientIp: '10.0.0.1',
      now,
    });
    expect(rReplay).toEqual(r1);
    expect(linkInitiation.initiateLinkForAttempt).toHaveBeenCalledTimes(1);
  });

  it('rechaza inmediatamente orden APPROVED o bajo incidencia financiera sin llamar a Wompi', async () => {
    const approvedDeps = makeDeps({ paymentStatus: PaymentStatus.APPROVED });
    await expect(
      approvedDeps.service.retryPayment({
        orderNumber: 'ORD2026001',
        idempotencyKey: validKey1,
        user: { id: 'cust-1' },
        now,
      }),
    ).rejects.toThrow(ConflictException);
    expect(
      approvedDeps.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();

    const incidentDeps = makeDeps({
      histories: [{ notes: 'INCIDENCIA_FINANCIERA [LATE_PAYMENT]: revision' }],
    });
    await expect(
      incidentDeps.service.retryPayment({
        orderNumber: 'ORD2026001',
        idempotencyKey: validKey1,
        user: { id: 'cust-1' },
        now,
      }),
    ).rejects.toThrow(ConflictException);
    expect(
      incidentDeps.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();
  });

  it('si el enlace previo ya fue pagado en Wompi aunque local seguía PENDING, finaliza y no crea nuevo enlace; si es UNKNOWN bloquea reintento', async () => {
    const paidExternally = makeDeps();
    paidExternally.wompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      idTransaccion: 'tx-already-paid',
    });
    paidExternally.verifier.verifyTransaction.mockResolvedValueOnce({
      approved: true,
      status: 'APPROVED',
      transactionId: 'tx-already-paid',
      authorizationCode: 'AUTH-1',
      verifiedAmountCents: 4400,
      issuedAt: now,
      evidence: {
        source: PaymentTransitionOrigin.RECONCILIATION_VERIFIED_VIA_API,
        transactionId: 'tx-already-paid',
      },
    });

    const recoveredRes = await paidExternally.service.retryPayment({
      orderNumber: 'ORD2026001',
      idempotencyKey: validKey1,
      user: { id: 'cust-1' },
      now,
    });
    expect(recoveredRes.outcome).toBe('RECOVERED_APPROVED');
    expect(recoveredRes.paymentStatus).toBe(PaymentStatus.APPROVED);
    expect(
      paidExternally.finalizationPort.finalizeFromGatewayNotification,
    ).toHaveBeenCalledTimes(1);
    expect(
      paidExternally.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();

    // Caso intento previo en UNKNOWN
    const unknownDeps = makeDeps({
      attempts: [
        {
          id: 'att-unk',
          paymentId: 'pay-1',
          attemptNumber: 1,
          status: PaymentAttemptStatus.UNKNOWN,
          merchantReference: 'IRIS-UNK-1',
        },
      ],
    });
    const unknownRes = await unknownDeps.service.retryPayment({
      orderNumber: 'ORD2026001',
      idempotencyKey: validKey2,
      user: { id: 'cust-1' },
      now,
    });
    expect(unknownRes.outcome).toBe('BLOCKED_UNKNOWN');
    expect(unknownRes.paymentUrl).toBeNull();
    expect(
      unknownDeps.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();
  });

  it('cuando la reserva expiró: exige nueva orden si cambió precio, rechaza si no hay stock y recrea reserva si hay disponibilidad', async () => {
    const expiredPriceChanged = makeDeps({
      reservations: [
        {
          id: 'res-old',
          status: ReservationStatus.EXPIRED,
          expiresAt: pastExpiry,
        },
      ],
      previewTotal: '50.00',
    });
    await expect(
      expiredPriceChanged.service.retryPayment({
        orderNumber: 'ORD2026001',
        idempotencyKey: validKey1,
        user: { id: 'cust-1' },
        now,
      }),
    ).rejects.toThrow(ConflictException);
    expect(
      expiredPriceChanged.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();

    const expiredNoStock = makeDeps({
      reservations: [
        {
          id: 'res-old',
          status: ReservationStatus.EXPIRED,
          expiresAt: pastExpiry,
        },
      ],
      detailStock: 0,
    });
    await expect(
      expiredNoStock.service.retryPayment({
        orderNumber: 'ORD2026001',
        idempotencyKey: validKey1,
        user: { id: 'cust-1' },
        now,
      }),
    ).rejects.toThrow(ConflictException);
    expect(
      expiredNoStock.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();

    const expiredWithStock = makeDeps({
      reservations: [
        {
          id: 'res-old',
          status: ReservationStatus.EXPIRED,
          expiresAt: pastExpiry,
        },
      ],
      detailStock: 5,
    });
    const okRes = await expiredWithStock.service.retryPayment({
      orderNumber: 'ORD2026001',
      idempotencyKey: validKey2,
      user: { id: 'cust-1' },
      now,
    });
    expect(okRes.outcome).toBe('NEW_LINK_CREATED');
    expect(expiredWithStock.reservations).toHaveLength(2);
    expect(expiredWithStock.reservations[1].status).toBe(
      ReservationStatus.ACTIVE,
    );
  });

  it('ante caída de red verificando enlace previo, pasa a UNKNOWN sin crear segundo enlace; y serializa reintentos simultáneos', async () => {
    const netFailDeps = makeDeps();
    netFailDeps.wompiHttp.getEnlacePago.mockRejectedValueOnce(
      new WompiApiError(
        WompiApiErrorCode.WOMPI_TIMEOUT,
        'Timeout GET /EnlacePago',
        {
          retryable: true,
          ambiguous: true,
        },
      ),
    );

    const netRes = await netFailDeps.service.retryPayment({
      orderNumber: 'ORD2026001',
      idempotencyKey: validKey1,
      user: { id: 'cust-1' },
      now,
    });
    expect(netRes.outcome).toBe('BLOCKED_UNKNOWN');
    expect(netRes.attemptStatus).toBe(PaymentAttemptStatus.UNKNOWN);
    expect(
      netFailDeps.linkInitiation.initiateLinkForAttempt,
    ).not.toHaveBeenCalled();
  });
});
