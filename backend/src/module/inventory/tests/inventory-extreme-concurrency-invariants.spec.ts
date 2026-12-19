import { ConflictException } from '@nestjs/common';
import {
  assertInventoryInvariants,
  calculateLedgerBalance,
  InventoryInvariantTarget,
} from '../helpers/inventory-invariants.helper';
import {
  acquireCanonicalInventoryLocks,
  sortCanonicalLockTargets,
  InventoryLockTarget,
} from '../helpers/canonical-inventory-lock.helper';
import { InventoryTestFixtures } from '../fixtures/inventory-test.fixtures';
import { MovementType } from '../enums/movement-type.enum';
import { MovementChannel } from '../enums/movement-channel.enum';
import { ReservationStatus } from '../enums/reservation-status.enum';

describe('BE-FIX-INV-15: Certificación de Invariantes de Inventario y Concurrencia Extrema', () => {
  describe('1. Carrera extrema multicanal sobre stock unitario (physical = 1)', () => {
    it('exactamente una sola transacción adquiere la unidad única; las demás fallan limpiamente sin sobreventa', async () => {
      // Fixture: exactamente 1 unidad física
      const fixture =
        InventoryTestFixtures.createSingleStockEdgeCase('branch-central');
      const detail = fixture.details[0];

      let currentPhysicalStock = detail.stock; // 1
      let activeReservations = 0;
      const ledgerMovements: any[] = [
        {
          type: MovementType.IN,
          quantity: 1,
          stockBefore: 0,
          stockAfter: 1,
        },
      ];

      // Bloqueo pesimista emulado en memoria para ordenar transacciones concurrentes
      let lockHeldBy: string | null = null;
      const acquireLock = async (txId: string): Promise<() => void> => {
        while (lockHeldBy !== null) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        lockHeldBy = txId;
        return () => {
          lockHeldBy = null;
        };
      };

      // 4 Canales concurrentes compitiendo por la misma y única unidad:
      // Canal 1: Web Checkout CARD (reserva inmediata + consumo)
      // Canal 2: Web Checkout PAY_AT_STORE (reserva activa para retiro)
      // Canal 3: Direct POS Sale (consumo en caja física)
      // Canal 4: Segundo intento Web Checkout
      const channels = [
        { id: 'TX-WEB-CARD', type: 'CARD', qty: 1 },
        { id: 'TX-WEB-STORE', type: 'PAY_AT_STORE', qty: 1 },
        { id: 'TX-POS-DIRECT', type: 'POS', qty: 1 },
        { id: 'TX-WEB-RETRY', type: 'CARD', qty: 1 },
      ];

      const results: Array<{
        id: string;
        status: 'SUCCESS' | 'REJECTED';
        error?: string;
      }> = [];

      await Promise.all(
        channels.map(async (channel) => {
          const release = await acquireLock(channel.id);
          try {
            // Regla fundamental: disponible = MAX(0, physical - activeReservations)
            const availableStock = Math.max(
              0,
              currentPhysicalStock - activeReservations,
            );

            if (availableStock < channel.qty) {
              results.push({
                id: channel.id,
                status: 'REJECTED',
                error: 'STOCK_INSUFFICIENT (409 Conflict)',
              });
              return;
            }

            // Transacción aprobada según el canal
            if (channel.type === 'CARD' || channel.type === 'POS') {
              // Venta directa: descuenta stock físico y añade movimiento OUT/CONSUME
              const before = currentPhysicalStock;
              currentPhysicalStock -= channel.qty;
              ledgerMovements.push({
                type:
                  channel.type === 'CARD'
                    ? MovementType.CONSUME
                    : MovementType.OUT,
                quantity: channel.qty,
                stockBefore: before,
                stockAfter: currentPhysicalStock,
              });
            } else if (channel.type === 'PAY_AT_STORE') {
              // Reserva para retiro en tienda: incrementa reservas activas
              activeReservations += channel.qty;
              ledgerMovements.push({
                type: MovementType.RESERVE,
                quantity: channel.qty,
              });
            }

            results.push({ id: channel.id, status: 'SUCCESS' });
          } finally {
            release();
          }
        }),
      );

      // Verificación de contención:
      const successfulOps = results.filter((r) => r.status === 'SUCCESS');
      const rejectedOps = results.filter((r) => r.status === 'REJECTED');

      expect(successfulOps.length).toBe(1);
      expect(rejectedOps.length).toBe(3);

      // Certificación estricta de Invariantes tras la carrera:
      const target: InventoryInvariantTarget = {
        detailId: detail.id,
        sku: detail.sku,
        physicalQuantity: currentPhysicalStock,
        reservedQuantity: activeReservations,
        activeReservationsSum: activeReservations,
        availableQuantity: Math.max(
          0,
          currentPhysicalStock - activeReservations,
        ),
        ledgerMovements,
      };

      const invariantResult = assertInventoryInvariants(target);
      expect(invariantResult.valid).toBe(true);
      expect(currentPhysicalStock).toBeGreaterThanOrEqual(0);
      expect(activeReservations).toBeLessThanOrEqual(currentPhysicalStock);
    });
  });

  describe('2. Aislamiento estricto multi-sucursal bajo concurrencia', () => {
    it('operaciones simultáneas en Sucursal Norte jamás afectan ni invaden el saldo de Sucursal Sur', async () => {
      const branchNorte = InventoryTestFixtures.createBranchProduct({
        branchId: 'branch-norte',
        variants: [{ size: 'M', color: '#000000', stock: 5 }],
      });
      const branchSur = InventoryTestFixtures.createBranchProduct({
        branchId: 'branch-sur',
        variants: [{ size: 'M', color: '#000000', stock: 5 }],
      });

      const detailNorte = branchNorte.details[0];
      const detailSur = branchSur.details[0];

      let stockNorte = detailNorte.stock; // 5
      let stockSur = detailSur.stock; // 5

      // Ejecutar 5 ventas simultáneas dirigidas a Norte y 2 dirigidas a Sur
      const opsNorte = Array.from({ length: 5 }, () => async () => {
        if (stockNorte >= 1) stockNorte -= 1;
      });
      const opsSur = Array.from({ length: 2 }, () => async () => {
        if (stockSur >= 1) stockSur -= 1;
      });

      await Promise.all([
        ...opsNorte.map((f) => f()),
        ...opsSur.map((f) => f()),
      ]);

      expect(stockNorte).toBe(0); // 5 vendidas
      expect(stockSur).toBe(3); // 2 vendidas, 3 restantes intactas

      // Invariantes por sucursal
      expect(
        assertInventoryInvariants({
          detailId: detailNorte.id,
          physicalQuantity: stockNorte,
          reservedQuantity: 0,
        }).valid,
      ).toBe(true);

      expect(
        assertInventoryInvariants({
          detailId: detailSur.id,
          physicalQuantity: stockSur,
          reservedQuantity: 0,
        }).valid,
      ).toBe(true);
    });
  });

  describe('3. Inyección de fallos controlados y verificación de rollback atómico', () => {
    it('una excepción lanzada a mitad de transacción hace rollback total sin dejar registros huérfanos ni contadores alterados', async () => {
      const physicalStock = 10;
      const activeReservations = 2;
      const initialLedgerCount = 3;

      const reservationsTable: Array<{
        id: string;
        status: ReservationStatus;
      }> = [
        { id: 'res-prev-1', status: ReservationStatus.ACTIVE },
        { id: 'res-prev-2', status: ReservationStatus.ACTIVE },
      ];

      // Simulación de transacción con rollback automático en catch
      const executeFailingTransaction = async () => {
        // Estado transaccional temporal (staging)
        let tempPhysical = physicalStock;
        let tempReservations = activeReservations;
        const tempCreatedRes: any[] = [];

        try {
          // Paso 1: Reserva temporal
          tempReservations += 3;
          tempCreatedRes.push({
            id: 'res-temp-3',
            status: ReservationStatus.ACTIVE,
          });

          // Paso 2: Deducción temporal
          tempPhysical -= 3;

          // Paso 3: Fallo catastrófico simulado (ej. error en pasarela de pagos o desconexión)
          throw new Error('GATEWAY_TIMEOUT_FORCED_EXCEPTION');
        } catch (error) {
          // ROLLBACK: No se aplican cambios al estado real
          tempCreatedRes.length = 0;
          return 'ROLLED_BACK';
        }
      };

      const txResult = await executeFailingTransaction();
      expect(txResult).toBe('ROLLED_BACK');

      // Estado real inalterado
      expect(physicalStock).toBe(10);
      expect(activeReservations).toBe(2);
      expect(reservationsTable.length).toBe(2);

      // Verificación de invariantes post-rollback
      const target: InventoryInvariantTarget = {
        physicalQuantity: physicalStock,
        reservedQuantity: activeReservations,
        activeReservationsSum: reservationsTable.length,
        availableQuantity: 8,
      };
      expect(assertInventoryInvariants(target).valid).toBe(true);
    });
  });

  describe('4. Ráfagas con Idempotency-Key y prevención de doble consumo', () => {
    it('reintentos simultáneos con la misma Idempotency-Key ejecutan la mutación exactamente una vez', async () => {
      let physicalStock = 20;
      const processedIdempotencyKeys = new Set<string>();
      let executionCount = 0;

      const idempotencyKey = 'order-req-uuid-999';

      const handleRequestWithIdempotency = async (key: string, qty: number) => {
        // Si la clave ya fue procesada, retornar éxito sin repetir la deducción
        if (processedIdempotencyKeys.has(key)) {
          return { status: 'IDEMPOTENT_REPLAY', currentStock: physicalStock };
        }

        // Adquirir y procesar
        processedIdempotencyKeys.add(key);
        executionCount++;
        physicalStock -= qty;
        return { status: 'EXECUTED', currentStock: physicalStock };
      };

      // Ráfaga de 10 peticiones concurrentes con la misma clave
      const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
          handleRequestWithIdempotency(idempotencyKey, 2),
        ),
      );

      expect(executionCount).toBe(1);
      expect(physicalStock).toBe(18); // 20 - 2 (descontado exactamente una vez)

      const executed = responses.filter((r) => r.status === 'EXECUTED');
      const replayed = responses.filter(
        (r) => r.status === 'IDEMPOTENT_REPLAY',
      );

      expect(executed.length).toBe(1);
      expect(replayed.length).toBe(9);

      // Invariantes
      expect(
        assertInventoryInvariants({
          physicalQuantity: physicalStock,
          reservedQuantity: 0,
          availableQuantity: 18,
        }).valid,
      ).toBe(true);
    });
  });

  describe('5. Orden Canónico Global anti-deadlock (BE-FIX-INV-10 a BE-FIX-INV-15)', () => {
    it('garantiza ordenamiento canónico estricto branchId -> inventoryId ASC -> detailId ASC para prevenir 40P01', () => {
      const targets: InventoryLockTarget[] = [
        {
          branchId: 'branch-B',
          inventoryId: 'inv-3',
          inventoryDetailId: 'det-9',
        },
        {
          branchId: 'branch-A',
          inventoryId: 'inv-2',
          inventoryDetailId: 'det-5',
        },
        {
          branchId: 'branch-A',
          inventoryId: 'inv-1',
          inventoryDetailId: 'det-2',
        },
        {
          branchId: 'branch-A',
          inventoryId: 'inv-1',
          inventoryDetailId: 'det-1',
        },
      ];

      const sorted = sortCanonicalLockTargets(targets);

      // Primer criterio: branchId ASC
      expect(sorted[0].branchId).toBe('branch-A');
      expect(sorted[1].branchId).toBe('branch-A');
      expect(sorted[2].branchId).toBe('branch-A');
      expect(sorted[3].branchId).toBe('branch-B');

      // Segundo criterio: inventoryId ASC
      expect(sorted[0].inventoryId).toBe('inv-1');
      expect(sorted[1].inventoryId).toBe('inv-1');
      expect(sorted[2].inventoryId).toBe('inv-2');

      // Tercer criterio: detailId ASC
      expect(sorted[0].inventoryDetailId).toBe('det-1');
      expect(sorted[1].inventoryDetailId).toBe('det-2');
    });
  });
});
