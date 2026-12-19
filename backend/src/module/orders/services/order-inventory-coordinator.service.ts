import {
  Injectable,
  BadRequestException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import * as crypto from 'crypto';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryDetail } from '../../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../../inventory/entities/inventory-movement.entity';
import { MovementType } from '../../inventory/enums/movement-type.enum';
import { MovementChannel } from '../../inventory/enums/movement-channel.enum';
import { Order } from '../entities/order.entity';
import { OrderStatus } from '../enums/order-status.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentAttempt } from '../../payments/entities/payment-attempt.entity';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import {
  acquireCanonicalInventoryLocks,
  InventoryLockTarget,
} from '../../inventory/helpers/canonical-inventory-lock.helper';
import { OrderErrorCode } from '../enums/order-error-code.enum';
import { OrderOutboxService } from './order-outbox.service';
import {
  WOMPI_OUTBOX_EVENTS,
  PaymentWompiLateIncidentOutboxPayload,
} from '../../payments/wompi/domain/wompi-outbox-events.constants';
import { PaymentIncidentType } from '../../payments/wompi/domain/wompi-domain.contracts';
import { OrderStatusHistory } from '../entities/order-status-history.entity';
import { InventoryEventsPublisherService } from '../../inventory/services/inventory-events-publisher.service';
import { InventoryStockEvent } from '../../inventory/events/inventory-stock.event';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../../notifications/constants/technical-events.constant';

@Injectable()
export class OrderInventoryCoordinatorService {
  constructor(
    @InjectRepository(InventoryReservation)
    private readonly reservationRepository: Repository<InventoryReservation>,
    @InjectRepository(Inventory)
    private readonly inventoryRepository: Repository<Inventory>,
    @InjectRepository(InventoryDetail)
    private readonly inventoryDetailRepository: Repository<InventoryDetail>,
    @InjectRepository(InventoryMovement)
    private readonly movementRepository: Repository<InventoryMovement>,
    @Optional()
    private readonly inventoryEventsPublisher?: InventoryEventsPublisherService,
    @Optional()
    private readonly outboxService?: OrderOutboxService,
  ) {}

  private async loadOrderPaymentAndAttempts(
    orderId: string,
    tx: EntityManager,
  ): Promise<{ payment: Payment | null; attempts: PaymentAttempt[] }> {
    let payment: Payment | null = null;
    if (typeof tx.findOne === 'function') {
      payment = await tx.findOne(Payment, { where: { orderId } });
    }
    let attempts: PaymentAttempt[] = [];
    if (payment?.id && typeof tx.find === 'function') {
      const found = await tx.find(PaymentAttempt, {
        where: { paymentId: payment.id },
      });
      if (Array.isArray(found)) {
        attempts = found;
      }
    }
    return { payment, attempts };
  }

  private hasBlockingWompiAttemptForRelease(
    attempts: PaymentAttempt[],
  ): boolean {
    return attempts.some(
      (attempt) =>
        attempt.status === PaymentAttemptStatus.APPROVED ||
        attempt.status === PaymentAttemptStatus.UNKNOWN ||
        (attempt.nextReconcileAt !== null &&
          attempt.nextReconcileAt !== undefined &&
          (attempt.status === PaymentAttemptStatus.CREATING ||
            attempt.status === PaymentAttemptStatus.ACTIVE)),
    );
  }

