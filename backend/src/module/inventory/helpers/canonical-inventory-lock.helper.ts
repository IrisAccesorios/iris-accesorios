/**
 * BE-FIX-INV-10: Protocolo Canónico Global de Bloqueo Pesimista Anti-Deadlock
 *
 * Regla de arquitectura obligatoria:
 * Toda transacción que altere o reserve existencias en e-commerce (Orders) o
 * Punto de Venta (Sales / POS) DEBE adquirir los bloqueos pesimistas (SELECT ... FOR UPDATE)
 * exactamente en la misma secuencia canónica global:
 *
 *   branchId (ASC) -> inventoryId (ASC) -> inventoryDetailId / productVariantId (ASC)
 *
 * Prohibido adquirir bloqueos en orden dependiente del cliente o invertir la jerarquía
 * (p. ej. bloquear InventoryDetail antes que Inventory).
 */

import { BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Inventory } from '../entities/inventory.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';

const logger = new Logger('CanonicalInventoryLock');

export interface InventoryLockTarget {
  branchId?: string | null;
  inventoryId: string;
  inventoryDetailId?: string | null;
  productVariantId?: string | null;
  productId?: string | null;
  quantity?: number;
}

export interface CanonicalLockResult {
  inventories: Map<string, Inventory>;
  details: Map<string, InventoryDetail>;
  sortedTargets: InventoryLockTarget[];
}

export interface DeadlockRetryOptions {
  maxRetries?: number;
  initialDelayMs?: number;
  maxDelayMs?: number;
  backoffFactor?: number;
  jitter?: boolean;
}

/**
 * Función de comparación canónica global (branchId -> inventoryId -> detailId/variantId).
 */
export function compareCanonicalLockTargets(
  a: InventoryLockTarget,
  b: InventoryLockTarget,
): number {
  const branchA = a.branchId ?? '';
  const branchB = b.branchId ?? '';
  const branchCmp = branchA.localeCompare(branchB);
  if (branchCmp !== 0) return branchCmp;

  const invA = a.inventoryId ?? '';
  const invB = b.inventoryId ?? '';
  const invCmp = invA.localeCompare(invB);
  if (invCmp !== 0) return invCmp;

  const varA = a.inventoryDetailId ?? a.productVariantId ?? '';
  const varB = b.inventoryDetailId ?? b.productVariantId ?? '';
  return varA.localeCompare(varB);
}

/**
 * Ordena determinísticamente una lista de objetivos de inventario según el orden canónico global.
 */
export function sortCanonicalLockTargets(
  targets: InventoryLockTarget[],
): InventoryLockTarget[] {
  return [...targets].sort(compareCanonicalLockTargets);
}

/**
 * Identifica si un error devuelto por la base de datos es un deadlock (40P01)
 * o fallo de serialización transitoria (40001).
 */
export function isTransientDeadlockError(error: any): boolean {
  if (!error) return false;
  const code = error.code || error.driverError?.code || error.routine;
  if (code === '40P01' || code === '40001') {
    return true;
  }
  const message = String(error.message || '').toLowerCase();
  return (
    message.includes('deadlock detected') ||
    message.includes('could not serialize access')
  );
}

/**
 * Ejecuta una operación con reintento automático bajo retroceso exponencial y jitter
 * exclusivamente para errores transitorios de serialización o interbloqueo (40P01 / 40001).
 */
export async function withDeadlockRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: DeadlockRetryOptions = {},
): Promise<T> {
  const maxRetries = options.maxRetries ?? 3;
  const initialDelayMs = options.initialDelayMs ?? 50;
  const maxDelayMs = options.maxDelayMs ?? 500;
  const backoffFactor = options.backoffFactor ?? 2;
  const jitter = options.jitter ?? true;

  let attempt = 0;

  while (true) {
    try {
      return await operation(attempt);
    } catch (error: any) {
      if (isTransientDeadlockError(error) && attempt < maxRetries) {
        attempt++;
        const backoff = Math.min(
          maxDelayMs,
          initialDelayMs * Math.pow(backoffFactor, attempt - 1),
        );
        const jitterMs = jitter ? Math.random() * (backoff * 0.5) : 0;
        const totalDelay = Math.round(backoff + jitterMs);

        logger.warn(
          `[BE-FIX-INV-10] Deadlock SQL transitorio (${error.code || '40P01'}). Reintentando intento ${attempt}/${maxRetries} tras ${totalDelay}ms...`,
        );

        await new Promise((resolve) => setTimeout(resolve, totalDelay));
        continue;
      }
      throw error;
    }
  }
}

