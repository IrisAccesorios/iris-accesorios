import { Injectable, BadRequestException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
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
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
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
  ) {}

  /**
   * Libera de forma atómica e idempotente las reservas de stock asociadas a una orden.
   */
  async releaseOrderReservations(
    orderId: string,
    manager?: EntityManager,
    correlationId?: string,
  ): Promise<{ releasedCount: number }> {
    const runInTx = async (tx: EntityManager) => {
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
   * de forma atómica e idempotente durante la entrega presencial.
   */
  async consumeOrderReservations(
    orderId: string,
    manager?: EntityManager,
    correlationId?: string,
  ): Promise<{ consumedCount: number }> {
    const runInTx = async (tx: EntityManager) => {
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

      let consumedCount = 0;

      for (const res of reservations) {
        if (res.status === ReservationStatus.CONSUMED) {
          continue;
        }

        if (res.status === ReservationStatus.RELEASED) {
          throw new BadRequestException({
            success: false,
            error: {
              code: 'RESERVATION_ALREADY_RELEASED',
              message: `La reserva ${res.id} de la orden ${orderId} fue liberada previamente y no puede ser entregada`,
            },
          });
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

          let inventoryDetail: InventoryDetail | null = null;
          if (res.inventoryDetailId) {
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

          res.status = ReservationStatus.CONSUMED;
          await tx.save(InventoryReservation, res);
          consumedCount++;

          const movement = tx.create(InventoryMovement, {
            type: MovementType.OUT,
            quantity: res.quantity,
            stockBefore,
            stockAfter,
            notes: `Consumo definitivo por entrega presencial en sucursal para orden ${orderId}${correlationId ? ` | CorrelationId: ${correlationId}` : ''}`,
            referenceId: orderId,
            channel: MovementChannel.TIENDA_FISICA,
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
        const payment = await tx.findOne(Payment, {
          where: { orderId: expiredOrder.id },
        });
        if (payment && payment.status !== PaymentStatus.PENDING) {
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
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK as any,
        }),
      );
    } else if (currentStock <= minStock) {
      this.inventoryEventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: targetProductId,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_LOW_STOCK as any,
        }),
      );
    }
  }
}

