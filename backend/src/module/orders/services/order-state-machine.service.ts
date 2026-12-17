import {
  Injectable,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';

/**
 * Efectos secundarios físicos y del dominio asociados a transiciones de estado.
 */
export enum OrderSideEffect {
  RELEASE_STOCK_RESERVATIONS = 'RELEASE_STOCK_RESERVATIONS',
  CONSUME_STOCK_RESERVATIONS = 'CONSUME_STOCK_RESERVATIONS',
  CANCEL_PENDING_PAYMENT = 'CANCEL_PENDING_PAYMENT',
  RECORD_CUSTOMER_METRICS = 'RECORD_CUSTOMER_METRICS',
  EMIT_STATUS_CHANGED_EVENT = 'EMIT_STATUS_CHANGED_EVENT',
}

/**
 * Definición canónica de una regla de transición de estado en el ciclo de vida del pedido.
 */
export interface OrderTransitionRule {
  from: OrderStatus;
  to: OrderStatus;
  deliveryMethods: DeliveryMethod[];
  allowedRoles: ('ADMIN' | 'CAJERO' | 'BODEGA' | 'CLIENTE')[];
  sideEffects: OrderSideEffect[];
  description: string;
}

@Injectable()
export class OrderStateMachineService {
  /**
   * Estados terminales e inmutables del ciclo de vida del pedido.
   */
  public readonly terminalStatuses: ReadonlySet<OrderStatus> = new Set([
    OrderStatus.DELIVERED,
    OrderStatus.CANCELLED,
  ]);

  /**
   * Tabla declarativa canónica de transiciones permitidas según modalidad de entrega y roles.
   */
  private readonly transitionMatrix: ReadonlyArray<OrderTransitionRule> = [
    // ── Transiciones para modalidad HOME_DELIVERY ─────────────────────────
    {
      from: OrderStatus.NEW,
      to: OrderStatus.PENDING,
      deliveryMethods: [DeliveryMethod.HOME_DELIVERY],
      allowedRoles: ['ADMIN', 'BODEGA', 'CAJERO'],
      sideEffects: [OrderSideEffect.EMIT_STATUS_CHANGED_EVENT],
      description: 'Confirmación de pago y pase a preparación para despacho',
    },
    {
      from: OrderStatus.NEW,
      to: OrderStatus.CANCELLED,
      deliveryMethods: [DeliveryMethod.HOME_DELIVERY],
      allowedRoles: ['ADMIN', 'CLIENTE', 'CAJERO', 'BODEGA'],
      sideEffects: [
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description:
        'Cancelación temprana de orden a domicilio en estado inicial',
    },
    {
      from: OrderStatus.PENDING,
      to: OrderStatus.ON_ROUTE,
      deliveryMethods: [DeliveryMethod.HOME_DELIVERY],
      allowedRoles: ['ADMIN', 'BODEGA'],
      sideEffects: [OrderSideEffect.EMIT_STATUS_CHANGED_EVENT],
      description: 'Despacho de pedido preparado y asignación de ruta',
    },
    {
      from: OrderStatus.PENDING,
      to: OrderStatus.CANCELLED,
      deliveryMethods: [DeliveryMethod.HOME_DELIVERY],
      allowedRoles: ['ADMIN', 'CLIENTE', 'BODEGA', 'CAJERO'],
      sideEffects: [
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Cancelación de orden a domicilio durante la preparación',
    },
    {
      from: OrderStatus.ON_ROUTE,
      to: OrderStatus.DELIVERED,
      deliveryMethods: [DeliveryMethod.HOME_DELIVERY],
      allowedRoles: ['ADMIN', 'BODEGA'],
      sideEffects: [
        OrderSideEffect.RECORD_CUSTOMER_METRICS,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Confirmación de entrega final en dirección del cliente',
    },
    {
      from: OrderStatus.ON_ROUTE,
      to: OrderStatus.CANCELLED,
      deliveryMethods: [DeliveryMethod.HOME_DELIVERY],
      allowedRoles: ['ADMIN'],
      sideEffects: [
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Cancelación excepcional administrativa de orden en ruta',
    },

    // ── Transiciones para modalidad PICKUP (Retiro en Tienda) ─────────────
    {
      from: OrderStatus.NEW,
      to: OrderStatus.PENDING,
      deliveryMethods: [DeliveryMethod.PICKUP],
      allowedRoles: ['ADMIN', 'CAJERO', 'BODEGA'],
      sideEffects: [OrderSideEffect.EMIT_STATUS_CHANGED_EVENT],
      description: 'Confirmación de orden para preparación en sucursal',
    },
    {
      from: OrderStatus.NEW,
      to: OrderStatus.CANCELLED,
      deliveryMethods: [DeliveryMethod.PICKUP],
      allowedRoles: ['ADMIN', 'CLIENTE', 'CAJERO', 'BODEGA'],
      sideEffects: [
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Cancelación temprana de orden de retiro en tienda',
    },
    {
      from: OrderStatus.PENDING,
      to: OrderStatus.READY_FOR_PICKUP,
      deliveryMethods: [DeliveryMethod.PICKUP],
      allowedRoles: ['ADMIN', 'BODEGA'],
      sideEffects: [OrderSideEffect.EMIT_STATUS_CHANGED_EVENT],
      description: 'Orden preparada y disponible en mostrador de sucursal',
    },
    {
      from: OrderStatus.PENDING,
      to: OrderStatus.CANCELLED,
      deliveryMethods: [DeliveryMethod.PICKUP],
      allowedRoles: ['ADMIN', 'CLIENTE', 'BODEGA', 'CAJERO'],
      sideEffects: [
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Cancelación de orden de retiro durante empaque en sucursal',
    },
    {
      from: OrderStatus.READY_FOR_PICKUP,
      to: OrderStatus.DELIVERED,
      deliveryMethods: [DeliveryMethod.PICKUP],
      allowedRoles: ['ADMIN', 'CAJERO'],
      sideEffects: [
        OrderSideEffect.CONSUME_STOCK_RESERVATIONS,
        OrderSideEffect.RECORD_CUSTOMER_METRICS,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Entrega física en mostrador de sucursal por cajero',
    },
    {
      from: OrderStatus.READY_FOR_PICKUP,
      to: OrderStatus.CANCELLED,
      deliveryMethods: [DeliveryMethod.PICKUP],
      allowedRoles: ['ADMIN', 'CAJERO'],
      sideEffects: [
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
        OrderSideEffect.EMIT_STATUS_CHANGED_EVENT,
      ],
      description: 'Cancelación por abandono o desistimiento en sucursal',
    },
  ];

  /**
   * Comprueba si un estado es terminal (inmutable).
   */
  public isTerminalStatus(status: OrderStatus): boolean {
    return this.terminalStatuses.has(status);
  }

  /**
   * Obtiene la lista de estados posteriores permitidos según el estado actual y el método de entrega.
   */
  public getAllowedNextStatuses(
    currentStatus: OrderStatus,
    deliveryMethod: DeliveryMethod,
  ): OrderStatus[] {
    if (this.isTerminalStatus(currentStatus)) {
      return [];
    }

    return this.transitionMatrix
      .filter(
        (rule) =>
          rule.from === currentStatus &&
          rule.deliveryMethods.includes(deliveryMethod),
      )
      .map((rule) => rule.to);
  }

  /**
   * Obtiene los efectos secundarios vinculados a una transición específica.
   */
  public getSideEffects(
    currentStatus: OrderStatus,
    targetStatus: OrderStatus,
    deliveryMethod: DeliveryMethod,
  ): OrderSideEffect[] {
    const rule = this.transitionMatrix.find(
      (r) =>
        r.from === currentStatus &&
        r.to === targetStatus &&
        r.deliveryMethods.includes(deliveryMethod),
    );

    return rule ? rule.sideEffects : [];
  }

  /**
   * Valida exhaustivamente una transición de estado aplicando la máquina de estados canónica.
   * Rechaza transiciones desde estados terminales, saltos no permitidos, reversiones y falta de autorización.
   */
  public validateTransition(
    currentStatus: OrderStatus,
    targetStatus: OrderStatus,
    deliveryMethod: DeliveryMethod,
    role?: 'ADMIN' | 'CAJERO' | 'BODEGA' | 'CLIENTE' | 'OTHER',
  ): OrderTransitionRule {
    // 1. Idempotencia / No-Op: el mismo estado no requiere cambio ni genera efectos
    if (currentStatus === targetStatus) {
      return {
        from: currentStatus,
        to: targetStatus,
        deliveryMethods: [deliveryMethod],
        allowedRoles: ['ADMIN', 'CAJERO', 'BODEGA', 'CLIENTE'],
        sideEffects: [],
        description: 'Transición idempotente sin cambio de estado',
      };
    }

    // 2. Control de acceso y autorización previa por rol
    if (role === 'OTHER') {
      throw new ForbiddenException({
        success: false,
        error: {
          code: 'FORBIDDEN_ROLE',
          message:
            'No tienes permisos suficientes para actualizar estados de pedidos',
        },
      });
    }

    if (role === 'CLIENTE') {
      if (targetStatus !== OrderStatus.CANCELLED) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message:
              'Los clientes sólo están autorizados para cancelar sus propios pedidos',
          },
        });
      }
      if (
        currentStatus !== OrderStatus.NEW &&
        currentStatus !== OrderStatus.PENDING
      ) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message:
              'No es posible cancelar el pedido porque ya se encuentra en preparación avanzada o en ruta',
          },
        });
      }
    }

    // 3. Inmutabilidad de Estados Terminales
    if (this.isTerminalStatus(currentStatus)) {
      throw new BadRequestException({
        success: false,
        error: {
          code: 'INVALID_STATUS_TRANSITION',
          message: `No se permiten transiciones desde un estado terminal (${currentStatus})`,
          details: {
            currentStatus,
            requestedStatus: targetStatus,
          },
        },
      });
    }

    // 4. Búsqueda de la regla en la matriz canónica para la modalidad de entrega
    const matchedRule = this.transitionMatrix.find(
      (rule) =>
        rule.from === currentStatus &&
        rule.to === targetStatus &&
        rule.deliveryMethods.includes(deliveryMethod),
    );

    if (!matchedRule) {
      throw new BadRequestException({
        success: false,
        error: {
          code: 'INVALID_STATUS_TRANSITION',
          message:
            'La transición de estado solicitada no está permitida para el método de entrega de la orden',
          details: {
            currentStatus,
            requestedStatus: targetStatus,
            deliveryMethod,
            allowedNextStatuses: this.getAllowedNextStatuses(
              currentStatus,
              deliveryMethod,
            ),
          },
        },
      });
    }

    // 5. Validación de roles autorizados para la transición específica
    if (role && role !== 'ADMIN' && role !== 'CLIENTE') {
      if (!matchedRule.allowedRoles.includes(role)) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message: `El rol ${role} no está autorizado para realizar la transición de ${currentStatus} a ${targetStatus}`,
            details: {
              role,
              currentStatus,
              requestedStatus: targetStatus,
              allowedRoles: matchedRule.allowedRoles,
            },
          },
        });
      }
    }

    return matchedRule;
  }
}
