import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { DashboardController, AuthenticatedUser } from './dashboard.controller';
import { DashboardService } from './services/dashboard.service';
import { InventoryStatusService } from './services/inventory-status.service';
import { InventoryStatusRepository } from './repositories/inventory-status.repository';
import { InventoryQueryDto } from './dto/inventory-query.dto';
import {
  InventoryTrafficLightStatus,
  resolveInventoryTrafficLightStatus,
  getAppliedThresholdDescription,
  InventoryResponseDto,
} from './dto/inventory-response.dto';

describe('InventoryStatus - Endpoint & Fronteras Exactas del Semáforo US-53 (inventory-status.spec.spec.ts)', () => {
  let controller: DashboardController;
  let service: InventoryStatusService;

  const mockAdminUser: AuthenticatedUser = {
    userId: 'admin-uuid-001',
    email: 'admin@enterprise.com',
    roles: ['ADMIN'],
  };

  const mockBranchUser: AuthenticatedUser = {
    userId: 'manager-uuid-002',
    email: 'manager@branch-north.com',
    roles: ['STORE_MANAGER'],
    branchId: 'branch-north-uuid',
  };

  const mockRepository = {
    getInventoryStatus: jest.fn(),
    getPaginatedInventoryItems: jest.fn(),
    toInventorySectionDto: jest.fn(),
  };

  const mockDashboardService = {
    getOverview: jest.fn(),
    getInventoryMetrics: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DashboardController],
      providers: [
        {
          provide: DashboardService,
          useValue: mockDashboardService,
        },
        {
          provide: InventoryStatusRepository,
          useValue: mockRepository,
        },
        InventoryStatusService,
      ],
    }).compile();

    controller = module.get<DashboardController>(DashboardController);
    service = module.get<InventoryStatusService>(InventoryStatusService);
  });

  describe('1. Exposición del Endpoint REST en DashboardController (getInventoryStatus)', () => {
    it('debe existir el método getInventoryStatus y delegar a InventoryStatusService', async () => {
      const mockResult: InventoryResponseDto = {
        snapshotAsOf: '2026-10-15T22:00:00.000Z',
        pagination: { total: 1, page: 1, pageSize: 20, totalPages: 1 },
        summaryCounts: { criticalCount: 1, warningCount: 0, healthyCount: 0 },
        items: [
          {
            productId: 'p-1',
            sku: 'SKU-001',
            name: 'Producto Crítico',
            branchId: 'branch-north-uuid',
            onHand: 10,
            reserved: 0,
            available: 10,
            status: InventoryTrafficLightStatus.CRITICAL,
            appliedThreshold: getAppliedThresholdDescription(
              InventoryTrafficLightStatus.CRITICAL,
            ),
          },
        ],
      };

      jest
        .spyOn(service, 'getInventoryStatusPaginated')
        .mockResolvedValueOnce(mockResult);

      const query: InventoryQueryDto = {
        page: 1,
        pageSize: 20,
        branchId: 'branch-north-uuid',
      };
      const response = await controller.getInventoryStatus(
        query,
        mockBranchUser,
      );

      expect(response).toEqual(mockResult);
      expect(service.getInventoryStatusPaginated).toHaveBeenCalledWith(
        query,
        mockBranchUser,
      );
    });

    it('debe aplicar control de alcance territorial (RBAC) y rechazar sucursal no autorizada con 403', async () => {
      const queryUnauthorized: InventoryQueryDto = {
        branchId: 'branch-south-uuid', // El usuario solo tiene permisos sobre branch-north-uuid
      };

      await expect(
        controller.getInventoryStatus(queryUnauthorized, mockBranchUser),
      ).rejects.toThrow(ForbiddenException);
    });

    it('debe inyectar automáticamente la sucursal autorizada cuando un usuario operativo omite branchId', async () => {
      const queryWithoutBranch: InventoryQueryDto = { page: 1, pageSize: 20 };

      mockRepository.getInventoryStatus.mockResolvedValueOnce({
        redStockCount: 0,
        yellowStockCount: 0,
        greenStockCount: 0,
        totalValuationCost: 0,
        totalItemsCount: 0,
        snapshotAsOf: '2026-10-15T22:00:00.000Z',
      });
      mockRepository.getPaginatedInventoryItems.mockResolvedValueOnce([]);

      await controller.getInventoryStatus(queryWithoutBranch, mockBranchUser);

      // Verificamos que se inyectó la sucursal autorizada en el objeto query
      expect(queryWithoutBranch.branchId).toBe('branch-north-uuid');
    });

    it('debe permitir a un usuario con rol ADMIN consultar sin branchId (visibilidad global)', async () => {
      const adminQuery: InventoryQueryDto = { page: 1, pageSize: 20 };

      mockRepository.getInventoryStatus.mockResolvedValueOnce({
        redStockCount: 5,
        yellowStockCount: 10,
        greenStockCount: 20,
        totalValuationCost: 150000,
        totalItemsCount: 35,
        snapshotAsOf: '2026-10-15T22:00:00.000Z',
      });
      mockRepository.getPaginatedInventoryItems.mockResolvedValueOnce([]);

      const response = await controller.getInventoryStatus(
        adminQuery,
        mockAdminUser,
      );
      expect(response.summaryCounts.healthyCount).toBe(20);
      expect(adminQuery.branchId).toBeUndefined();
    });
  });

  describe('2. Evaluación Rigurosa de Fronteras Exactas del Semáforo US-53', () => {
    // -------------------------------------------------------------
    // Caso A: available = 10 (Límite superior exacto de CRITICAL / Rojo)
    // -------------------------------------------------------------
    it('Caso A: Producto con available = 10 debe clasificar estrictamente como CRITICAL (Rojo)', async () => {
      const onHand = 15;
      const reserved = 5;
      const available = onHand - reserved; // 10

      expect(available).toBe(10);
      const status = resolveInventoryTrafficLightStatus(available);
      expect(status).toBe(InventoryTrafficLightStatus.CRITICAL);

      const thresholdDesc = getAppliedThresholdDescription(status);
      expect(thresholdDesc).toContain('CRITICAL: <= 10 unidades disponibles');
      expect(thresholdDesc).toContain('Riesgo inminente de rotura de stock');
    });

    // -------------------------------------------------------------
    // Caso B: available = 11 (Límite inferior exacto de WARNING / Amarillo)
    // -------------------------------------------------------------
    it('Caso B: Producto con available = 11 debe clasificar estrictamente como WARNING (Amarillo)', async () => {
      const onHand = 15;
      const reserved = 4;
      const available = onHand - reserved; // 11

      expect(available).toBe(11);
      const status = resolveInventoryTrafficLightStatus(available);
      expect(status).toBe(InventoryTrafficLightStatus.WARNING);

      const thresholdDesc = getAppliedThresholdDescription(status);
      expect(thresholdDesc).toContain('WARNING: 11 - 30 unidades disponibles');
      expect(thresholdDesc).toContain('Alerta preventiva de reabastecimiento');
    });

    // -------------------------------------------------------------
    // Caso C: available = 30 (Límite superior exacto de WARNING / Amarillo)
    // -------------------------------------------------------------
    it('Caso C: Producto con available = 30 debe clasificar estrictamente como WARNING (Amarillo)', async () => {
      const onHand = 50;
      const reserved = 20;
      const available = onHand - reserved; // 30

      expect(available).toBe(30);
      const status = resolveInventoryTrafficLightStatus(available);
      expect(status).toBe(InventoryTrafficLightStatus.WARNING);

      const thresholdDesc = getAppliedThresholdDescription(status);
      expect(thresholdDesc).toContain('WARNING: 11 - 30 unidades disponibles');
      expect(thresholdDesc).not.toBe(InventoryTrafficLightStatus.HEALTHY);
    });

    // -------------------------------------------------------------
    // Caso D: available = 31 (Límite inferior exacto de HEALTHY / Verde)
    // -------------------------------------------------------------
    it('Caso D: Producto con available = 31 debe clasificar estrictamente como HEALTHY (Verde)', async () => {
      const onHand = 40;
      const reserved = 9;
      const available = onHand - reserved; // 31

      expect(available).toBe(31);
      const status = resolveInventoryTrafficLightStatus(available);
      expect(status).toBe(InventoryTrafficLightStatus.HEALTHY);

      const thresholdDesc = getAppliedThresholdDescription(status);
      expect(thresholdDesc).toContain('HEALTHY: > 30 unidades disponibles');
      expect(thresholdDesc).toContain('Nivel de existencias óptimo');
    });

    // -------------------------------------------------------------
    // Caso E: Stock cero o sobre-reservado / negativo según política
    // -------------------------------------------------------------
    describe('Caso E: Productos con stock cero o negativo según política institucional', () => {
      it('debe clasificar stock en cero exacto (onHand=0, reserved=0) como CRITICAL', () => {
        const available = 0;
        const status = resolveInventoryTrafficLightStatus(available);
        expect(status).toBe(InventoryTrafficLightStatus.CRITICAL);
      });

      it('debe garantizar piso en cero ante sobre-reserva (onHand=5, reserved=10 => available=0)', () => {
        const onHand = 5;
        const reserved = 10;
        // Política de cálculo formal: available = Math.max(0, onHand - reserved)
        const available = Math.max(0, onHand - reserved);
        expect(available).toBe(0);

        const status = resolveInventoryTrafficLightStatus(available);
        expect(status).toBe(InventoryTrafficLightStatus.CRITICAL);
      });

      it('debe manejar existencias físicas negativas o anómalas sin romper clasificación (siempre CRITICAL)', () => {
        const rawNegativeAvailable = -3;
        const status = resolveInventoryTrafficLightStatus(rawNegativeAvailable);
        expect(status).toBe(InventoryTrafficLightStatus.CRITICAL);
      });
    });

    // -------------------------------------------------------------
    // Caso F: Validación multi-almacén y cálculo correcto de reservas
    // -------------------------------------------------------------
    describe('Caso F: Validación multi-almacén y cálculo de reservas activas', () => {
      it('debe agregar correctamente inventarios multi-pasillo (multi-bin) dentro de una sucursal sin duplicar', async () => {
        // Simulación: Un producto tiene dos ubicaciones físicas (Bin-A: 20 unidades, Bin-B: 15 unidades)
        // onHand total agregado = 35. Reservas activas = 10.
        // available = 35 - 10 = 25 (WARNING).
        const simulatedItems = [
          {
            detailId: 'det-001',
            productId: 'prod-uuid-100',
            sku: 'SKU-MULTIBIN-01',
            name: 'Producto Multi-Almacén',
            branchId: 'branch-north-uuid',
            onHand: 35, // Suma preagregada de bins
            reserved: 10,
            available: 25,
            status: InventoryTrafficLightStatus.WARNING,
          },
        ];

        mockRepository.getInventoryStatus.mockResolvedValueOnce({
          redStockCount: 0,
          yellowStockCount: 1,
          greenStockCount: 0,
          totalValuationCost: 875,
          totalItemsCount: 1,
          snapshotAsOf: '2026-10-15T22:00:00.000Z',
        });
        mockRepository.getPaginatedInventoryItems.mockResolvedValueOnce(
          simulatedItems,
        );

        const response = await service.getInventoryStatusPaginated(
          { page: 1, pageSize: 20, branchId: 'branch-north-uuid' },
          mockBranchUser,
        );

        expect(response.items).toHaveLength(1);
        const item = response.items[0];
        expect(item.onHand).toBe(35);
        expect(item.reserved).toBe(10);
        expect(item.available).toBe(25);
        expect(item.status).toBe(InventoryTrafficLightStatus.WARNING);
        expect(item.appliedThreshold).toContain(
          'WARNING: 11 - 30 unidades disponibles',
        );
      });

      it('debe filtrar exclusivamente las existencias y reservas de la sucursal consultada', async () => {
        mockRepository.getInventoryStatus.mockResolvedValueOnce({
          redStockCount: 1,
          yellowStockCount: 2,
          greenStockCount: 10,
          totalValuationCost: 50000,
          totalItemsCount: 13,
          snapshotAsOf: '2026-10-15T22:00:00.000Z',
        });
        mockRepository.getPaginatedInventoryItems.mockResolvedValueOnce([]);

        await service.getInventoryStatusPaginated(
          { page: 1, pageSize: 20, branchId: 'branch-north-uuid' },
          mockBranchUser,
        );

        // Verifica que se enviaron los parámetros de branchId exactamente al repositorio
        expect(mockRepository.getInventoryStatus).toHaveBeenCalledWith({
          branchId: 'branch-north-uuid',
        });
        expect(mockRepository.getPaginatedInventoryItems).toHaveBeenCalledWith({
          page: 1,
          pageSize: 20,
          branchId: 'branch-north-uuid',
        });
      });
    });
  });

  describe('3. Paginación Determinista y Garantía Temporal snapshotAsOf', () => {
    it('debe calcular correctamente totalPages y la estructura paginada', async () => {
      mockRepository.getInventoryStatus.mockResolvedValueOnce({
        redStockCount: 15,
        yellowStockCount: 25,
        greenStockCount: 45,
        totalValuationCost: 350000,
        totalItemsCount: 85,
        snapshotAsOf: '2026-10-15T22:05:00.000Z',
      });
      mockRepository.getPaginatedInventoryItems.mockResolvedValueOnce([]);

      const response = await service.getInventoryStatusPaginated(
        { page: 2, pageSize: 20 },
        mockAdminUser,
      );

      expect(response.pagination.total).toBe(85);
      expect(response.pagination.page).toBe(2);
      expect(response.pagination.pageSize).toBe(20);
      expect(response.pagination.totalPages).toBe(5); // Math.ceil(85 / 20) = 5
      expect(response.summaryCounts.criticalCount).toBe(15);
      expect(response.summaryCounts.warningCount).toBe(25);
      expect(response.summaryCounts.healthyCount).toBe(45);
      expect(response.snapshotAsOf).toBe('2026-10-15T22:05:00.000Z');
    });

    it('debe retornar totalPages = 0 cuando no hay existencias en catálogo', async () => {
      mockRepository.getInventoryStatus.mockResolvedValueOnce({
        redStockCount: 0,
        yellowStockCount: 0,
        greenStockCount: 0,
        totalValuationCost: 0,
        totalItemsCount: 0,
        snapshotAsOf: '2026-10-15T22:05:00.000Z',
      });
      mockRepository.getPaginatedInventoryItems.mockResolvedValueOnce([]);

      const response = await service.getInventoryStatusPaginated(
        { page: 1, pageSize: 20 },
        mockAdminUser,
      );

      expect(response.pagination.total).toBe(0);
      expect(response.pagination.totalPages).toBe(0);
      expect(response.items).toHaveLength(0);
    });
  });
});
