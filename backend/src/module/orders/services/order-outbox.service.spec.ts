import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { OrderOutboxService } from './order-outbox.service';
import { OrderOutbox } from '../entities/order-outbox.entity';
import { OrderOutboxStatus } from '../enums/order-outbox-status.enum';
import { OrderEventsPublisherService } from './order-events-publisher.service';
import { ORDER_STATUS_CHANGED } from '../constants/order-events.constants';
import { OrderStatus } from '../enums/order-status.enum';

describe('OrderOutboxService', () => {
  let service: OrderOutboxService;
  let mockOutboxRepo: any;
  let mockEventsPublisher: any;

  const mockOutboxId = 'outbox-uuid-1111-2222';
  const mockOrderId = 'order-uuid-3333-4444';
  const mockCorrelationId = 'corr-uuid-5555-6666';

  const baseOutboxRecord: Partial<OrderOutbox> = {
    id: mockOutboxId,
    aggregateType: 'ORDER',
    aggregateId: mockOrderId,
    eventType: ORDER_STATUS_CHANGED,
    payloadVersion: 1,
    payload: {
      orderId: mockOrderId,
      orderNumber: 'A7K29P4Q',
      customerId: 'cust-1',
      previousStatus: OrderStatus.NEW,
      newStatus: OrderStatus.PENDING,
      changedById: 'admin-1',
      changedAt: new Date().toISOString(),
    },
    correlationId: mockCorrelationId,
    status: OrderOutboxStatus.PENDING,
    retryCount: 0,
    maxRetries: 3,
    nextRetryAt: null,
    errorMessage: null,
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockOutboxRepo = {
      create: jest.fn((entity) => ({ ...entity })),
      save: jest.fn(async (entity) => ({
        ...entity,
        id: entity.id || mockOutboxId,
      })),
      findOne: jest.fn(),
      find: jest.fn(),
      findAndCount: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    mockEventsPublisher = {
      publishOrderStatusChanged: jest.fn().mockReturnValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderOutboxService,
        { provide: getRepositoryToken(OrderOutbox), useValue: mockOutboxRepo },
        { provide: OrderEventsPublisherService, useValue: mockEventsPublisher },
      ],
    }).compile();

    service = module.get<OrderOutboxService>(OrderOutboxService);
  });

  describe('enqueue', () => {
    it('debe registrar atomicamente un evento en outbox con estado PENDING y correlationId', async () => {
      const mockTx: any = {
        create: jest.fn((_cls, data) => ({ ...data, id: mockOutboxId })),
        save: jest.fn(async (_cls, data) => ({ ...data })),
      };

      const result = await service.enqueue(mockTx, {
        aggregateId: mockOrderId,
        eventType: ORDER_STATUS_CHANGED,
        correlationId: mockCorrelationId,
        payloadVersion: 1,
        payload: { orderNumber: 'A7K29P4Q', status: OrderStatus.PENDING },
      });

      expect(mockTx.create).toHaveBeenCalledWith(
        OrderOutbox,
        expect.objectContaining({
          aggregateType: 'ORDER',
          aggregateId: mockOrderId,
          eventType: ORDER_STATUS_CHANGED,
          status: OrderOutboxStatus.PENDING,
          correlationId: mockCorrelationId,
          payloadVersion: 1,
          retryCount: 0,
        }),
      );
      expect(mockTx.save).toHaveBeenCalled();
      expect(result.id).toBe(mockOutboxId);
      expect(result.status).toBe(OrderOutboxStatus.PENDING);
    });
  });

  describe('publishEvent', () => {
    it('debe publicar el evento a eventsPublisher y marcarlo como PUBLISHED con publishedAt', async () => {
      const record = { ...baseOutboxRecord } as OrderOutbox;

      const success = await service.publishEvent(record);

      expect(success).toBe(true);
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: mockOrderId,
          orderNumber: 'A7K29P4Q',
          newStatus: OrderStatus.PENDING,
        }),
      );
      expect(record.status).toBe(OrderOutboxStatus.PUBLISHED);
      expect(record.publishedAt).toBeInstanceOf(Date);
      expect(record.errorMessage).toBeNull();
      expect(mockOutboxRepo.save).toHaveBeenCalledWith(record);
    });

    it('debe comportarse de forma idempotente si el evento ya fue publicado previamente', async () => {
      const record = {
        ...baseOutboxRecord,
        status: OrderOutboxStatus.PUBLISHED,
        publishedAt: new Date(),
      } as OrderOutbox;

      const success = await service.publishEvent(record);

      expect(success).toBe(true);
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).not.toHaveBeenCalled();
      expect(mockOutboxRepo.save).not.toHaveBeenCalled();
    });

    it('debe aplicar backoff exponencial ante un fallo transitorio incrementando retryCount y manteniendose en PENDING', async () => {
      const record = {
        ...baseOutboxRecord,
        retryCount: 0,
        maxRetries: 3,
      } as OrderOutbox;

      mockEventsPublisher.publishOrderStatusChanged.mockImplementationOnce(
        () => {
          throw new Error('Fallo temporal de conexion de red');
        },
      );

      const beforeTime = Date.now();
      const success = await service.publishEvent(record);

      expect(success).toBe(false);
      expect(record.status).toBe(OrderOutboxStatus.PENDING);
      expect(record.retryCount).toBe(1);
      expect(record.errorMessage).toContain(
        'Fallo temporal de conexion de red',
      );
      expect(record.nextRetryAt).toBeDefined();

      // Backoff esperado: 1000 * 2^1 = 2000ms
      const retryTime = record.nextRetryAt!.getTime();
      expect(retryTime).toBeGreaterThanOrEqual(beforeTime + 1900);
      expect(mockOutboxRepo.save).toHaveBeenCalledWith(record);
    });

    it('debe transicionar a FAILED cuando se agotan los reintentos maximos (Dead Letter)', async () => {
      const record = {
        ...baseOutboxRecord,
        retryCount: 2,
        maxRetries: 3,
      } as OrderOutbox;

      mockEventsPublisher.publishOrderStatusChanged.mockImplementationOnce(
        () => {
          throw new Error(
            'Servicio de downstream no responde de forma permanente',
          );
        },
      );

      const success = await service.publishEvent(record);

      expect(success).toBe(false);
      expect(record.status).toBe(OrderOutboxStatus.FAILED);
      expect(record.retryCount).toBe(3);
      expect(record.errorMessage).toContain('Agotó 3 reintentos máximos');
      expect(mockOutboxRepo.save).toHaveBeenCalledWith(record);
    });

    it('debe despachar a un manejador personalizado registrado', async () => {
      const customHandler = jest.fn().mockResolvedValue(true);
      service.registerHandler('CUSTOM_INTEGRATION_EVENT', customHandler);

      const customRecord = {
        ...baseOutboxRecord,
        eventType: 'CUSTOM_INTEGRATION_EVENT',
      } as OrderOutbox;

      const success = await service.publishEvent(customRecord);

      expect(success).toBe(true);
      expect(customHandler).toHaveBeenCalledWith(customRecord);
      expect(customRecord.status).toBe(OrderOutboxStatus.PUBLISHED);
    });
  });

  describe('processPendingEvents', () => {
    it('reclama eventos con FOR UPDATE SKIP LOCKED y persiste dentro de la transacción', async () => {
      const pending = { ...baseOutboxRecord } as OrderOutbox;
      let next: OrderOutbox | null = pending;
      const queryBuilder: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        setLock: jest.fn().mockReturnThis(),
        setOnLocked: jest.fn().mockReturnThis(),
        getOne: jest.fn(async () => {
          const found = next;
          next = null;
          return found;
        }),
      };
      const tx: any = {
        createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
        save: jest.fn(async (_entity, value) => value),
      };
      mockOutboxRepo.manager = {
        transaction: jest.fn(async (callback) => callback(tx)),
      };

      const result = await service.processPendingEvents(10);

      expect(result).toEqual({ processed: 1, succeeded: 1, failed: 0 });
      expect(queryBuilder.setLock).toHaveBeenCalledWith('pessimistic_write');
      expect(queryBuilder.setOnLocked).toHaveBeenCalledWith('skip_locked');
      expect(tx.save).toHaveBeenCalledWith(OrderOutbox, pending);
      expect(mockOutboxRepo.save).not.toHaveBeenCalled();
    });

    it('debe consultar eventos pendientes vencidos y procesarlos respetando el limite', async () => {
      const pendingEvent1 = { ...baseOutboxRecord, id: 'out-1' } as OrderOutbox;
      const pendingEvent2 = { ...baseOutboxRecord, id: 'out-2' } as OrderOutbox;

      const qbMock: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([pendingEvent1, pendingEvent2]),
      };
      mockOutboxRepo.createQueryBuilder.mockReturnValue(qbMock);

      const result = await service.processPendingEvents(10);

      expect(qbMock.take).toHaveBeenCalledWith(10);
      expect(result.processed).toBe(2);
      expect(result.succeeded).toBe(2);
      expect(result.failed).toBe(0);
      expect(pendingEvent1.status).toBe(OrderOutboxStatus.PUBLISHED);
      expect(pendingEvent2.status).toBe(OrderOutboxStatus.PUBLISHED);
    });
  });

  describe('replayFailedEvent', () => {
    it('debe reiniciar estado y contadores de un evento fallido y reenviarlo exitosamente', async () => {
      const failedRecord = {
        ...baseOutboxRecord,
        id: 'failed-out-1',
        status: OrderOutboxStatus.FAILED,
        retryCount: 3,
        errorMessage: 'Falla previa agotada',
      } as OrderOutbox;

      mockOutboxRepo.findOne.mockResolvedValue(failedRecord);

      const replayed = await service.replayFailedEvent('failed-out-1');

      expect(mockOutboxRepo.findOne).toHaveBeenCalledWith({
        where: { id: 'failed-out-1' },
      });
      expect(replayed.status).toBe(OrderOutboxStatus.PUBLISHED);
      expect(replayed.errorMessage).toBeNull();
      expect(mockEventsPublisher.publishOrderStatusChanged).toHaveBeenCalled();
    });

    it('debe lanzar NotFoundException si el evento fallido solicitado no existe', async () => {
      mockOutboxRepo.findOne.mockResolvedValue(null);

      await expect(
        service.replayFailedEvent('non-existent-id'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('replayAllFailedEvents', () => {
    it('debe buscar y reenviar en lote todos los eventos con estado FAILED', async () => {
      const failedEvents = [
        { ...baseOutboxRecord, id: 'f-1', status: OrderOutboxStatus.FAILED },
        { ...baseOutboxRecord, id: 'f-2', status: OrderOutboxStatus.FAILED },
      ] as OrderOutbox[];

      mockOutboxRepo.find.mockResolvedValue(failedEvents);

      const summary = await service.replayAllFailedEvents();

      expect(mockOutboxRepo.find).toHaveBeenCalledWith({
        where: { status: OrderOutboxStatus.FAILED },
      });
      expect(summary.replayedCount).toBe(2);
      expect(summary.succeeded).toBe(2);
      expect(summary.failed).toBe(0);
    });
  });

  describe('getFailedEvents', () => {
    it('debe retornar lista paginada de eventos fallidos con total', async () => {
      const items = [{ id: 'f-1' }, { id: 'f-2' }] as OrderOutbox[];
      mockOutboxRepo.findAndCount.mockResolvedValue([items, 2]);

      const result = await service.getFailedEvents(1, 10);

      expect(mockOutboxRepo.findAndCount).toHaveBeenCalledWith({
        where: { status: OrderOutboxStatus.FAILED },
        order: { updatedAt: 'DESC' },
        skip: 0,
        take: 10,
      });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(2);
      expect(result.page).toBe(1);
    });
  });

  describe('Simulacion de Recuperacion ante Caida del Sistema', () => {
    it('debe recuperar y publicar eventos huerfanos persistidos en la base de datos tras un reinicio', async () => {
      // 1. Simular transaccion de checkout que persistio orden y outbox antes del crash
      const orphanedOutboxEvent = {
        ...baseOutboxRecord,
        id: 'orphaned-event-uuid-777',
        status: OrderOutboxStatus.PENDING,
        retryCount: 0,
        nextRetryAt: null,
      } as OrderOutbox;

      // 2. Simular caida del proceso: el suscriptor en memoria nunca llego a recibir el evento
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).not.toHaveBeenCalled();

      // 3. Simular reinicio del servicio: el worker de inicio ejecuta processPendingEvents
      const qbMock: any = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([orphanedOutboxEvent]),
      };
      mockOutboxRepo.createQueryBuilder.mockReturnValue(qbMock);

      const report = await service.processPendingEvents(50);

      // 4. Verificar que el evento huerfano fue rescatado, publicado y marcado como PUBLISHED
      expect(report.processed).toBe(1);
      expect(report.succeeded).toBe(1);
      expect(orphanedOutboxEvent.status).toBe(OrderOutboxStatus.PUBLISHED);
      expect(orphanedOutboxEvent.publishedAt).toBeInstanceOf(Date);
      expect(
        mockEventsPublisher.publishOrderStatusChanged,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: mockOrderId,
          orderNumber: 'A7K29P4Q',
        }),
      );
    });
  });
});
