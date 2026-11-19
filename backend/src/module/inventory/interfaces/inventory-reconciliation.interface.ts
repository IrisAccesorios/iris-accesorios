import { InventoryMovement } from '../entities/inventory-movement.entity';

export type CutoffClassification = 'PRE_MIGRATION' | 'POST_MIGRATION';

export interface ReconciliationDiscrepancy {
  branchId: string | null;
  inventoryId: string;
  inventoryDetailId: string;
  productVariantId: string | null;
  sku: string;
  persistedStock: number;
  ledgerCalculatedStock: number;
  discrepancy: number; // persistedStock - ledgerCalculatedStock
  cutoffClassification: CutoffClassification;
  lastMovementReference: string | null;
  lastMovementDate: Date | null;
  activeReservationsCount: number;
}

export interface ReconciliationReport {
  totalEvaluated: number;
  discrepanciesCount: number;
  preMigrationCount: number;
  postMigrationCount: number;
  netDiscrepancyUnits: number;
  dryRun: boolean;
  items: ReconciliationDiscrepancy[];
  csv?: string;
}

export interface ReconciliationRepairResult {
  dryRun: boolean;
  totalEvaluated: number;
  repairedCount: number;
  skippedCount: number;
  movements: InventoryMovement[];
  discrepancies: ReconciliationDiscrepancy[];
}

