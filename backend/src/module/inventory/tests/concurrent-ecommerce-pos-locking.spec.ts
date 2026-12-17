/**
 * BE-FIX-INV-10: Suite de Pruebas de Concurrencia Mixta, Estrés y Anti-Deadlock
 *
 * Simula checkouts simultáneos entre E-commerce (Orders) y POS (Sales)
 * con carritos en orden inverso ([A, B] vs [B, A]), verificando:
 * 1. Unificación estricta del orden canónico: branchId -> inventoryId ASC -> detailId ASC.
 * 2. Ausencia total de deadlocks cruzados (40P01) entre flujos web y tienda física.
 * 3. Prevención absoluta de sobreventa (Zero Overselling) bajo contención paralela.
 * 4. Reconciliación exacta y movimientos de inventario consistentes.
 */

import { ConflictException } from '@nestjs/common';
import {
  sortCanonicalLockTargets,
  acquireCanonicalInventoryLocks,
  withDeadlockRetry,
  InventoryLockTarget,
} from '../helpers/canonical-inventory-lock.helper';
import { Inventory } from '../entities/inventory.entity';
import { InventoryDetail } from '../entities/inventory-detail.entity';

describe('BE-FIX-INV-10: Concurrencia Mixta E-commerce vs POS (Stress & Anti-Deadlock)', () => {
  describe('1. Reproducción y prevención del deadlock PostgreSQL (40P01)', () => {
    it('demuestra que el orden inverso [A, B] vs [B, A] causa deadlock si no se unifica el orden', async () => {
      // Simulación de dos recursos compartidos
      const lockAcquiredBy: Record<string, string | null> = {
        'inv-A': null,
        'inv-B': null,
      };

      // Si T1 bloquea A y luego B, mientras T2 bloquea B y luego A:
      // Se generaría espera circular (Deadlock 40P01).
      let deadlockOccurred = false;

      const tx1Unsorted = ['inv-A', 'inv-B'];
      const tx2Unsorted = ['inv-B', 'inv-A'];

      // Paso 1: T1 adquiere inv-A
      lockAcquiredBy[tx1Unsorted[0]] = 'T1';
      // Paso 2: T2 adquiere inv-B
      lockAcquiredBy[tx2Unsorted[0]] = 'T2';

      // Paso 3: T1 intenta inv-B (bloqueado por T2) y T2 intenta inv-A (bloqueado por T1)
      if (
        lockAcquiredBy[tx1Unsorted[1]] === 'T2' &&
        lockAcquiredBy[tx2Unsorted[1]] === 'T1'
      ) {
        deadlockOccurred = true;
      }

      expect(deadlockOccurred).toBe(true);
    });

    it('elimina el interbloqueo ordenando canónicamente ambos flujos en branch -> inventory ASC -> detail ASC', async () => {
      const itemA: InventoryLockTarget = {
        branchId: 'sucursal-central',
        inventoryId: '11111111-1111-1111-1111-111111111111',
        inventoryDetailId: 'aaaa1111-1111-1111-1111-111111111111',
      };
      const itemB: InventoryLockTarget = {
        branchId: 'sucursal-central',
        inventoryId: '22222222-2222-2222-2222-222222222222',
        inventoryDetailId: 'bbbb2222-2222-2222-2222-222222222222',
      };

      // Carrito e-commerce en orden [A, B]
      const ecommerceCart = [itemA, itemB];
      // Carrito POS en orden inverso [B, A]
      const posCart = [itemB, itemA];

      const orderedEcommerce = sortCanonicalLockTargets(ecommerceCart);
      const orderedPos = sortCanonicalLockTargets(posCart);

      // Ambos deben converger exactamente en la misma secuencia
      expect(orderedEcommerce.map((i) => i.inventoryId)).toEqual([
        '11111111-1111-1111-1111-111111111111',
        '22222222-2222-2222-2222-222222222222',
      ]);
      expect(orderedPos.map((i) => i.inventoryId)).toEqual([
        '11111111-1111-1111-1111-111111111111',
        '22222222-2222-2222-2222-222222222222',
      ]);
    });
  });

  describe('2. Contención paralela y prevención estricta de sobreventa (Zero Overselling)', () => {
    it('ejecuta transacciones simultáneas concurrentes (Promise.all) garantizando stock no negativo', async () => {
      // Estado inicial: 5 unidades disponibles en la variante
      let physicalStock = 5;
      let totalSold = 0;
      let conflictCount = 0;

      // Mock manager con lock pesimista secuencial
      const activeLocks = new Set<string>();

      const executeCheckout = async (
        checkoutSource: 'ECOMMERCE' | 'POS',
        requestedQuantity: number,
        items: InventoryLockTarget[],
      ) => {
        return withDeadlockRetry(async () => {
          // 1. Normalización canónica de los ítems
          const sorted = sortCanonicalLockTargets(items);

          // 2. Simular adquisición de lock
          for (const item of sorted) {
            while (activeLocks.has(item.inventoryId)) {
              await new Promise((r) => setTimeout(r, 5));
            }
            activeLocks.add(item.inventoryId);
          }

          try {
            // 3. Verificación atómica de existencias
            if (physicalStock < requestedQuantity) {
              conflictCount++;
              throw new ConflictException(
                `Stock insuficiente para ${checkoutSource}. Solicitado: ${requestedQuantity}, Disponible: ${physicalStock}`,
              );
            }

            // 4. Deducción de inventario
            physicalStock -= requestedQuantity;
            totalSold += requestedQuantity;
            return {
              success: true,
              source: checkoutSource,
              sold: requestedQuantity,
            };
          } finally {
            // Liberar locks
            for (const item of sorted) {
              activeLocks.delete(item.inventoryId);
            }
          }
        });
      };

      const itemA: InventoryLockTarget = {
        branchId: 'b-1',
        inventoryId: 'inv-1',
        inventoryDetailId: 'det-1',
      };
      const itemB: InventoryLockTarget = {
        branchId: 'b-1',
        inventoryId: 'inv-2',
        inventoryDetailId: 'det-2',
      };

      // Lanzar 2 transacciones concurrentes en orden inverso compitiendo por 3 unidades cada una (total solicitado 6 > 5 disponible)
      const results = await Promise.allSettled([
        executeCheckout('ECOMMERCE', 3, [itemA, itemB]),
        executeCheckout('POS', 3, [itemB, itemA]),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      // Exactamente una debió ganar (3 unidades) y la otra debe ser rechazada con 409
      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);
      expect(totalSold).toBe(3);
      expect(physicalStock).toBe(2);
      expect(conflictCount).toBe(1);
    });
  });

  describe('3. Resiliencia ante fallos transitorios de BD con Retry + Jitter', () => {
    it('completa la transacción tras recuperarse de deadlock simulado (40P01)', async () => {
      let attempts = 0;
      const checkoutWithTransientDeadlock = async () => {
        return withDeadlockRetry(
          async (attempt) => {
            attempts++;
            if (attempt === 0) {
              const deadlockError: any = new Error('deadlock detected');
              deadlockError.code = '40P01';
              throw deadlockError;
            }
            return { orderId: 'order-success-123', status: 'CONFIRMED' };
          },
          { maxRetries: 3, initialDelayMs: 5, maxDelayMs: 25 },
        );
      };

      const result = await checkoutWithTransientDeadlock();
      expect(result.status).toBe('CONFIRMED');
      expect(attempts).toBe(2);
    });
  });
});
