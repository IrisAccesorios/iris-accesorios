import { Injectable, Logger, ForbiddenException } from '@nestjs/common';
import { InventoryStatusRepository } from '../repositories/inventory-status.repository';
import { InventoryQueryDto } from '../dto/inventory-query.dto';
import {
  InventoryResponseDto,
  InventoryItemDto,
  InventoryPaginationDto,
  InventorySummaryCountsDto,
  getAppliedThresholdDescription,
  InventoryTrafficLightStatus,
} from '../dto/inventory-response.dto';
import { AuthenticatedUser } from '../dashboard.controller';

/**
 * Servicio de Dominio para la consulta paginada y determinista del estado de inventario (US-53).
 *
 * RESPONSABILIDADES:
 * 1. Control de acceso y alcance territorial multi-tenant por sucursal (RBAC).
 * 2. Paginación determinista con ordenamiento prioritario:
 *    CRITICAL primero, menor disponibilidad primero, y desempate por SKU y detalle.
 * 3. Garantía del indicador temporal de captura en tiempo real (snapshotAsOf).
 * 4. Cálculo de totales y conteos consolidados de semáforo.
 */
@Injectable()
export class InventoryStatusService {
  private readonly logger = new Logger(InventoryStatusService.name);

  constructor(
    private readonly inventoryStatusRepo: InventoryStatusRepository,
  ) {}

  /**
   * Obtiene el listado paginado del inventario con sus conteos de semáforo US-53.
   */
  public async getInventoryStatusPaginated(
    query: InventoryQueryDto,
    user?: AuthenticatedUser,
  ): Promise<InventoryResponseDto> {
    // 1. Verificación obligatoria de permisos del usuario sobre la sucursal (RBAC Scoping)
    if (user) {
      this.enforceBranchAccess(user, query);
    }

    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
    const branchId = query.branchId ?? null;

    // 2. Consulta de conteos globales y valuación al tiempo real
    const statusSummary = await this.inventoryStatusRepo.getInventoryStatus({
      branchId,
    });

    // 3. Consulta de ítems paginados con ordenamiento determinista
    const rawItems = await this.inventoryStatusRepo.getPaginatedInventoryItems({
      page,
      pageSize,
      branchId,
    });

    const total = statusSummary.totalItemsCount;
    const totalPages = total > 0 ? Math.ceil(total / pageSize) : 0;

    const pagination: InventoryPaginationDto = {
      total,
      page,
      pageSize,
      totalPages,
    };

    const summaryCounts: InventorySummaryCountsDto = {
      criticalCount: statusSummary.redStockCount,
      warningCount: statusSummary.yellowStockCount,
      healthyCount: statusSummary.greenStockCount,
    };

    const items: InventoryItemDto[] = rawItems.map((item) => {
      const status = item.status as InventoryTrafficLightStatus;
      return {
        productId: item.productId,
        sku: item.sku,
        name: item.name,
        branchId: item.branchId,
        onHand: item.onHand,
        reserved: item.reserved,
        available: item.available,
        status,
        appliedThreshold: getAppliedThresholdDescription(status),
      };
    });

    return {
      snapshotAsOf: statusSummary.snapshotAsOf,
      pagination,
      summaryCounts,
      items,
    };
  }

  /**
   * Valida que el usuario tenga permisos autorizados sobre la sucursal consultada.
   */
  private enforceBranchAccess(
    user: AuthenticatedUser,
    query: InventoryQueryDto,
  ): void {
    const roles = Array.isArray(user?.roles)
      ? user.roles
      : user?.rol
        ? [user.rol]
        : [];

    const isGlobalAdmin =
      roles.includes('ADMIN') ||
      roles.includes('SUPERADMIN') ||
      user?.rol === 'ADMIN' ||
      user?.rol === 'SUPERADMIN';

    if (isGlobalAdmin) {
      return;
    }

    const userBranchIds: string[] = [];
    if (user?.branchId) userBranchIds.push(user.branchId);
    if (user?.assignedBranchId) userBranchIds.push(user.assignedBranchId);
    if (user?.branch_id) userBranchIds.push(user.branch_id);
    if (Array.isArray(user?.branchIds)) {
      userBranchIds.push(...user.branchIds);
    }

    const uniqueAllowedBranches = Array.from(
      new Set(userBranchIds.filter(Boolean)),
    );

    if (query?.branchId) {
      const hasAccess = uniqueAllowedBranches.includes(query.branchId);
      if (!hasAccess) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          message: `Acceso denegado: El usuario no tiene alcance autorizado sobre la sucursal ${query.branchId}.`,
        });
      }
      return;
    }

    if (uniqueAllowedBranches.length > 0) {
      query.branchId = uniqueAllowedBranches[0];
      return;
    }

    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      message:
        'Acceso denegado: Se requiere pertenecer a una sucursal autorizada o poseer rol administrativo para consultar el inventario.',
    });
  }
}
