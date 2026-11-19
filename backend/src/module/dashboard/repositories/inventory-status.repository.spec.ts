import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  InventoryStatusRepository,
  RawInventoryTrafficLightRow,
} from './inventory-status.repository';

describe('InventoryStatusRepository - Agregación Multi-almacén & Regla snapshotAsOf', () => {
  let repository: InventoryStatusRepository;
  let dataSourceMock: { query: jest.Mock };

  beforeEach(async () => {
    dataSourceMock = {
      query: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryStatusRepository,
        {
          provide: DataSource,
          useValue: dataSourceMock,
        },
      ],
    }).compile();

    repository = module.get<InventoryStatusRepository>(
      InventoryStatusRepository,
    );
  });

  describe('Consulta SQL CTE y Agregación Multi-almacén Anti-duplicados', () => {
    it('debe contener CTE de preagregación por variante para evitar duplicación por sub-ubicaciones o pasillos', () => {
      const sql = InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL;
      expect(sql).toContain('WITH preaggregated_variants_cte AS (');
      expect(sql).toContain('GROUP BY id.id, id.inventory_id, id.sku');
    });

    it('debe contener la deducción matemática de reservas vivas: available = GREATEST(0, onHand - reserved)', () => {
      const sql = InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL;
      expect(sql).toContain('active_reservations_cte AS (');
      expect(sql).toContain("ir.status = 'ACTIVE'");
      expect(sql).toContain('ir.expires_at > NOW()');
      expect(sql).toContain(
        'GREATEST(0, pv.on_hand_stock - COALESCE(arc.reserved_quantity, 0)) AS available_stock',
      );
    });

    it('debe aplicar los umbrales canónicos de la US-53 (> 30 verde, 11-30 amarillo, <= 10 rojo)', () => {
      const sql = InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL;
      expect(sql).toContain(
        'COUNT(CASE WHEN va.available_stock > 30 THEN 1 END)::integer AS "greenCount"',
      );
      expect(sql).toContain(
        'COUNT(CASE WHEN va.available_stock >= 11 AND va.available_stock <= 30 THEN 1 END)::integer AS "yellowCount"',
      );
      expect(sql).toContain(
        'COUNT(CASE WHEN va.available_stock <= 10 THEN 1 END)::integer AS "redCount"',
      );
    });

    it('debe excluir productos con baja lógica (soft-delete) del semáforo activo', () => {
      const sql = InventoryStatusRepository.INVENTORY_TRAFFIC_LIGHT_SQL;
      expect(sql).toContain('WHERE inv.deleted_at IS NULL');
    });
  });

  describe('Garantía de Tiempo Real (snapshotAsOf)', () => {
    it('debe retornar el timestamp actual exacto en snapshotAsOf y certificar que es tiempo real', async () => {
      const mockRawRow: RawInventoryTrafficLightRow = {
        greenCount: 45,
        yellowCount: 18,
        redCount: 6,
        totalValuation: '185420.50',
        totalItemsCount: 69,
      };

      dataSourceMock.query.mockResolvedValueOnce([mockRawRow]);

      const beforeExecution = new Date().getTime();
      const result = await repository.getInventoryStatus({
        branchId: 'branch-uuid-test',
      });
      const afterExecution = new Date().getTime();

      expect(result.greenStockCount).toBe(45);
      expect(result.yellowStockCount).toBe(18);
      expect(result.redStockCount).toBe(6);
      expect(result.totalValuation).toBe(185420.5);
      expect(result.totalValuationFormatted).toBe('185420.50');

      // Verificación de snapshotAsOf en tiempo real
      expect(result.snapshotAsOf).toBeDefined();
      const snapshotTime = new Date(result.snapshotAsOf).getTime();
      expect(snapshotTime).toBeGreaterThanOrEqual(beforeExecution);
      expect(snapshotTime).toBeLessThanOrEqual(afterExecution);

      // Verificación de metadatos y disclaimer que prohíbe interpolar fechas pasadas
      expect(result.metadata.isRealTimeSnapshot).toBe(true);
      expect(result.metadata.branchId).toBe('branch-uuid-test');
      expect(result.metadata.evaluationRule).toBe('US-53_OFFICIAL');
      expect(result.metadata.disclaimer).toContain(
        'El inventario refleja el estado físico actual del almacén en tiempo real',
      );
      expect(result.metadata.disclaimer).toContain(
        'Queda prohibido fingir o interpolar inventario a fechas pasadas',
      );
    });

    it('debe manejar almacén sin existencias retornando ceros y valuación 0 sin errores', async () => {
      dataSourceMock.query.mockResolvedValueOnce([]);

      const result = await repository.getInventoryStatus();

      expect(result.greenStockCount).toBe(0);
      expect(result.yellowStockCount).toBe(0);
      expect(result.redStockCount).toBe(0);
      expect(result.totalValuation).toBe(0);
      expect(result.totalValuationFormatted).toBe('0.00');
      expect(result.totalItemsCount).toBe(0);
      expect(result.snapshotAsOf).toBeDefined();
    });

    it('debe transformar correctamente a InventorySectionDto compatible con el Dashboard', async () => {
      const mockRawRow: RawInventoryTrafficLightRow = {
        greenCount: 120,
        yellowCount: 15,
        redCount: 4,
        totalValuation: '85200.00',
        totalItemsCount: 139,
      };

      dataSourceMock.query.mockResolvedValueOnce([mockRawRow]);

      const result = await repository.getInventoryStatus();
      const dto = repository.toInventorySectionDto(result);

      expect(dto.greenStockCount).toBe(120);
      expect(dto.yellowStockCount).toBe(15);
      expect(dto.redStockCount).toBe(4);
      expect(dto.totalValuation).toBe(85200.0);
      expect(dto.thresholds).toEqual({
        greenMin: 31,
        yellowMin: 11,
        yellowMax: 30,
        redMax: 10,
      });
    });
  });
});
