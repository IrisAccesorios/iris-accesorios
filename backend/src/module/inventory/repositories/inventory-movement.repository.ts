import {
  Injectable,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { MovementType, isPhysicalMovement } from '../enums/movement-type.enum';
import { MovementChannel } from '../enums/movement-channel.enum';
import { ImmutableLedgerException } from '../exceptions/immutable-ledger.exception';
import { CreateMovementLedgerDto } from '../dto/create-movement-ledger.dto';
import { QueryMovementsDto } from '../dto/query-inventory.dto';

@Injectable()
export class InventoryMovementRepository extends Repository<InventoryMovement> {
  constructor(private readonly dataSource: DataSource) {
    super(InventoryMovement, dataSource.createEntityManager());
  }

  // ── INMUTABILIDAD ESTRICTA (APPEND-ONLY) ───────────────────────────────────

  override async update(..._args: any[]): Promise<never> {
    throw new ImmutableLedgerException();
  }

  override async delete(..._args: any[]): Promise<never> {
    throw new ImmutableLedgerException();
  }

  override async remove(..._args: any[]): Promise<never> {
    throw new ImmutableLedgerException();
  }

  override async softDelete(..._args: any[]): Promise<never> {
    throw new ImmutableLedgerException();
  }

  override async softRemove(..._args: any[]): Promise<never> {
    throw new ImmutableLedgerException();
  }

  // ── REGISTRO DETERMINISTA DE MOVIMIENTOS CON SALDOS BEFORE / AFTER ─────────

  async recordMovement(
    dto: CreateMovementLedgerDto,
    externalManager?: EntityManager,
  ): Promise<InventoryMovement> {
    if (!dto.quantity || Number(dto.quantity) <= 0) {
      throw new BadRequestException(
        'La cantidad del movimiento debe ser estrictamente positiva',
      );
    }

    if (!Object.values(MovementType).includes(dto.type)) {
      throw new BadRequestException(
        `Tipo de movimiento no válido: ${dto.type}`,
      );
    }

    const executeInTx = async (
      tx: EntityManager,
    ): Promise<InventoryMovement> => {
      // 1. Verificación estricta de idempotencia por clave
      if (dto.idempotencyKey) {
        const existingByIdemp = await tx.findOne(InventoryMovement, {
          where: { idempotencyKey: dto.idempotencyKey },
        });
        if (existingByIdemp) {
          throw new ConflictException(
            `Operación rechazada: Ya existe un movimiento registrado con la clave de idempotencia '${dto.idempotencyKey}'.`,
          );
        }
      }

      // 2. Verificación de unicidad compuesta por evento de negocio
      if (dto.referenceType && dto.referenceId && dto.productVariantId) {
        const existingByEvent = await tx.findOne(InventoryMovement, {
          where: {
            referenceType: String(dto.referenceType),
            referenceId: dto.referenceId,
            productVariantId: dto.productVariantId,
            type: dto.type,
          },
        });
        if (existingByEvent) {
          throw new ConflictException(
            `Conflicto de idempotencia: Ya existe un movimiento de tipo '${dto.type}' para la referencia '${dto.referenceType}:${dto.referenceId}' y variante '${dto.productVariantId}'.`,
          );
        }
      }

      // 3. Bloqueo pesimista y cálculo de saldos antes/después
      let beforeQuantity = 0;
      let afterQuantity = 0;

      if (dto.inventoryDetailId) {
        const detail = await tx
          .createQueryBuilder(InventoryDetail, 'd')
          .setLock('pessimistic_write')
          .where('d.id = :id', { id: dto.inventoryDetailId })
          .getOne();

        if (detail) {
          beforeQuantity = Number(detail.stock);
          if (isPhysicalMovement(dto.type)) {
            if (dto.type === MovementType.IN) {
              afterQuantity = beforeQuantity + Number(dto.quantity);
            } else if (
              dto.type === MovementType.OUT ||
              dto.type === MovementType.CONSUME
            ) {
              afterQuantity = beforeQuantity - Number(dto.quantity);
            } else if (dto.type === MovementType.ADJUST) {
              afterQuantity = beforeQuantity + Number(dto.quantity);
            }
            detail.stock = afterQuantity;
            await tx.save(InventoryDetail, detail);
          } else {
            // Movimientos puramente lógicos (RESERVE, RELEASE) no alteran stock físico
            afterQuantity = beforeQuantity;
          }
        }
      }

      // 4. Persistencia append-only inmutable
      const movement = tx.create(InventoryMovement, {
        type: dto.type,
        quantity: Number(dto.quantity),
        stockBefore: beforeQuantity,
        stockAfter: afterQuantity,
        beforeQuantity,
        afterQuantity,
        referenceType: dto.referenceType ? String(dto.referenceType) : null,
        referenceId: dto.referenceId ?? null,
        productVariantId: dto.productVariantId ?? null,
        productId: dto.productId ?? null,
        inventoryDetailId: dto.inventoryDetailId ?? null,
        branchId: dto.branchId ?? null,
        createdById: dto.userId ?? null,
        idempotencyKey: dto.idempotencyKey ?? null,
        notes: dto.notes ?? null,
        channel: dto.channel ?? MovementChannel.TIENDA_FISICA,
      });

      return tx.save(InventoryMovement, movement);
    };

    return externalManager
      ? executeInTx(externalManager)
      : this.dataSource.transaction(executeInTx);
  }

  // ── CONSULTA PAGINADA Y FILTRABLE DEL LEDGER ───────────────────────────────

  async findLedgerPaginated(query: QueryMovementsDto): Promise<{
    data: InventoryMovement[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.max(1, Math.min(100, Number(query.limit || 20)));
    const skip = (page - 1) * limit;

    const qb = this.createQueryBuilder('m')
      .leftJoinAndSelect('m.product', 'p')
      .leftJoinAndSelect('m.createdBy', 'u')
      .leftJoinAndSelect('m.inventoryDetail', 'id')
      .orderBy('m.createdAt', 'DESC');

    if (query.referenceType) {
      qb.andWhere('m.referenceType = :referenceType', {
        referenceType: query.referenceType,
      });
    }

    if (query.referenceId) {
      qb.andWhere('m.referenceId = :referenceId', {
        referenceId: query.referenceId,
      });
    }

    if (query.productVariantId) {
      qb.andWhere('m.productVariantId = :productVariantId', {
        productVariantId: query.productVariantId,
      });
    }

    if (query.branchId) {
      qb.andWhere('m.branchId = :branchId', {
        branchId: query.branchId,
      });
    }

    const typeFilter = query.movementType || query.type;
    if (typeFilter) {
      qb.andWhere('m.type = :type', { type: typeFilter });
    }

    const startDate = query.startDate || query.dateFrom;
    if (startDate) {
      const from = startDate.includes('T')
        ? new Date(startDate)
        : new Date(`${startDate}T00:00:00.000Z`);
      qb.andWhere('m.createdAt >= :startDate', { startDate: from });
    }

    const endDate = query.endDate || query.dateTo;
    if (endDate) {
      const to = endDate.includes('T')
        ? new Date(endDate)
        : new Date(`${endDate}T23:59:59.999Z`);
      qb.andWhere('m.createdAt <= :endDate', { endDate: to });
    }

    qb.skip(skip).take(limit);

    const [data, total] = await qb.getManyAndCount();

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
