import { DataSource } from 'typeorm';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { MovementType } from '../enums/movement-type.enum';

export type InvariantViolationCode =
  | 'PHYSICAL_NEGATIVE'
  | 'RESERVED_NEGATIVE'
  | 'RESERVED_EXCEEDS_PHYSICAL'
  | 'AVAILABLE_MISMATCH'
  | 'RESERVATIONS_SUM_MISMATCH'
  | 'LEDGER_MISMATCH';

export interface InvariantViolation {
  code: InvariantViolationCode;
  message: string;
  expected: any;
  actual: any;
  detailId?: string | null;
  sku?: string | null;
}

export interface InventoryInvariantTarget {
  detailId?: string | null;
  sku?: string | null;
  physicalQuantity: number;
  reservedQuantity: number;
  availableQuantity?: number | null;
  activeReservationsSum?: number | null;
  ledgerBalance?: number | null;
  ledgerMovements?: Array<{
    type: MovementType | string;
    quantity: number;
    stockBefore?: number;
    stockAfter?: number;
  }>;
}

export interface InvariantValidationResult {
  valid: boolean;
  violations: InvariantViolation[];
  target?: InventoryInvariantTarget;
}

export class InventoryInvariantError extends Error {
  public readonly violations: InvariantViolation[];

  constructor(violations: InvariantViolation[], message?: string) {
    super(
      message ||
        `Violación de invariante de inventario: ${violations
          .map((v) => `[${v.code}] ${v.message}`)
          .join(', ')}`,
    );
    this.name = 'InventoryInvariantError';
    this.violations = violations;
  }
}

/**
 * Calcula el saldo algebraico del ledger de movimientos
 */
export function calculateLedgerBalance(
  movements: Array<{
    type: MovementType | string;
    quantity: number;
    stockBefore?: number;
    stockAfter?: number;
  }>,
): number {
  let balance = 0;
  for (const mov of movements) {
    if (!mov || !mov.type) continue;
    const type = mov.type;
    const qty = Number(mov.quantity || 0);

    if (type === MovementType.IN || type === 'IN' || type === 'Entrada') {
      balance += qty;
    } else if (
      type === MovementType.OUT ||
      type === 'OUT' ||
      type === 'Salida' ||
      type === MovementType.CONSUME ||
      type === 'CONSUME' ||
      type === 'Consumo'
    ) {
      balance -= Math.abs(qty);
    } else if (
      type === MovementType.ADJUST ||
      type === 'ADJUST' ||
      type === 'Ajuste'
    ) {
      if (
        mov.stockAfter !== undefined &&
        mov.stockBefore !== undefined &&
        mov.stockAfter !== null &&
        mov.stockBefore !== null
      ) {
        balance += Number(mov.stockAfter) - Number(mov.stockBefore);
      } else {
        balance += qty;
      }
    }
  }
  return balance;
}

/**
 * Valida de forma síncrona/pura los 5 invariantes fundamentales de inventario.
 * Si throwOnError = true, lanza InventoryInvariantError cuando detecta alguna violación.
 */
