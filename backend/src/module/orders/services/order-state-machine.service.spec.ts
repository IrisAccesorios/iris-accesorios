import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  OrderStateMachineService,
  OrderSideEffect,
} from './order-state-machine.service';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';

describe('OrderStateMachineService - Máquina de estados del pedido', () => {
  let service: OrderStateMachineService;

  beforeEach(() => {
    service = new OrderStateMachineService();
  });

  describe('1. Transiciones Canónicas Válidas por Modalidad de Entrega', () => {
    describe('Modalidad HOME_DELIVERY', () => {
      it('NEW -> PENDING: permitido para ADMIN, BODEGA y CAJERO', () => {
        const rule = service.validateTransition(
          OrderStatus.NEW,
          OrderStatus.PENDING,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        );
        expect(rule).toBeDefined();
        expect(rule.from).toBe(OrderStatus.NEW);
        expect(rule.to).toBe(OrderStatus.PENDING);
        expect(rule.sideEffects).toContain(
          OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
        );
      });

      it('NEW -> CANCELLED: permitido para CLIENTE, ADMIN, CAJERO y BODEGA', () => {
        const rule = service.validateTransition(
          OrderStatus.NEW,
          OrderStatus.CANCELLED,
          DeliveryMethod.HOME_DELIVERY,
          'CLIENTE',
        );
        expect(rule.sideEffects).toEqual(
          expect.arrayContaining([
            OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
            OrderSideEffect.CANCEL_PENDING_PAYMENT,
            OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
          ]),
        );
      });

      it('PENDING -> ON_ROUTE: despacho válido para BODEGA y ADMIN', () => {
        const rule = service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.ON_ROUTE,
          DeliveryMethod.HOME_DELIVERY,
          'BODEGA',
        );
        expect(rule.to).toBe(OrderStatus.ON_ROUTE);
        expect(rule.sideEffects).toContain(
          OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
        );
      });

      it('PENDING -> CANCELLED: cancelación en empaque permitida para CLIENTE', () => {
        const rule = service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.CANCELLED,
          DeliveryMethod.HOME_DELIVERY,
          'CLIENTE',
        );
        expect(rule.sideEffects).toContain(
          OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        );
      });

      it('ON_ROUTE -> DELIVERED: confirmación de entrega en domicilio por BODEGA', () => {
        const rule = service.validateTransition(
          OrderStatus.ON_ROUTE,
          OrderStatus.DELIVERED,
          DeliveryMethod.HOME_DELIVERY,
          'BODEGA',
        );
        expect(rule.sideEffects).toContain(
          OrderSideEffect.RECORD_CUSTOMER_METRICS,
        );
      });

      it('ON_ROUTE -> CANCELLED: cancelación excepcional administrativa por siniestro', () => {
        const rule = service.validateTransition(
          OrderStatus.ON_ROUTE,
          OrderStatus.CANCELLED,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        );
        expect(rule.sideEffects).toContain(
          OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        );
      });
    });

    describe('Modalidad PICKUP (Retiro en Tienda)', () => {
      it('NEW -> PENDING: confirmación en sucursal', () => {
        const rule = service.validateTransition(
          OrderStatus.NEW,
          OrderStatus.PENDING,
          DeliveryMethod.PICKUP,
          'CAJERO',
        );
        expect(rule.to).toBe(OrderStatus.PENDING);
      });

      it('PENDING -> READY_FOR_PICKUP: pedido empaquetado por BODEGA', () => {
        const rule = service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.READY_FOR_PICKUP,
          DeliveryMethod.PICKUP,
          'BODEGA',
        );
        expect(rule.to).toBe(OrderStatus.READY_FOR_PICKUP);
      });

      it('READY_FOR_PICKUP -> DELIVERED: entrega presencial en mostrador por CAJERO', () => {
        const rule = service.validateTransition(
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.DELIVERED,
          DeliveryMethod.PICKUP,
          'CAJERO',
        );
        expect(rule.to).toBe(OrderStatus.DELIVERED);
        expect(rule.sideEffects).toContain(
          OrderSideEffect.RECORD_CUSTOMER_METRICS,
        );
      });

      it('READY_FOR_PICKUP -> CANCELLED: cancelación por desestimiento en tienda por CAJERO', () => {
        const rule = service.validateTransition(
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.CANCELLED,
          DeliveryMethod.PICKUP,
          'CAJERO',
        );
        expect(rule.sideEffects).toContain(
          OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        );
      });
    });
  });

  describe('2. Inmutabilidad de Estados Terminales', () => {
    it('debe rechazar cualquier transición desde DELIVERED', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.DELIVERED,
          OrderStatus.PENDING,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);

      expect(() =>
        service.validateTransition(
          OrderStatus.DELIVERED,
          OrderStatus.CANCELLED,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar cualquier transición desde CANCELLED', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.CANCELLED,
          OrderStatus.NEW,
          DeliveryMethod.PICKUP,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);

      expect(() =>
        service.validateTransition(
          OrderStatus.CANCELLED,
          OrderStatus.DELIVERED,
          DeliveryMethod.PICKUP,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('isTerminalStatus debe identificar correctamente los estados terminales', () => {
      expect(service.isTerminalStatus(OrderStatus.DELIVERED)).toBe(true);
      expect(service.isTerminalStatus(OrderStatus.CANCELLED)).toBe(true);
      expect(service.isTerminalStatus(OrderStatus.NEW)).toBe(false);
      expect(service.isTerminalStatus(OrderStatus.PENDING)).toBe(false);
      expect(service.isTerminalStatus(OrderStatus.ON_ROUTE)).toBe(false);
      expect(service.isTerminalStatus(OrderStatus.READY_FOR_PICKUP)).toBe(false);
    });

    it('getAllowedNextStatuses debe retornar arreglo vacío para estados terminales', () => {
      expect(
        service.getAllowedNextStatuses(
          OrderStatus.DELIVERED,
          DeliveryMethod.HOME_DELIVERY,
        ),
      ).toEqual([]);
      expect(
        service.getAllowedNextStatuses(
          OrderStatus.CANCELLED,
          DeliveryMethod.PICKUP,
        ),
      ).toEqual([]);
    });
  });

  describe('3. Rechazo de Transiciones Retroactivas e Ilegales', () => {
    it('debe rechazar retroceder de ON_ROUTE a PENDING', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.ON_ROUTE,
          OrderStatus.PENDING,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar retroceder de READY_FOR_PICKUP a PENDING', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.PENDING,
          DeliveryMethod.PICKUP,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar saltos arbitrarios: NEW -> DELIVERED', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.NEW,
          OrderStatus.DELIVERED,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar saltos arbitrarios: PENDING -> DELIVERED sin despacho previo', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.DELIVERED,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar READY_FOR_PICKUP en modalidad HOME_DELIVERY', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.READY_FOR_PICKUP,
          DeliveryMethod.HOME_DELIVERY,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });

    it('debe rechazar ON_ROUTE en modalidad PICKUP', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.ON_ROUTE,
          DeliveryMethod.PICKUP,
          'ADMIN',
        ),
      ).toThrow(BadRequestException);
    });
  });

  describe('4. Validación de Roles y Control de Acceso Granular', () => {
    it('CLIENTE: no puede avanzar estado a PENDING o DELIVERED', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.NEW,
          OrderStatus.PENDING,
          DeliveryMethod.HOME_DELIVERY,
          'CLIENTE',
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.DELIVERED,
          DeliveryMethod.HOME_DELIVERY,
          'CLIENTE',
        ),
      ).toThrow(ForbiddenException);
    });

    it('CLIENTE: no puede cancelar orden una vez despachada en ON_ROUTE', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.ON_ROUTE,
          OrderStatus.CANCELLED,
          DeliveryMethod.HOME_DELIVERY,
          'CLIENTE',
        ),
      ).toThrow(ForbiddenException);
    });

    it('CLIENTE: no puede cancelar orden lista para retiro en tienda', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.CANCELLED,
          DeliveryMethod.PICKUP,
          'CLIENTE',
        ),
      ).toThrow(ForbiddenException);
    });

    it('CAJERO: no puede despachar pedidos a domicilio (ON_ROUTE)', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.PENDING,
          OrderStatus.ON_ROUTE,
          DeliveryMethod.HOME_DELIVERY,
          'CAJERO',
        ),
      ).toThrow(ForbiddenException);
    });

    it('BODEGA: no puede marcar entregado un pedido en mostrador de sucursal (READY_FOR_PICKUP -> DELIVERED)', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.READY_FOR_PICKUP,
          OrderStatus.DELIVERED,
          DeliveryMethod.PICKUP,
          'BODEGA',
        ),
      ).toThrow(ForbiddenException);
    });

    it('OTHER: rol no reconocido es rechazado con FORBIDDEN_ROLE', () => {
      expect(() =>
        service.validateTransition(
          OrderStatus.NEW,
          OrderStatus.PENDING,
          DeliveryMethod.HOME_DELIVERY,
          'OTHER',
        ),
      ).toThrow(ForbiddenException);
    });
  });

  describe('5. Idempotencia y Efectos Secundarios Físicos', () => {
    it('Transición idempotente (mismo estado) no arroja error y no genera efectos secundarios', () => {
      const rule = service.validateTransition(
        OrderStatus.PENDING,
        OrderStatus.PENDING,
        DeliveryMethod.HOME_DELIVERY,
        'ADMIN',
      );
      expect(rule.from).toBe(OrderStatus.PENDING);
      expect(rule.to).toBe(OrderStatus.PENDING);
      expect(rule.sideEffects).toEqual([]);
    });

    it('getSideEffects resuelve las acciones físicas requeridas', () => {
      const cancelEffects = service.getSideEffects(
        OrderStatus.PENDING,
        OrderStatus.CANCELLED,
        DeliveryMethod.HOME_DELIVERY,
      );
      expect(cancelEffects).toContain(
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
      );
      expect(cancelEffects).toContain(
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
      );

      const deliveredEffects = service.getSideEffects(
        OrderStatus.ON_ROUTE,
        OrderStatus.DELIVERED,
        DeliveryMethod.HOME_DELIVERY,
      );
      expect(deliveredEffects).toContain(
        OrderSideEffect.RECORD_CUSTOMER_METRICS,
      );
    });
  });
});