/**
 * Adquiere de forma atómica y ordenada los bloqueos pesimistas (SELECT ... FOR UPDATE)
 * siguiendo la jerarquía estricta:
 *   1. Configurar timeouts transaccionales PostgreSQL (lock_timeout=3s, statement_timeout=10s)
 *   2. Bloquear Inventories padre en orden ASC de inventoryId
 *   3. Bloquear InventoryDetails en orden ASC de inventoryDetailId
 */
export async function acquireCanonicalInventoryLocks(
  manager: EntityManager,
  targets: InventoryLockTarget[],
): Promise<CanonicalLockResult> {
  if (!targets || targets.length === 0) {
    throw new BadRequestException(
      'La lista de recursos a bloquear no puede estar vacía',
    );
  }

  // 1. Configuración de timeouts de PostgreSQL a nivel de transacción
  try {
    if (typeof manager.query === 'function') {
      await manager.query(`SET LOCAL lock_timeout = '3000ms'`);
      await manager.query(`SET LOCAL statement_timeout = '10000ms'`);
    }
  } catch (err: any) {
    // Modo no-postgres o testing mock
    logger.debug(`No se pudo ejecutar SET LOCAL lock_timeout: ${err?.message}`);
  }

  // 2. Ordenar canónicamente los targets
  const sortedTargets = sortCanonicalLockTargets(targets);

  // 3. Extraer IDs únicos ordenados canónicamente
  const distinctInventoryEntries = new Map<
    string,
    { branchId?: string | null; inventoryId: string }
  >();
  const distinctDetailEntries = new Map<string, InventoryLockTarget>();

  for (const t of sortedTargets) {
    if (t.inventoryId && !distinctInventoryEntries.has(t.inventoryId)) {
      distinctInventoryEntries.set(t.inventoryId, {
        branchId: t.branchId,
        inventoryId: t.inventoryId,
      });
    }
    if (
      t.inventoryDetailId &&
      !distinctDetailEntries.has(t.inventoryDetailId)
    ) {
      distinctDetailEntries.set(t.inventoryDetailId, t);
    }
  }

  // Ordenar los inventarios padre por branchId ASC -> inventoryId ASC
  const sortedInventories = [...distinctInventoryEntries.values()].sort(
    (a, b) => {
      const bCmp = (a.branchId ?? '').localeCompare(b.branchId ?? '');
      if (bCmp !== 0) return bCmp;
      return a.inventoryId.localeCompare(b.inventoryId);
    },
  );

  // Ordenar los detalles por branchId ASC -> inventoryId ASC -> detailId ASC
  const sortedDetails = [...distinctDetailEntries.values()].sort(
    compareCanonicalLockTargets,
  );

  const lockedInventories = new Map<string, Inventory>();
  const lockedDetails = new Map<string, InventoryDetail>();

  // 4. Bloquear Inventarios Padre primero (ASC)
  for (const invEntry of sortedInventories) {
    let inventory: Inventory | null = null;
    if (typeof manager.createQueryBuilder === 'function') {
      inventory = await manager
        .createQueryBuilder(Inventory, 'inv')
        .setLock('pessimistic_write')
        .where('inv.id = :id', { id: invEntry.inventoryId })
        .getOne();
    } else if (typeof manager.findOne === 'function') {
      inventory = await manager.findOne(Inventory, {
        where: { id: invEntry.inventoryId } as any,
        lock: { mode: 'pessimistic_write' },
      });
    }

    if (!inventory) {
      throw new NotFoundException(
        `Inventario con ID ${invEntry.inventoryId} no encontrado para bloqueo pesimista`,
      );
    }
    lockedInventories.set(invEntry.inventoryId, inventory);
    if (inventory.id) {
      lockedInventories.set(inventory.id, inventory);
    }
  }

  // 5. Bloquear Detalles de Inventario después (ASC)
  for (const detEntry of sortedDetails) {
    let detail: InventoryDetail | null = null;
    if (typeof manager.createQueryBuilder === 'function') {
      detail = await manager
        .createQueryBuilder(InventoryDetail, 'det')
        .setLock('pessimistic_write')
        .where('det.id = :id', { id: detEntry.inventoryDetailId })
        .getOne();
    } else if (typeof manager.findOne === 'function') {
      detail = await manager.findOne(InventoryDetail, {
        where: { id: detEntry.inventoryDetailId } as any,
        lock: { mode: 'pessimistic_write' },
      });
    }

    if (!detail) {
      throw new NotFoundException(
        `Detalle de inventario con ID ${detEntry.inventoryDetailId} no encontrado para bloqueo pesimista`,
      );
    }
    if (detEntry.inventoryDetailId) {
      lockedDetails.set(detEntry.inventoryDetailId, detail);
    }
    if (detail.id) {
      lockedDetails.set(detail.id, detail);
    }
  }

  return {
    inventories: lockedInventories,
    details: lockedDetails,
    sortedTargets,
  };
}
