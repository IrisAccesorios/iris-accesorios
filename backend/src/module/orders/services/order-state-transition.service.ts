import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { UpdateOrderStatusDto } from '../dto/update-order-status.dto';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import {
  OrderStateMachineService,
  OrderSideEffect,
} from './order-state-machine.service';
import { OrderCancellationCoordinatorService } from './order-cancellation-coordinator.service';
import { OrderInventoryCoordinatorService } from './order-inventory-coordinator.service';
import { OrderOutboxService } from './order-outbox.service';
import { ORDER_STATUS_CHANGED } from '../constants/order-events.constants';
import { maskSensitiveText } from '../utils/pii-masking.util';

export type OrderActorRole =
  | 'ADMIN'
  | 'CAJERO'
  | 'BODEGA'
  | 'CLIENTE'
  | 'OTHER';

@Injectable()
export class OrderStateTransitionService {
  constructor(
    @Optional()
    private readonly stateMachine?: OrderStateMachineService,
    @Optional()
    private readonly cancellationCoordinator?: OrderCancellationCoordinatorService,
    @Optional()
    private readonly inventoryCoordinator?: OrderInventoryCoordinatorService,
    @Optional()
    private readonly outboxService?: OrderOutboxService,
  ) {}

  public getStateMachine(): OrderStateMachineService {
    return this.stateMachine ?? new OrderStateMachineService();
  }

  public getCancellationCoordinator(): OrderCancellationCoordinatorService {
    return (
      this.cancellationCoordinator ?? new OrderCancellationCoordinatorService()
    );
  }

  public resolveActorRole(actor: any): OrderActorRole {
    if (!actor || typeof actor === 'string') {
      return 'ADMIN';
    }

    if (actor.type === 'CUSTOMER') {
      return 'CLIENTE';
    }

    const roles: string[] = [];
    if (Array.isArray(actor.roles)) {
      roles.push(
        ...actor.roles.map((r: any) =>
          typeof r === 'string' ? r : r?.name || '',
        ),
      );
    }
    if (actor.rol && typeof actor.rol === 'string') {
      roles.push(actor.rol);
    }

    const normalizedRoles = roles.map((r) => r.toUpperCase());

    if (normalizedRoles.some((r) => r === 'CLIENTE' || r === 'CUSTOMER')) {
      return 'CLIENTE';
    }

    if (
      normalizedRoles.some(
        (r) => r === 'ADMIN' || r === 'SUPERADMIN' || r === 'ADMINISTRADOR',
      ) ||
      (Array.isArray(actor.permissions) &&
        actor.permissions.includes('orders:update'))
    ) {
      return 'ADMIN';
    }

    if (
      normalizedRoles.some(
        (r) => r === 'CAJERO' || r === 'CASHIER' || r === 'VENDEDOR',
      )
    ) {
      return 'CAJERO';
    }

    if (
      normalizedRoles.some(
        (r) => r === 'BODEGA' || r === 'WAREHOUSE' || r === 'EMPLEADO',
      )
    ) {
      return 'BODEGA';
    }

    return 'OTHER';
  }

