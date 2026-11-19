import {
  assertInventoryInvariants,
  assertDatabaseInventoryInvariants,
  calculateLedgerBalance,
  InventoryInvariantError,
  InventoryInvariantTarget,
} from '../helpers/inventory-invariants.helper';
import { MovementType } from '../enums/movement-type.enum';

describe('Inventory Invariants Helper - Validación de las 5 Reglas Fundamentales (BE-FIX-INV-15)', () => {
  describe('Fase RED: Verificación de Invariantes y detección de anomalías', () => {
    it('debe validar exitosamente cuando se cumplen los 5 invariantes contables y de existencias', () => {
      // 10 unidades físicas ingresadas en el ledger
      // 3 unidades reservadas activas
      // 7 unidades disponibles (10 - 3)
      const target: InventoryInvariantTarget = {
        detailId: 'det-1',
        sku: 'SKU-SHIRT-M-BLACK',
        physicalQuantity: 10,
        reservedQuantity: 3,
        activeReservationsSum: 3,
        availableQuantity: 7,
        ledgerBalance: 10,
        ledgerMovements: [
          { type: MovementType.IN, quantity: 15 },
          { type: MovementType.OUT, quantity: 5 },
        ],
      };

      const result = assertInventoryInvariants(target);
      expect(result.valid).toBe(true);
      expect(result.violations.length).toBe(0);
    });

    it('Invariante 1: debe detectar y rechazar stock físico negativo (physicalQuantity < 0)', () => {
      const target: InventoryInvariantTarget = {
        physicalQuantity: -2,
        reservedQuantity: 0,
        availableQuantity: 0,
      };

      expect(() => assertInventoryInvariants(target)).toThrow(
        InventoryInvariantError,
      );

      const result = assertInventoryInvariants(target, false);
      expect(result.valid).toBe(false);
      expect(
        result.violations.some((v) => v.code === 'PHYSICAL_NEGATIVE'),
      ).toBe(true);
    });

    it('Invariante 2a: debe detectar y rechazar reservas negativas (reservedQuantity < 0)', () => {
      const target: InventoryInvariantTarget = {
        physicalQuantity: 10,
        reservedQuantity: -1,
      };

      const result = assertInventoryInvariants(target, false);
      expect(result.valid).toBe(false);
      expect(
        result.violations.some((v) => v.code === 'RESERVED_NEGATIVE'),
      ).toBe(true);
    });

    it('Invariante 2b: debe detectar desfase entre el contador de reservas y la suma de reservas activas vigentes', () => {
      const target: InventoryInvariantTarget = {
        physicalQuantity: 10,
        reservedQuantity: 5,
        activeReservationsSum: 3, // Incoherencia: el acumulador dice 5 pero la suma de filas dice 3
      };

      const result = assertInventoryInvariants(target, false);
      expect(result.valid).toBe(false);
      expect(
        result.violations.some((v) => v.code === 'RESERVATIONS_SUM_MISMATCH'),
      ).toBe(true);
    });

    it('Invariante 3: debe detectar sobreventa cuando las reservas superan el stock físico (reservedQuantity > physicalQuantity)', () => {
      const target: InventoryInvariantTarget = {
        physicalQuantity: 4,
        reservedQuantity: 6, // Reservas superan el físico
        activeReservationsSum: 6,
      };

      const result = assertInventoryInvariants(target, false);
      expect(result.valid).toBe(false);
      expect(
        result.violations.some((v) => v.code === 'RESERVED_EXCEEDS_PHYSICAL'),
      ).toBe(true);
    });

    it('Invariante 4: debe detectar inconsistencia en el stock disponible (availQuantity != physical - reserved)', () => {
      const target: InventoryInvariantTarget = {
        physicalQuantity: 10,
        reservedQuantity: 4,
        availableQuantity: 8, // Esperado: 6 (10 - 4), pero reporta 8
      };

      const result = assertInventoryInvariants(target, false);
      expect(result.valid).toBe(false);
      expect(
        result.violations.some((v) => v.code === 'AVAILABLE_MISMATCH'),
      ).toBe(true);
    });

    it('Invariante 5: debe detectar discrepancia entre el stock persistido y la suma histórica del ledger', () => {
      const target: InventoryInvariantTarget = {
        physicalQuantity: 12,
        reservedQuantity: 0,
        ledgerMovements: [
          { type: MovementType.IN, quantity: 20 },
          { type: MovementType.CONSUME, quantity: 10 }, // Saldo esperado = 10, pero physical = 12
        ],
      };

      const result = assertInventoryInvariants(target, false);
      expect(result.valid).toBe(false);
      expect(result.violations.some((v) => v.code === 'LEDGER_MISMATCH')).toBe(
        true,
      );
    });

    it('calculateLedgerBalance: calcula algebraicamente entradas, salidas, consumos y ajustes con stockBefore/stockAfter', () => {
      const balance = calculateLedgerBalance([
        { type: MovementType.IN, quantity: 100 },
        { type: MovementType.OUT, quantity: 20 },
        { type: MovementType.CONSUME, quantity: 15 },
        {
          type: MovementType.ADJUST,
          quantity: 5,
          stockBefore: 65,
          stockAfter: 70,
        }, // +5 neto
        { type: MovementType.RESERVE, quantity: 10 }, // Lógico, no altera físico
        { type: MovementType.RELEASE, quantity: 5 }, // Lógico, no altera físico
      ]);

      // 100 - 20 - 15 + 5 = 70
      expect(balance).toBe(70);
    });

    it('assertDatabaseInventoryInvariants: reporta violación si el detalle no existe en base de datos', async () => {
      const mockDataSource: any = {
        getRepository: jest.fn().mockReturnValue({
          findOne: jest.fn().mockResolvedValue(null),
        }),
      };

      const result = await assertDatabaseInventoryInvariants(
        mockDataSource,
        'non-existent-uuid',
        false,
      );
      expect(result.valid).toBe(false);
      expect(
        result.violations.some((v) =>
          v.message.includes('InventoryDetail no encontrado'),
        ),
      ).toBe(true);
    });
  });
});

