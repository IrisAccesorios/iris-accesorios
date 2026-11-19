import {
  InventoryResponseDto,
  InventoryPaginationDto,
  InventorySummaryCountsDto,
  InventoryItemDto,
  InventoryTrafficLightStatus,
  resolveInventoryTrafficLightStatus,
  getAppliedThresholdDescription,
} from './inventory-response.dto';

describe('InventoryResponseDto & Semáforo US-53 (CRITICAL, WARNING, HEALTHY)', () => {
  describe('Función resolveInventoryTrafficLightStatus', () => {
    it('debe clasificar como CRITICAL cuando available es menor o igual a 10', () => {
      expect(resolveInventoryTrafficLightStatus(10)).toBe(
        InventoryTrafficLightStatus.CRITICAL,
      );
      expect(resolveInventoryTrafficLightStatus(5)).toBe(
        InventoryTrafficLightStatus.CRITICAL,
      );
      expect(resolveInventoryTrafficLightStatus(0)).toBe(
        InventoryTrafficLightStatus.CRITICAL,
      );
      expect(resolveInventoryTrafficLightStatus(-3)).toBe(
        InventoryTrafficLightStatus.CRITICAL,
      );
    });

    it('debe clasificar como WARNING cuando available está entre 11 y 30', () => {
      expect(resolveInventoryTrafficLightStatus(11)).toBe(
        InventoryTrafficLightStatus.WARNING,
      );
      expect(resolveInventoryTrafficLightStatus(20)).toBe(
        InventoryTrafficLightStatus.WARNING,
      );
      expect(resolveInventoryTrafficLightStatus(30)).toBe(
        InventoryTrafficLightStatus.WARNING,
      );
    });

    it('debe clasificar como HEALTHY cuando available es estrictamente mayor a 30', () => {
      expect(resolveInventoryTrafficLightStatus(31)).toBe(
        InventoryTrafficLightStatus.HEALTHY,
      );
      expect(resolveInventoryTrafficLightStatus(100)).toBe(
        InventoryTrafficLightStatus.HEALTHY,
      );
    });
  });

  describe('Función getAppliedThresholdDescription', () => {
    it('debe generar la descripción adecuada para cada estado semafórico', () => {
      expect(
        getAppliedThresholdDescription(InventoryTrafficLightStatus.CRITICAL),
      ).toContain('CRITICAL: <= 10 unidades');
      expect(
        getAppliedThresholdDescription(InventoryTrafficLightStatus.WARNING),
      ).toContain('WARNING: 11 - 30 unidades');
      expect(
        getAppliedThresholdDescription(InventoryTrafficLightStatus.HEALTHY),
      ).toContain('HEALTHY: > 30 unidades');
    });
  });

  describe('Instanciación de InventoryResponseDto', () => {
    it('debe modelar correctamente snapshotAsOf, pagination, summaryCounts e items[]', () => {
      const pagination: InventoryPaginationDto = {
        total: 100,
        page: 1,
        pageSize: 20,
        totalPages: 5,
      };

      const summaryCounts: InventorySummaryCountsDto = {
        criticalCount: 15,
        warningCount: 35,
        healthyCount: 50,
      };

      const item1: InventoryItemDto = {
        productId: 'prod-uuid-1',
        sku: 'SKU-001',
        name: 'Item Crítico',
        branchId: 'branch-uuid-1',
        onHand: 12,
        reserved: 5,
        available: 7,
        status: InventoryTrafficLightStatus.CRITICAL,
        appliedThreshold: getAppliedThresholdDescription(
          InventoryTrafficLightStatus.CRITICAL,
        ),
      };

      const dto = new InventoryResponseDto();
      dto.snapshotAsOf = '2026-10-15T22:00:00.000Z';
      dto.pagination = pagination;
      dto.summaryCounts = summaryCounts;
      dto.items = [item1];

      expect(dto.snapshotAsOf).toBe('2026-10-15T22:00:00.000Z');
      expect(dto.pagination.total).toBe(100);
      expect(dto.pagination.totalPages).toBe(5);
      expect(dto.summaryCounts.criticalCount).toBe(15);
      expect(dto.items.length).toBe(1);
      expect(dto.items[0].available).toBe(7);
      expect(dto.items[0].status).toBe(InventoryTrafficLightStatus.CRITICAL);
    });

    it('debe garantizar ausencia de PII en los ítems de inventario', () => {
      const item: InventoryItemDto = {
        productId: 'prod-uuid-1',
        sku: 'SKU-001',
        name: 'Producto Seguro',
        branchId: null,
        onHand: 50,
        reserved: 10,
        available: 40,
        status: InventoryTrafficLightStatus.HEALTHY,
        appliedThreshold: 'HEALTHY: > 30 unidades',
      };

      const keys = Object.keys(item);
      expect(keys).not.toContain('customer');
      expect(keys).not.toContain('email');
      expect(keys).not.toContain('phone');
    });
  });
});
