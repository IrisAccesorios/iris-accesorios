import { Test, TestingModule } from '@nestjs/testing';
import { InventoryStatusService } from './inventory-status.service';
import { InventoryStatusRepository } from '../repositories/inventory-status.repository';
import { InventoryQueryDto } from '../dto/inventory-query.dto';
import {
  InventoryResponseDto,
  InventoryTrafficLightStatus,
} from '../dto/inventory-response.dto';
import { AuthenticatedUser } from '../dashboard.controller';
import { ForbiddenException } from '@nestjs/common';

describe('InventoryStatusService - Paginación Determinista & Semáforo US-53', () => {
  let service: InventoryStatusService;
  let repositoryMock: jest.Mocked<InventoryStatusRepository>;

  const adminUser: AuthenticatedUser = {
    userId: 'admin-uuid-001',
    roles: ['ADMIN'],
    rol: 'ADMIN',
  };

  const branchUser: AuthenticatedUser = {
    userId: 'branch-user-001',
    roles: ['VENDEDOR'],
    rol: 'VENDEDOR',
    branchId: 'branch-auth-1111',
  };

  beforeEach(async () => {
    const mockRepo = {
      getInventoryStatus: jest.fn().mockResolvedValue({
        greenStockCount: 40,
        yellowStockCount: 15,
        redStockCount: 5,
        totalValuation: 60000,
        totalValuationFormatted: '60000.00',
        totalItemsCount: 60,
        thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
        snapshotAsOf: '2026-10-15T22:00:00.000Z',
        metadata: {
          snapshotAsOf: '2026-10-15T22:00:00.000Z',
          isRealTimeSnapshot: true,
          branchId: null,
          evaluationRule: 'US-53_OFFICIAL',
          zeroPiiCertified: true,
          disclaimer: 'Inventario en tiempo real',
        },
      }),
      getPaginatedInventoryItems: jest.fn().mockResolvedValue([
        {
          productId: 'prod-uuid-1',
          sku: 'SKU-CRIT-01',
          name: 'Cable USB-C Crítico',
          branchId: null,
          onHand: 8,
          reserved: 2,
          available: 6,
          status: 'CRITICAL',
        },
        {
          productId: 'prod-uuid-2',
          sku: 'SKU-WARN-02',
          name: 'Teclado Alerta',
          branchId: null,
          onHand: 25,
          reserved: 5,
          available: 20,
          status: 'WARNING',
        },
      ]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryStatusService,
        {
          provide: InventoryStatusRepository,
          useValue: mockRepo,
        },
      ],
    }).compile();

    service = module.get<InventoryStatusService>(InventoryStatusService);
    repositoryMock = module.get(InventoryStatusRepository);
  });

  describe('Paginación y Conteos de Semáforo', () => {
    it('debe estructurar pagination, summaryCounts y mapear appliedThreshold en los items', async () => {
      const query: InventoryQueryDto = { page: 1, pageSize: 20 };
      const response: InventoryResponseDto =
        await service.getInventoryStatusPaginated(query, adminUser);

      expect(response.snapshotAsOf).toBe('2026-10-15T22:00:00.000Z');
      expect(response.pagination).toEqual({
        total: 60,
        page: 1,
        pageSize: 20,
        totalPages: 3,
      });

      expect(response.summaryCounts).toEqual({
        criticalCount: 5,
        warningCount: 15,
        healthyCount: 40,
      });

      expect(response.items.length).toBe(2);
      expect(response.items[0].status).toBe(
        InventoryTrafficLightStatus.CRITICAL,
      );
      expect(response.items[0].appliedThreshold).toContain(
        'CRITICAL: <= 10 unidades',
      );
      expect(response.items[1].status).toBe(
        InventoryTrafficLightStatus.WARNING,
      );
      expect(response.items[1].appliedThreshold).toContain(
        'WARNING: 11 - 30 unidades',
      );
    });

    it('debe calcular totalPages = 0 cuando no hay variantes de inventario', async () => {
      repositoryMock.getInventoryStatus.mockResolvedValueOnce({
        greenStockCount: 0,
        yellowStockCount: 0,
        redStockCount: 0,
        totalValuation: 0,
        totalValuationFormatted: '0.00',
        totalItemsCount: 0,
        thresholds: { greenMin: 31, yellowMin: 11, yellowMax: 30, redMax: 10 },
        snapshotAsOf: '2026-10-15T22:00:00.000Z',
        metadata: {
          snapshotAsOf: '2026-10-15T22:00:00.000Z',
          isRealTimeSnapshot: true,
          branchId: null,
          evaluationRule: 'US-53_OFFICIAL',
          zeroPiiCertified: true,
          disclaimer: 'Inventario en tiempo real',
        },
      });
      repositoryMock.getPaginatedInventoryItems.mockResolvedValueOnce([]);

      const response = await service.getInventoryStatusPaginated(
        { page: 1, pageSize: 20 },
        adminUser,
      );

      expect(response.pagination.total).toBe(0);
      expect(response.pagination.totalPages).toBe(0);
      expect(response.items).toEqual([]);
    });
  });

  describe('Control de Acceso Territorial por Sucursal (RBAC Scoping)', () => {
    it('debe permitir a un usuario operativo consultar su sucursal autorizada', async () => {
      const query: InventoryQueryDto = {
        branchId: 'branch-auth-1111',
      };

      const response = await service.getInventoryStatusPaginated(
        query,
        branchUser,
      );
      expect(response).toBeDefined();
      expect(query.branchId).toBe('branch-auth-1111');
    });

    it('debe lanzar ForbiddenException si el usuario operativo intenta consultar una sucursal ajena', async () => {
      const query: InventoryQueryDto = {
        branchId: 'branch-ajena-2222',
      };

      await expect(
        service.getInventoryStatusPaginated(query, branchUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe inyectar la sucursal del perfil si el usuario operativo omite branchId', async () => {
      const query: InventoryQueryDto = {};
      await service.getInventoryStatusPaginated(query, branchUser);
      expect(query.branchId).toBe('branch-auth-1111');
    });
  });
});
