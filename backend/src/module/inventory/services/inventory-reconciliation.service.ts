import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { InventoryMovement } from '../entities/inventory-movement.entity';
import { Inventory } from '../entities/inventory.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { MovementType, isPhysicalMovement } from '../enums/movement-type.enum';
import { MovementChannel } from '../enums/movement-channel.enum';
import { ReservationStatus } from '../enums/reservation-status.enum';
import {
  ReconcileInventoryDto,
  RepairReconciliationDto,
  RepairDetailItemDto,
} from '../dto/reconcile-inventory.dto';
import {
  ReconciliationDiscrepancy,
  ReconciliationReport,
  ReconciliationRepairResult,
  CutoffClassification,
} from '../interfaces/inventory-reconciliation.interface';
import {
  acquireCanonicalInventoryLocks,
  withDeadlockRetry,
  InventoryLockTarget,
} from '../helpers/canonical-inventory-lock.helper';
import { syncInventoryStockAndProduct } from '../helpers/sync-inventory-stock.helper';

@Injectable()
export class InventoryReconciliationService {
  private readonly logger = new Logger(InventoryReconciliationService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Diagnostica discrepancias entre el stock persistido en InventoryDetail y la bitácora inmutable.
   * Modo por defecto: dry-run (solo lectura).
   */
  async diagnoseDiscrepancies(
    dto: ReconcileInventoryDto,
    user?: any,
  ): Promise<ReconciliationReport> {
    const isDryRun = dto.dryRun ?? true;
    const cutoffDate = dto.cutoffDate
      ? new Date(dto.cutoffDate)
      : new Date(
          process.env.INVENTORY_LEDGER_CUTOFF_DATE ||
            '2026-01-01T00:00:00.000Z',
        );

    const details = await this.fetchDetailsForReconciliation(dto);
    const discrepancies: ReconciliationDiscrepancy[] = [];

    let preMigrationCount = 0;
    let postMigrationCount = 0;
    let netDiscrepancyUnits = 0;

    for (const detail of details) {
      const movements = await this.fetchMovementsForDetail(detail.id);
      const ledgerCalculatedStock = this.calculateLedgerStock(movements);
      const persistedStock = Number(detail.stock || 0);
      const discrepancy = persistedStock - ledgerCalculatedStock;

      const lastMovement =
        movements.length > 0 ? movements[movements.length - 1] : null;
      const lastMovementDate = lastMovement?.createdAt
        ? new Date(lastMovement.createdAt)
        : null;

      const cutoffClassification: CutoffClassification =
        !lastMovementDate || lastMovementDate <= cutoffDate
          ? 'PRE_MIGRATION'
          : 'POST_MIGRATION';

      const activeReservationsCount = await this.getActiveReservationsForDetail(
        detail.id,
      );

      if (discrepancy !== 0) {
        if (cutoffClassification === 'PRE_MIGRATION') {
          preMigrationCount++;
        } else {
          postMigrationCount++;
        }
        netDiscrepancyUnits += discrepancy;
      }

      if (dto.discrepanciesOnly === false || discrepancy !== 0) {
        discrepancies.push({
          branchId: detail.branchId ?? null,
          inventoryId: detail.inventoryId,
          inventoryDetailId: detail.id,
          productVariantId: (detail as any).productVariantId ?? null,
          sku: detail.sku,
          persistedStock,
          ledgerCalculatedStock,
          discrepancy,
          cutoffClassification,
          lastMovementReference:
            lastMovement?.referenceId ?? lastMovement?.referenceType ?? null,
          lastMovementDate,
          activeReservationsCount,
        });
      }
    }

    const report: ReconciliationReport = {
      totalEvaluated: details.length,
      discrepanciesCount: discrepancies.filter((d) => d.discrepancy !== 0)
        .length,
      preMigrationCount,
      postMigrationCount,
      netDiscrepancyUnits,
      dryRun: isDryRun,
      items: discrepancies,
    };

    if (dto.format === 'csv') {
      report.csv = this.generateCsvReport(discrepancies);
    }

    return report;
  }

  /**
   * Genera el contenido de informe exportable a CSV con cabeceras estándar.
   */
  generateCsvReport(discrepancies: ReconciliationDiscrepancy[]): string {
    const headers = [
      'branchId',
      'sku',
      'productVariantId',
      'persistedStock',
      'ledgerCalculatedStock',
      'discrepancy',
      'cutoffClassification',
      'lastMovementReference',
    ].join(',');

    const rows = discrepancies.map((d) =>
      [
        d.branchId ?? '',
        d.sku ?? '',
        d.productVariantId ?? '',
        d.persistedStock,
        d.ledgerCalculatedStock,
        d.discrepancy,
        d.cutoffClassification,
        d.lastMovementReference ?? '',
      ].join(','),
    );

    return [headers, ...rows].join('\n');
  }

  /**
   * Repara discrepancias aprobadas creando movimientos compensatorios auditados en el ledger.
   * Prohibido ejecutar sentencias UPDATE masivas y silenciosas sobre el stock físico.
   */
  async repairDiscrepancies(
    dto: RepairReconciliationDto,
    user: any,
  ): Promise<ReconciliationRepairResult> {
    this.assertReconciliationAuthorization(user);

    const isDryRun = dto.dryRun ?? true;
    if (!isDryRun && dto.approved !== true) {
      throw new BadRequestException(
        'La reparación en modo no dry-run requiere aprobación explícita (approved: true)',
      );
    }

    // Si es modo simulación (dryRun: true), no aplicar cambios en BD
    if (isDryRun) {
      const diagnoseDto: ReconcileInventoryDto = {
        branchId: dto.branchId,
        dryRun: true,
        discrepanciesOnly: true,
      };
      const report = await this.diagnoseDiscrepancies(diagnoseDto, user);
      return {
        dryRun: true,
        totalEvaluated: report.totalEvaluated,
        repairedCount: 0,
        skippedCount: report.totalEvaluated,
        movements: [],
        discrepancies: report.items,
      };
    }

    return withDeadlockRetry(async () => {
      return this.dataSource.transaction(async (tx) => {
        let detailsToRepair: {
          detailId: string;
          targetStock?: number;
          notes?: string;
        }[] = [];

        if (dto.details && dto.details.length > 0) {
          detailsToRepair = dto.details.map((d) => ({
            detailId: d.inventoryDetailId,
            targetStock: d.targetStock,
            notes: d.notes,
          }));
        } else {
          // Si no se especificaron detalles puntuales, reparar todas las discrepancias de la sucursal
          const diagnoseReport = await this.diagnoseDiscrepancies(
            { branchId: dto.branchId, dryRun: true, discrepanciesOnly: true },
            user,
          );
          detailsToRepair = diagnoseReport.items.map((i) => ({
            detailId: i.inventoryDetailId,
            targetStock: i.ledgerCalculatedStock,
            notes: 'Reparación automática por reconciliación de lote',
          }));
        }

        const detailIds = detailsToRepair.map((d) => d.detailId);
        if (detailIds.length === 0) {
          return {
            dryRun: false,
            totalEvaluated: 0,
            repairedCount: 0,
            skippedCount: 0,
            movements: [],
            discrepancies: [],
          };
        }

        // Consultar detalles para extraer jerarquía branchId -> inventoryId -> detailId
        let rawDetails: InventoryDetail[] = [];
        if (typeof tx.find === 'function') {
          rawDetails = await tx.find(InventoryDetail, {
            where: { id: In(detailIds) },
            relations: ['inventory'],
          });
        } else if (typeof tx.createQueryBuilder === 'function') {
          const qb = tx.createQueryBuilder(InventoryDetail, 'd');
          if (typeof qb.innerJoinAndSelect === 'function') {
            qb.innerJoinAndSelect('d.inventory', 'inv');
          }
          rawDetails = await qb
            .where('d.id IN (:...detailIds)', { detailIds })
            .getMany();
        }

        const detailMap = new Map(rawDetails.map((d) => [d.id, d]));

        // Preparar targets de bloqueo pesimista canónico
        const lockTargets: InventoryLockTarget[] = rawDetails.map((d) => ({
          branchId: d.branchId || (d.inventory as any)?.branchId || null,
          inventoryId: d.inventoryId,
          inventoryDetailId: d.id,
          productVariantId: (d as any).productVariantId || null,
        }));

        // Adquisición de bloqueos canónicos anti-deadlock (branch -> inventory -> detail)
        await acquireCanonicalInventoryLocks(tx, lockTargets);

        let repairedCount = 0;
        let skippedCount = 0;
        const savedMovements: InventoryMovement[] = [];
        const repairedDiscrepancies: ReconciliationDiscrepancy[] = [];

        for (const item of detailsToRepair) {
          const detail = detailMap.get(item.detailId);
          if (!detail) {
            skippedCount++;
            continue;
          }

          const currentStock = Number(detail.stock || 0);
          const movements = await this.fetchMovementsForDetail(detail.id, tx);
          const ledgerStock = this.calculateLedgerStock(movements);
          const diff = currentStock - ledgerStock;

          // Target stock: si se especificó, usarlo; de lo contrario alinear con el ledger
          const targetStock =
            item.targetStock !== undefined ? item.targetStock : ledgerStock;

          // Si el detalle ya está cuadrado y el stock coincide con targetStock, omitir (idempotente)
          if (diff === 0 && targetStock === currentStock) {
            skippedCount++;
            continue;
          }

          // Protección de stock comprometido en reservas activas si se reduce el stock
          if (targetStock < currentStock) {
            const activeReservations =
              await this.getActiveReservationsForDetail(detail.id, tx);
            if (targetStock < activeReservations) {
              throw new ConflictException(
                `Reconciliación rechazada para variante ${detail.sku}: el nuevo stock (${targetStock}) invadiría reservas activas vigentes (${activeReservations} unidades comprometidas)`,
              );
            }
          }

          const adjustmentDelta = targetStock - currentStock;

          // 1. Actualizar el detalle físico bajo lock
          detail.stock = targetStock;
          await tx.save(InventoryDetail, detail);

          // 2. Insertar movimiento compensatorio auditado en el ledger (cero UPDATE masivo silencioso)
          const compNotes = `[LEDGER_RECONCILIATION] ${item.notes || dto.notes || 'Ajuste compensatorio de reconciliación'}`;
          const movementEntity = tx.create(InventoryMovement, {
            type: MovementType.ADJUST,
            quantity: Math.abs(adjustmentDelta),
            stockBefore: currentStock,
            stockAfter: targetStock,
            notes: compNotes,
            referenceType: 'RECONCILIATION',
            referenceId: detail.id,
            inventoryDetailId: detail.id,
            branchId:
              detail.branchId || (detail.inventory as any)?.branchId || null,
            productVariantId: (detail as any).productVariantId || null,
            createdById: user?.userId || user?.id || null,
            channel: MovementChannel.TIENDA_FISICA,
            idempotencyKey: dto.idempotencyKey
              ? `${dto.idempotencyKey}-${detail.id}`
              : null,
          });

          const savedMov = await tx.save(InventoryMovement, movementEntity);
          savedMovements.push(savedMov);

          // Sincronizar stock del inventario padre
          await syncInventoryStockAndProduct(detail.inventoryId, tx);

          repairedDiscrepancies.push({
            branchId: detail.branchId ?? null,
            inventoryId: detail.inventoryId,
            inventoryDetailId: detail.id,
            productVariantId: (detail as any).productVariantId ?? null,
            sku: detail.sku,
            persistedStock: currentStock,
            ledgerCalculatedStock: ledgerStock,
            discrepancy: diff,
            cutoffClassification: 'POST_MIGRATION',
            lastMovementReference: savedMov.id,
            lastMovementDate: new Date(),
            activeReservationsCount: 0,
          });

          repairedCount++;
        }

        return {
          dryRun: false,
          totalEvaluated: detailsToRepair.length,
          repairedCount,
          skippedCount,
          movements: savedMovements,
          discrepancies: repairedDiscrepancies,
        };
      });
    });
  }

  // ── MÉTODOS AUXILIARES Y DE ALGEBRA CONTABLE ──────────────────────────────

  /**
   * Calcula el saldo teórico sumando entradas y restando salidas físicas del ledger.
   */
  public calculateLedgerStock(movements: Partial<InventoryMovement>[]): number {
    let balance = 0;

    for (const mov of movements) {
      if (!mov.type) continue;

      if (mov.type === MovementType.IN) {
        balance += Number(mov.quantity || 0);
      } else if (
        mov.type === MovementType.OUT ||
        mov.type === MovementType.CONSUME
      ) {
        balance -= Math.abs(Number(mov.quantity || 0));
      } else if (mov.type === MovementType.ADJUST) {
        if (
          mov.stockAfter !== undefined &&
          mov.stockBefore !== undefined &&
          mov.stockAfter !== null &&
          mov.stockBefore !== null
        ) {
          balance += Number(mov.stockAfter) - Number(mov.stockBefore);
        } else {
          balance += Number(mov.quantity || 0);
        }
      }
      // RESERVE y RELEASE son lógicos; no impactan saldo físico
    }

    return balance;
  }

  protected async fetchDetailsForReconciliation(
    dto: ReconcileInventoryDto,
  ): Promise<InventoryDetail[]> {
    const qb = this.dataSource
      .getRepository(InventoryDetail)
      .createQueryBuilder('detail')
      .leftJoinAndSelect('detail.inventory', 'inventory');

    if (dto.inventoryDetailId) {
      qb.andWhere('detail.id = :detailId', { detailId: dto.inventoryDetailId });
    }
    if (dto.branchId) {
      qb.andWhere('detail.branchId = :branchId', {
        branchId: dto.branchId,
      });
    }

    return qb.getMany();
  }

  protected async fetchMovementsForDetail(
    detailId: string,
    manager?: EntityManager,
  ): Promise<InventoryMovement[]> {
    const repo = (manager ?? this.dataSource.manager).getRepository(
      InventoryMovement,
    );
    return repo.find({
      where: { inventoryDetailId: detailId },
      order: { createdAt: 'ASC' },
    });
  }

  protected async getActiveReservationsForDetail(
    detailId: string,
    manager?: EntityManager,
  ): Promise<number> {
    const em = manager ?? this.dataSource.manager;
    const result = await em
      .createQueryBuilder(InventoryReservation, 'res')
      .select('COALESCE(SUM(res.quantity), 0)', 'total')
      .where('res.inventoryDetailId = :detailId', { detailId })
      .andWhere('res.status = :activeStatus', {
        activeStatus: ReservationStatus.ACTIVE,
      })
      .andWhere('res.expiresAt > NOW()')
      .getRawOne();

    return Number(result?.total || 0);
  }

  private assertReconciliationAuthorization(user: any): void {
    if (!user) {
      throw new ForbiddenException(
        'Se requiere usuario autenticado para reconciliación',
      );
    }

    const roles: string[] = (user.roles || []).map((r: any) =>
      typeof r === 'string'
        ? r.toUpperCase()
        : String(r.name || '').toUpperCase(),
    );
    const permissions: string[] = user.permissions || [];

    const isGlobalAdmin =
      roles.includes('ADMIN') ||
      roles.includes('SUPERADMIN') ||
      roles.includes('AUDITOR') ||
      permissions.includes('*') ||
      permissions.includes('inventory:reconcile') ||
      permissions.includes('inventory:adjust:all-branches');

    if (!isGlobalAdmin) {
      throw new ForbiddenException(
        'Acceso denegado: Se requieren permisos de administrador o auditor para reconciliación de inventario',
      );
    }
  }
}
