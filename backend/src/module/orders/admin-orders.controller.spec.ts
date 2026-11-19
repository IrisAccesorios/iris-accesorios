import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { AdminOrdersController } from './admin-orders.controller';
import { OrdersService } from './orders.service';
import { OrderOutboxService } from './services/order-outbox.service';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrderStatus } from './enums/order-status.enum';

describe('AdminOrdersController', () => {
  let controller: AdminOrdersController;
  let ordersService: any;
  let outboxService: any;

  beforeEach(async () => {
    ordersService = {
      updateStatusByOrderNumber: jest.fn(),
      getAuditHistory: jest.fn(),
      findAllForAdmin: jest.fn(),
      findOneForAdmin: jest.fn(),
    };

    outboxService = {
      getFailedEvents: jest.fn(),
      replayFailedEvent: jest.fn(),
      replayAllFailedEvents: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AdminOrdersController],
      providers: [
        { provide: OrdersService, useValue: ordersService },
        { provide: OrderOutboxService, useValue: outboxService },
      ],
    }).compile();

    controller = module.get<AdminOrdersController>(AdminOrdersController);
  });

  it('debe estar definido el controlador administrativo', () => {
    expect(controller).toBeDefined();
  });

  describe('updateStatus', () => {
    it('debe llamar a ordersService.updateStatusByOrderNumber con el orderNumber, el DTO y el ID de usuario', async () => {
      const updateDto: UpdateOrderStatusDto = {
        status: OrderStatus.READY_FOR_PICKUP,
        notes: 'Orden lista para retiro en tienda',
      };

      const req = { user: { id: 'admin-uuid-123' } };
      const mockResult = {
        id: 'order-1',
        orderNumber: 'A7K29P4Q',
        status: OrderStatus.READY_FOR_PICKUP,
      };

      ordersService.updateStatusByOrderNumber.mockResolvedValue(mockResult);

      const result = await controller.updateStatus('A7K29P4Q', updateDto, req);

      expect(ordersService.updateStatusByOrderNumber).toHaveBeenCalledWith(
        'A7K29P4Q',
        updateDto,
        'admin-uuid-123',
      );
      expect(result).toEqual(mockResult);
    });

    it('no debe exponer internals del evento (domainEvent) en la respuesta HTTP', async () => {
      const updateDto: UpdateOrderStatusDto = {
        status: OrderStatus.ON_ROUTE,
      };

      const req = { user: { id: 'admin-uuid-123' } };
      const mockResultWithEvent = {
        id: 'order-1',
        orderNumber: 'A7K29P4Q',
        status: OrderStatus.ON_ROUTE,
        domainEvent: {
          eventId: 'internal-evt-123',
          previousStatus: OrderStatus.PENDING,
          newStatus: OrderStatus.ON_ROUTE,
        },
      };

      ordersService.updateStatusByOrderNumber.mockResolvedValue({
        ...mockResultWithEvent,
      });

      const result = await controller.updateStatus('A7K29P4Q', updateDto, req);

      expect(result.domainEvent).toBeUndefined();
      expect(result.orderNumber).toBe('A7K29P4Q');
      expect(result.status).toBe(OrderStatus.ON_ROUTE);
    });
  });

  describe('getAuditHistory', () => {
    it('debe delegar la consulta a ordersService.getAuditHistory con el identificador y el usuario', async () => {
      ordersService.getAuditHistory.mockResolvedValue({
        orderNumber: 'A7K29P4Q',
        history: [],
      });

      const req = { user: { id: 'admin-1', role: 'ADMIN' } };
      const result = await controller.getAuditHistory('A7K29P4Q', req);

      expect(ordersService.getAuditHistory).toHaveBeenCalledWith(
        'A7K29P4Q',
        req.user,
      );
      expect(result.orderNumber).toBe('A7K29P4Q');
    });
  });

  describe('Outbox Operations', () => {
    it('debe retornar lista paginada de eventos fallidos llamando a outboxService.getFailedEvents', async () => {
      outboxService.getFailedEvents.mockResolvedValue({
        items: [{ id: 'out-1' }],
        total: 1,
        page: 1,
        limit: 10,
      });

      const result = await controller.getFailedOutboxEvents('1', '10');

      expect(outboxService.getFailedEvents).toHaveBeenCalledWith(1, 10);
      expect(result.total).toBe(1);
    });

    it('debe reenviar un evento outbox especifico llamando a outboxService.replayFailedEvent', async () => {
      outboxService.replayFailedEvent.mockResolvedValue({
        id: 'out-1',
        status: 'PUBLISHED',
      });

      const result = await controller.replayOutboxEvent('out-1');

      expect(outboxService.replayFailedEvent).toHaveBeenCalledWith('out-1');
      expect(result.id).toBe('out-1');
    });

    it('debe reenviar en lote todos los eventos fallidos llamando a outboxService.replayAllFailedEvents', async () => {
      outboxService.replayAllFailedEvents.mockResolvedValue({
        replayedCount: 3,
        succeeded: 3,
        failed: 0,
      });

      const result = await controller.replayAllFailedOutboxEvents();

      expect(outboxService.replayAllFailedEvents).toHaveBeenCalled();
      expect(result.replayedCount).toBe(3);
    });
  });
});