  /**
   * Libera de forma atómica e idempotente las reservas de stock asociadas a una orden.
   * Nunca modifica la existencia física (`stock`) ni emite Kardex de entrada física real.
   */
  async releaseOrderReservations(
    orderId: string,
    manager?: EntityManager,
    correlationId?: string,
  ): Promise<{ releasedCount: number }> {
    const runInTx = async (tx: EntityManager) => {
      const { payment, attempts } = await this.loadOrderPaymentAndAttempts(
        orderId,
        tx,
      );
      if (payment?.paymentMethod === PaymentMethod.WOMPI) {
        if (
          payment.status === PaymentStatus.APPROVED ||
          this.hasBlockingWompiAttemptForRelease(attempts)
        ) {
          throw new ConflictException({
            success: false,
            code: OrderErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
            message:
              'No se pueden liberar reservas mientras el pago WOMPI esté aprobado, en estado UNKNOWN o bajo conciliación activa.',
            error: {
              code: OrderErrorCode.ORDER_CANCELLATION_BLOCKED_BY_PAYMENT,
              message:
                'No se pueden liberar reservas mientras el pago WOMPI esté aprobado, en estado UNKNOWN o bajo conciliación activa.',
            },
          });
        }
      }

      let reservations: InventoryReservation[] = [];
      if (tx.createQueryBuilder) {
        reservations = await tx
          .createQueryBuilder(InventoryReservation, 'res')
          .setLock('pessimistic_write')
          .where('res.orderId = :orderId', { orderId })
          .orderBy('res.id', 'ASC')
          .getMany();
      } else if (tx.find) {
        reservations = await tx.find(InventoryReservation, {
          where: { orderId },
        });
      }

      if (!reservations || reservations.length === 0) {
        return { releasedCount: 0 };
      }

      let releasedCount = 0;

      for (const res of reservations) {
        if (res.status === ReservationStatus.RELEASED) {
          continue;
        }

        if (res.status === ReservationStatus.CONSUMED) {
          throw new BadRequestException(
            `La reserva ${res.id} de la orden ${orderId} ya fue consumida y no se puede liberar`,
          );
        }

        if (res.status === ReservationStatus.ACTIVE) {
          let inventory: Inventory | null = null;
          if (tx.createQueryBuilder) {
            inventory = await tx
              .createQueryBuilder(Inventory, 'inv')
              .setLock('pessimistic_write')
              .where('inv.id = :id', { id: res.inventoryId })
              .getOne();
          } else if (tx.findOne) {
            inventory = await tx.findOne(Inventory, {
              where: { id: res.inventoryId },
            });
          }

          if (inventory) {
            const currentReserved = Number(inventory.reserved || 0);
            inventory.reserved = Math.max(0, currentReserved - res.quantity);
            await tx.save(Inventory, inventory);
          }

          res.status = ReservationStatus.RELEASED;
          await tx.save(InventoryReservation, res);
          releasedCount++;

          const movement = tx.create(InventoryMovement, {
            type: MovementType.IN,
            quantity: res.quantity,
            stockBefore: inventory ? Number(inventory.stock) : 0,
            stockAfter: inventory ? Number(inventory.stock) : 0,
            notes: `Liberación idempotente de reserva para orden ${orderId}${correlationId ? ` | CorrelationId: ${correlationId}` : ''}`,
            referenceId: orderId,
            channel: MovementChannel.ECOMMERCE,
            productId: res.productId,
          });
          await tx.save(InventoryMovement, movement);
        }
      }

      return { releasedCount };
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.reservationRepository.manager.transaction(runInTx);
  }

  /**
   * Consume reservas lógicas activas y aplica el decremento físico de stock
   * de forma atómica e idempotente.
   * Para pedidos WOMPI exige aprobación bancaria verificada (PaymentStatus.APPROVED).
   */
  async consumeOrderReservations(
    orderId: string,
    manager?: EntityManager,
    correlationId?: string,
  ): Promise<{ consumedCount: number }> {
    const runInTx = async (tx: EntityManager) => {
      const { payment, attempts } = await this.loadOrderPaymentAndAttempts(
        orderId,
        tx,
      );
      if (payment?.paymentMethod === PaymentMethod.WOMPI) {
        const hasUncertainAttempt = attempts.some(
          (a) => a.status === PaymentAttemptStatus.UNKNOWN,
        );
        if (payment.status !== PaymentStatus.APPROVED || hasUncertainAttempt) {
          throw new ConflictException({
            success: false,
            code: OrderErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
            message:
              'No se puede consumir inventario de un pedido WOMPI sin aprobación bancaria verificada (APPROVED).',
            error: {
              code: OrderErrorCode.INVALID_PAYMENT_STATE_TRANSITION,
              message:
                'No se puede consumir inventario de un pedido WOMPI sin aprobación bancaria verificada (APPROVED).',
            },
          });
        }
      }

      let reservations: InventoryReservation[] = [];
      if (tx.createQueryBuilder) {
        reservations = await tx
          .createQueryBuilder(InventoryReservation, 'res')
          .setLock('pessimistic_write')
          .where('res.orderId = :orderId', { orderId })
          .orderBy('res.id', 'ASC')
          .getMany();
      } else if (tx.find) {
        reservations = await tx.find(InventoryReservation, {
          where: { orderId },
        });
      }

      if (!reservations || reservations.length === 0) {
        return { consumedCount: 0 };
      }

      const activeReservations = reservations.filter(
        (res) => res.status === ReservationStatus.ACTIVE,
      );
      let lockedInventories = new Map<string, Inventory>();
      let lockedDetails = new Map<string, InventoryDetail>();

      if (activeReservations.length > 0) {
        const lockTargets: InventoryLockTarget[] = activeReservations
          .filter((res) => Boolean(res.inventoryId))
          .map((res) => ({
            branchId: res.branchId ?? null,
            inventoryId: res.inventoryId,
            inventoryDetailId: res.inventoryDetailId ?? null,
            productVariantId: res.productVariantId ?? res.variantId ?? null,
            productId: res.productId,
            quantity: res.quantity,
          }));

        if (
          lockTargets.length > 0 &&
          typeof tx.createQueryBuilder === 'function'
        ) {
          const locked = await acquireCanonicalInventoryLocks(tx, lockTargets);
          lockedInventories = locked.inventories;
          lockedDetails = locked.details;
        }
      }

      let consumedCount = 0;

      for (const res of reservations) {
        if (res.status === ReservationStatus.CONSUMED) {
          continue;
        }

        if (
          res.status === ReservationStatus.RELEASED ||
          res.status === ReservationStatus.EXPIRED
        ) {
          throw new BadRequestException({
            success: false,
            error: {
              code: 'RESERVATION_ALREADY_RELEASED',
              message: `La reserva ${res.id} de la orden ${orderId} fue liberada o expirada previamente y no puede ser consumida`,
            },
          });
        }

        if (res.status === ReservationStatus.ACTIVE) {
          let inventory: Inventory | null =
            (res.inventoryId ? lockedInventories.get(res.inventoryId) : null) ??
            null;
          if (!inventory && res.inventoryId) {
            if (tx.createQueryBuilder) {
              inventory = await tx
                .createQueryBuilder(Inventory, 'inv')
                .setLock('pessimistic_write')
                .where('inv.id = :id', { id: res.inventoryId })
                .getOne();
            } else if (tx.findOne) {
              inventory = await tx.findOne(Inventory, {
                where: { id: res.inventoryId },
              });
            }
          }

          let inventoryDetail: InventoryDetail | null =
            (res.inventoryDetailId
              ? lockedDetails.get(res.inventoryDetailId)
              : null) ?? null;
          if (!inventoryDetail && res.inventoryDetailId) {
            if (tx.createQueryBuilder) {
              inventoryDetail = await tx
                .createQueryBuilder(InventoryDetail, 'det')
                .setLock('pessimistic_write')
                .where('det.id = :id', { id: res.inventoryDetailId })
                .getOne();
            } else if (tx.findOne) {
              inventoryDetail = await tx.findOne(InventoryDetail, {
                where: { id: res.inventoryDetailId },
              });
            }
          }

          const stockBefore = inventory ? Number(inventory.stock || 0) : 0;

          if (inventory) {
            const currentReserved = Number(inventory.reserved || 0);
            inventory.reserved = Math.max(0, currentReserved - res.quantity);
            inventory.stock = Math.max(
              0,
              Number(inventory.stock || 0) - res.quantity,
            );
            await tx.save(Inventory, inventory);
          }

          if (inventoryDetail) {
            inventoryDetail.stock = Math.max(
              0,
              Number(inventoryDetail.stock || 0) - res.quantity,
            );
            await tx.save(InventoryDetail, inventoryDetail);
          }

          const stockAfter = inventory ? Number(inventory.stock || 0) : 0;
          const consumedAtIso = new Date().toISOString();

          res.status = ReservationStatus.CONSUMED;
          res.auditNotes = [
            res.auditNotes,
            `CONSUMED_AT:${consumedAtIso}`,
            correlationId ? `CORRELATION_ID:${correlationId}` : null,
          ]
            .filter(Boolean)
            .join(' | ');
          await tx.save(InventoryReservation, res);
          consumedCount++;

          const movement = tx.create(InventoryMovement, {
            type: MovementType.OUT,
            quantity: res.quantity,
            stockBefore,
            stockAfter,
            notes: `Consumo definitivo de reserva ${res.id} para orden ${orderId} (${consumedAtIso})${correlationId ? ` | CorrelationId: ${correlationId}` : ''}`,
            referenceId: orderId,
            channel:
              payment?.paymentMethod === PaymentMethod.WOMPI
                ? MovementChannel.ECOMMERCE
                : MovementChannel.TIENDA_FISICA,
            productId: res.productId,
          });
          await tx.save(InventoryMovement, movement);
        }
      }

      return { consumedCount };
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.reservationRepository.manager.transaction(runInTx);
  }

  /**
   * Revisa y cancela automáticamente las órdenes no pagadas que expiraron su plazo de 72 horas.
   */
  async checkAndReleaseExpiredReservations(
    manager?: EntityManager,
  ): Promise<{ cancelledOrdersCount: number }> {
    const runInTx = async (tx: EntityManager) => {
      const now = new Date();

      const expiredOrders = await tx
        .createQueryBuilder(Order, 'ord')
        .setLock('pessimistic_write')
        .where('ord.paymentDeadline IS NOT NULL')
        .andWhere('ord.paymentDeadline <= :now', { now })
        .andWhere('ord.status NOT IN (:...terminalStatuses)', {
          terminalStatuses: [OrderStatus.CANCELLED, OrderStatus.DELIVERED],
        })
        .getMany();

      let cancelledOrdersCount = 0;

      for (const expiredOrder of expiredOrders) {
        const { payment, attempts } = await this.loadOrderPaymentAndAttempts(
          expiredOrder.id,
          tx,
        );
        if (payment && payment.status !== PaymentStatus.PENDING) {
          continue;
        }
        if (
          payment?.paymentMethod === PaymentMethod.WOMPI &&
          this.hasBlockingWompiAttemptForRelease(attempts)
        ) {
          continue;
        }

        await this.releaseOrderReservations(expiredOrder.id, tx);

        const statusBefore = expiredOrder.status;
        expiredOrder.status = OrderStatus.CANCELLED;
        await tx.save(Order, expiredOrder);

        if (payment) {
          payment.status = PaymentStatus.CANCELLED;
          await tx.save(Payment, payment);
        } else {
          await tx.update(
            Payment,
            { orderId: expiredOrder.id },
            { status: PaymentStatus.CANCELLED },
          );
        }

        const history = tx.create(OrderStatusHistory, {
          statusBefore,
          statusAfter: OrderStatus.CANCELLED,
          notes:
            'Cancelación automática por vencimiento de plazo de pago (paymentDeadline de 3 días)',
          changedById: null,
        });
        history.order = expiredOrder;
        await tx.save(OrderStatusHistory, history);

        cancelledOrdersCount++;
      }

      return { cancelledOrdersCount };
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.reservationRepository.manager.transaction(runInTx);
  }

  /**
   * Maneja la llegada de una aprobación bancaria tardía cuando las reservas ya
   * fueron expiradas o liberadas (carrera cancelación/expiración vs webhook).
   * Registra incidencia financiera sin sobre-vender inventario ni simular devolución bancaria.
   */
  async handleLateWompiApproval(
    orderId: string,
    input: {
      paymentId: string;
      paymentAttemptId?: string | null;
      transactionId: string;
      authorizationCode: string;
      amountCents: number;
      correlationId?: string;
    },
    manager?: EntityManager,
  ): Promise<{
    incidentRecorded: boolean;
    stockOversold: false;
    simulatedRefund: false;
    orderStatusAtDetection: OrderStatus;
    outboxPayload: PaymentWompiLateIncidentOutboxPayload;
  }> {
    const runInTx = async (tx: EntityManager) => {
      const order = await tx.findOne(Order, {
        where: { id: orderId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!order) {
        throw new BadRequestException(`Orden ${orderId} no encontrada`);
      }

      const payment = await tx.findOne(Payment, {
        where: { id: input.paymentId, orderId },
      });
      if (payment && payment.status !== PaymentStatus.APPROVED) {
        payment.status = PaymentStatus.APPROVED;
        payment.transactionId = input.transactionId;
        payment.externalReference =
          payment.externalReference || input.authorizationCode;
        await tx.save(Payment, payment);
      }

      const incidentType =
        order.status === OrderStatus.CANCELLED
          ? PaymentIncidentType.LATE_PAYMENT_AFTER_CANCELLATION
          : PaymentIncidentType.LATE_PAYMENT_WITHOUT_STOCK;

      const verifiedAt = new Date().toISOString();
      const outboxPayload: PaymentWompiLateIncidentOutboxPayload = {
        incidentType,
        orderId,
        paymentId: input.paymentId,
        paymentAttemptId: input.paymentAttemptId ?? null,
        transactionId: input.transactionId,
        authorizationCode: input.authorizationCode,
        amountCents: input.amountCents,
        currency: 'USD',
        orderStatusAtDetection: order.status,
        verifiedAt,
      };

      const history = tx.create(OrderStatusHistory, {
        order,
        statusBefore: order.status,
        statusAfter: order.status,
        changedById: null,
        correlationId: input.correlationId ?? null,
        notes: `INCIDENCIA_FINANCIERA [${incidentType}]: Aprobación bancaria tardía tx=${input.transactionId} sin reserva activa. No se confirma stock ni se simula devolución.`,
      });
      await tx.save(OrderStatusHistory, history);

      if (this.outboxService) {
        await this.outboxService.enqueue(tx, {
          aggregateId: orderId,
          eventType: WOMPI_OUTBOX_EVENTS.PAYMENT_WOMPI_LATE_INCIDENT,
          correlationId: input.correlationId ?? null,
          payload: {
            eventId: crypto.randomUUID(),
            ...outboxPayload,
          },
        });
      }

      return {
        incidentRecorded: true,
        stockOversold: false as const,
        simulatedRefund: false as const,
        orderStatusAtDetection: order.status,
        outboxPayload,
      };
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.reservationRepository.manager.transaction(runInTx);
  }

  /**
   * Evalúa y emite eventos de stock bajo o agotado al inventario.
   */
  public checkAndEmitInventoryStockEvent(
    inventory: Inventory,
    productId: string,
  ): void {
    if (!this.inventoryEventsPublisher || !inventory) return;

    const currentStock = Number(inventory.stock ?? 0);
    const minStock = Number((inventory as any).minStock ?? 5);
    const targetProductId = productId || inventory.productId || inventory.id;

    if (currentStock <= 0) {
      this.inventoryEventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: targetProductId,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK,
        }),
      );
    } else if (currentStock <= minStock) {
      this.inventoryEventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: targetProductId,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_LOW_STOCK,
        }),
      );
    }
  }
}