  public validateRoleStatusTransition(
    role: OrderActorRole,
    oldStatus: OrderStatus,
    newStatus: OrderStatus,
  ): void {
    if (role === 'ADMIN') {
      return;
    }

    if (role === 'CLIENTE') {
      if (newStatus !== OrderStatus.CANCELLED) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message:
              'Los clientes sólo están autorizados para cancelar sus propios pedidos',
          },
        });
      }
      return;
    }

    if (role === 'BODEGA') {
      const allowedTargetStatuses: OrderStatus[] = [
        OrderStatus.PENDING,
        OrderStatus.READY_FOR_PICKUP,
        OrderStatus.ON_ROUTE,
      ];
      if (!allowedTargetStatuses.includes(newStatus)) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message: `El rol BODEGA no tiene permisos para actualizar el pedido a estado '${newStatus}'`,
          },
        });
      }
      return;
    }

    if (role === 'CAJERO') {
      const allowedTargetStatuses: OrderStatus[] = [
        OrderStatus.PENDING,
        OrderStatus.READY_FOR_PICKUP,
        OrderStatus.DELIVERED,
      ];
      if (!allowedTargetStatuses.includes(newStatus)) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message: `El rol CAJERO no tiene permisos para actualizar el pedido a estado '${newStatus}'`,
          },
        });
      }
      return;
    }

    throw new ForbiddenException({
      success: false,
      error: {
        code: 'FORBIDDEN_ROLE_TRANSITION',
        message: `El rol '${role}' no tiene permisos para realizar cambios de estado en pedidos`,
      },
    });
  }

  public validateBranchScope(
    role: OrderActorRole,
    actorBranchId?: string | null,
    orderBranchId?: string | null,
  ): void {
    if (role === 'ADMIN') {
      return;
    }

    if (actorBranchId && orderBranchId && actorBranchId !== orderBranchId) {
      throw new ForbiddenException({
        success: false,
        error: {
          code: 'FORBIDDEN_BRANCH_MISMATCH',
          message:
            'No tiene autorización para actualizar pedidos pertenecientes a otra sucursal',
        },
      });
    }
  }

  public validateCustomerOwnership(
    role: OrderActorRole,
    actorId?: string | null,
    orderCustomerId?: string | null,
  ): void {
    if (role === 'CLIENTE') {
      if (!actorId || !orderCustomerId || actorId !== orderCustomerId) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_CUSTOMER_MISMATCH',
            message:
              'No está autorizado para modificar pedidos de otro cliente',
          },
        });
      }
    }
  }

  /**
   * Procesa la transición de estado canónica y sus efectos secundarios de negocio.
   */
  async processOrderStateTransition(
    order: Order,
    updateStatusDto: UpdateOrderStatusDto,
    actor: any,
    tx: EntityManager,
  ): Promise<{
    order: Order;
    oldStatus: OrderStatus;
    correlationId?: string;
    isNoOp: boolean;
  }> {
    const { status: newStatus, notes } = updateStatusDto;

    const actorId =
      actor?.id || actor?.userId || (typeof actor === 'string' ? actor : null);
    const actorRole = this.resolveActorRole(actor);
    const actorBranchId = actor?.branchId || actor?.assignedBranchId || null;
    const oldStatus = order.status;

    this.validateCustomerOwnership(actorRole, actorId, order.customerId);
    const orderBranchId = order.delivery?.branchId || null;
    this.validateBranchScope(actorRole, actorBranchId, orderBranchId);

    if (oldStatus === newStatus) {
      return { order, oldStatus, isNoOp: true };
    }

    const transitionRule = this.getStateMachine().validateTransition(
      oldStatus,
      newStatus,
      order.deliveryMethod,
      actorRole,
    );

    if (
      newStatus !== OrderStatus.CANCELLED &&
      typeof tx.findOne === 'function'
    ) {
      const orderPayment =
        order.payment ??
        (await tx.findOne(Payment, { where: { orderId: order.id } }));
      if (
        orderPayment &&
        orderPayment.orderId === order.id &&
        orderPayment.paymentMethod === PaymentMethod.WOMPI &&
        orderPayment.status !== PaymentStatus.APPROVED
      ) {
        throw new BadRequestException({
          success: false,
          error: {
            code: 'ORDER_NOT_PAID',
            message:
              'No se puede pasar a preparación, despacho o entrega un pedido WOMPI con pago pendiente o no aprobado.',
          },
        });
      }
    }

    const correlationId = crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).substring(2, 15);

    // Reglas para entrega presencial
    if (
      order.deliveryMethod === DeliveryMethod.PICKUP &&
      newStatus === OrderStatus.DELIVERED
    ) {
      let payment = order.payment;
      if (!payment) {
        const maybePayment = await tx.findOne(Payment, {
          where: { orderId: order.id },
        });
        if (maybePayment && maybePayment.orderId === order.id) {
          payment = maybePayment;
        }
      }

      if (payment && payment.orderId === order.id) {
        if (payment.status === PaymentStatus.PENDING) {
          if (
            updateStatusDto.confirmPayment &&
            payment.paymentMethod !== PaymentMethod.WOMPI
          ) {
            payment.status = PaymentStatus.APPROVED;
            payment.approvedAt = new Date();
            if (updateStatusDto.paymentReference) {
              payment.externalReference = updateStatusDto.paymentReference;
            }
            await tx.save(Payment, payment);
          } else {
            throw new BadRequestException({
              success: false,
              error: {
                code: 'ORDER_NOT_PAID',
                message:
                  'No se puede entregar una orden con pago pendiente. Debe registrar o confirmar el pago antes de la entrega.',
              },
            });
          }
        } else if (payment.status !== PaymentStatus.APPROVED) {
          throw new BadRequestException({
            success: false,
            error: {
              code: 'INVALID_PAYMENT_STATUS',
              message: `No se puede entregar una orden con estado de pago '${payment.status}'.`,
            },
          });
        }
      }

      const hasDeliveredItems =
        updateStatusDto.deliveredItems &&
        updateStatusDto.deliveredItems.length > 0;
      if (hasDeliveredItems) {
        const isPartialQuantity = updateStatusDto.deliveredItems!.some(
          (dItem) => {
            const matching = order.items?.find(
              (i) => i.id === dItem.orderItemId,
            );
            return matching && dItem.quantity < matching.quantity;
          },
        );
        const isPartialLineCount =
          updateStatusDto.deliveredItems!.length < (order.items?.length || 0);

        if (isPartialQuantity || isPartialLineCount) {
          const allowPartial = updateStatusDto.allowPartialDelivery === true;
          if (!allowPartial) {
            throw new BadRequestException({
              success: false,
              error: {
                code: 'PARTIAL_DELIVERY_NOT_ALLOWED',
                message:
                  'La política de entrega no permite entregas parciales para esta sucursal u orden. Se deben entregar todas las líneas completas.',
              },
            });
          }
        }
      }

      if (this.inventoryCoordinator) {
        await this.inventoryCoordinator.consumeOrderReservations(
          order.id,
          tx,
          correlationId,
        );
      }
    }

    if (newStatus === OrderStatus.CANCELLED) {
      await this.getCancellationCoordinator().cancelOrder(
        order,
        tx,
        actor,
        notes,
      );
    }

    if (
      transitionRule.sideEffects.includes(
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
      ) &&
      this.inventoryCoordinator
    ) {
      await this.inventoryCoordinator.releaseOrderReservations(order.id, tx);
    }

    if (
      transitionRule.sideEffects.includes(
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
      )
    ) {
      await tx.update(
        Payment,
        { orderId: order.id, status: PaymentStatus.PENDING },
        { status: PaymentStatus.CANCELLED },
      );
    }

    order.status = newStatus;

    const evidenceParts: string[] = [];
    if (notes) {
      evidenceParts.push(notes);
    } else {
      evidenceParts.push(
        newStatus === OrderStatus.DELIVERED &&
          order.deliveryMethod === DeliveryMethod.PICKUP
          ? 'Entrega presencial en mostrador de sucursal confirmada'
          : `Actualización de estado a ${newStatus} ejecutada por ${actorRole}`,
      );
    }
    if (updateStatusDto.pickupVerificationCode) {
      evidenceParts.push(
        `Código retiro: ${updateStatusDto.pickupVerificationCode}`,
      );
    }
    if (updateStatusDto.documentTypePresented) {
      evidenceParts.push(
        `Documento cotejado: ${updateStatusDto.documentTypePresented}`,
      );
    }
    if (updateStatusDto.paymentReference) {
      evidenceParts.push(`Ref. Pago: ${updateStatusDto.paymentReference}`);
    }
    const auditReason = evidenceParts.join(' | ');

    const isCustomerActor =
      actor?.type === 'CUSTOMER' || actor?.role === 'CUSTOMER';
    const historyChangedById = isCustomerActor ? null : actorId;

    const historyEntry = tx.create(OrderStatusHistory, {
      order,
      statusBefore: oldStatus,
      statusAfter: newStatus,
      changedById: historyChangedById,
      notes: maskSensitiveText(auditReason),
      correlationId,
    });

    await tx.save(Order, order);
    await tx.save(OrderStatusHistory, historyEntry);

    if (this.outboxService) {
      await this.outboxService.enqueue(tx, {
        aggregateId: order.id,
        eventType: ORDER_STATUS_CHANGED,
        correlationId,
        payload: {
          eventId: crypto.randomUUID(),
          correlationId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerId: order.customerId ?? null,
          previousStatus: oldStatus,
          newStatus,
          changedById: actorId ?? null,
          changedAt: new Date(),
          notes: maskSensitiveText(auditReason),
        },
      });
    }

    return { order, oldStatus, correlationId, isNoOp: false };
  }
}