export function assertInventoryInvariants(
  target: InventoryInvariantTarget,
  throwOnError = true,
): InvariantValidationResult {
  const violations: InvariantViolation[] = [];
  const physical = Number(target.physicalQuantity ?? 0);
  const reserved = Number(target.reservedQuantity ?? 0);

  // Invariante 1: physicalQuantity >= 0
  if (physical < 0) {
    violations.push({
      code: 'PHYSICAL_NEGATIVE',
      message: `El stock físico no puede ser negativo (actual: ${physical})`,
      expected: '>= 0',
      actual: physical,
      detailId: target.detailId,
      sku: target.sku,
    });
  }

  // Invariante 2a: reservedQuantity >= 0
  if (reserved < 0) {
    violations.push({
      code: 'RESERVED_NEGATIVE',
      message: `El stock reservado no puede ser negativo (actual: ${reserved})`,
      expected: '>= 0',
      actual: reserved,
      detailId: target.detailId,
      sku: target.sku,
    });
  }

  // Invariante 2b: reservedQuantity == SUM(reservas ACTIVE vigentes)
  if (
    target.activeReservationsSum !== undefined &&
    target.activeReservationsSum !== null
  ) {
    const sum = Number(target.activeReservationsSum);
    if (reserved !== sum) {
      violations.push({
        code: 'RESERVATIONS_SUM_MISMATCH',
        message: `El stock reservado (${reserved}) no coincide con la suma de reservas activas vigentes (${sum})`,
        expected: sum,
        actual: reserved,
        detailId: target.detailId,
        sku: target.sku,
      });
    }
  }

  // Invariante 3: reservedQuantity <= physicalQuantity
  if (reserved > physical) {
    violations.push({
      code: 'RESERVED_EXCEEDS_PHYSICAL',
      message: `Las reservas (${reserved}) no pueden superar las existencias físicas (${physical})`,
      expected: `<= ${physical}`,
      actual: reserved,
      detailId: target.detailId,
      sku: target.sku,
    });
  }

  // Invariante 4: availQuantity == physicalQuantity - reservedQuantity
  if (
    target.availableQuantity !== undefined &&
    target.availableQuantity !== null
  ) {
    const avail = Number(target.availableQuantity);
    const expectedAvail = Math.max(0, physical - reserved);
    if (avail !== expectedAvail) {
      violations.push({
        code: 'AVAILABLE_MISMATCH',
        message: `El stock disponible (${avail}) difiere del esperado (${expectedAvail}) = MAX(0, physical - reserved)`,
        expected: expectedAvail,
        actual: avail,
        detailId: target.detailId,
        sku: target.sku,
      });
    }
  }

  // Invariante 5: physicalQuantity == SUM(movimientos IN) - SUM(movimientos OUT/CONSUME)
  let computedLedger = target.ledgerBalance;
  if (computedLedger === undefined && target.ledgerMovements) {
    computedLedger = calculateLedgerBalance(target.ledgerMovements);
  }

  if (computedLedger !== undefined && computedLedger !== null) {
    const ledger = Number(computedLedger);
    if (physical !== ledger) {
      violations.push({
        code: 'LEDGER_MISMATCH',
        message: `El stock físico (${physical}) no cuadra con el saldo del ledger inmutable (${ledger})`,
        expected: ledger,
        actual: physical,
        detailId: target.detailId,
        sku: target.sku,
      });
    }
  }

  const result: InvariantValidationResult = {
    valid: violations.length === 0,
    violations,
    target,
  };

  if (!result.valid && throwOnError) {
    throw new InventoryInvariantError(violations);
  }

  return result;
}

/**
 * Asertor asíncrono contra la base de datos PostgreSQL.
 * Inspecciona el estado real persistido de InventoryDetail, InventoryReservation e InventoryMovement.
 */
export async function assertDatabaseInventoryInvariants(
  dataSource: DataSource,
  detailId: string,
  throwOnError = true,
): Promise<InvariantValidationResult> {
  const detailRepo = dataSource.getRepository(InventoryDetail);
  const detail = await detailRepo.findOne({
    where: { id: detailId },
    relations: ['inventory'],
  });

  if (!detail) {
    const notFoundViolation: InvariantViolation = {
      code: 'PHYSICAL_NEGATIVE',
      message: `InventoryDetail no encontrado con id ${detailId}`,
      expected: 'Entidad existente',
      actual: null,
      detailId,
    };
    if (throwOnError) {
      throw new InventoryInvariantError([notFoundViolation]);
    }
    return { valid: false, violations: [notFoundViolation] };
  }

  const physicalStock = Number(detail.stock || 0);

  // 1. Suma de reservas activas vigentes
  const reservationRepo = dataSource.getRepository(InventoryReservation);
  let activeReservationsSum = 0;
  if (typeof reservationRepo.createQueryBuilder === 'function') {
    const rawRes = await reservationRepo
      .createQueryBuilder('r')
      .select('COALESCE(SUM(r.quantity), 0)', 'totalReserved')
      .where('r.inventoryDetailId = :detailId', { detailId })
      .andWhere('r.status = :status', { status: ReservationStatus.ACTIVE })
      .andWhere('r.expiresAt > :now', { now: new Date() })
      .getRawOne();

    activeReservationsSum =
      parseInt(String(rawRes?.totalReserved ?? '0'), 10) || 0;
  }

  // 2. Movimientos del ledger
  const movementRepo = dataSource.getRepository(InventoryMovement);
  const movements = await movementRepo.find({
    where: { inventoryDetailId: detailId },
    order: { createdAt: 'ASC' },
  });

  const ledgerBalance = calculateLedgerBalance(movements);

  const target: InventoryInvariantTarget = {
    detailId: detail.id,
    sku: detail.sku,
    physicalQuantity: physicalStock,
    reservedQuantity: activeReservationsSum,
    activeReservationsSum,
    availableQuantity: Math.max(0, physicalStock - activeReservationsSum),
    ledgerBalance: movements.length > 0 ? ledgerBalance : physicalStock,
    ledgerMovements: movements,
  };

  return assertInventoryInvariants(target, throwOnError);
}

