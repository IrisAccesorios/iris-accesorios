/**
 * BE-FIX-INV-11: Catálogo oficial de motivos para ajustes manuales de inventario.
 */
export enum AdjustmentReason {
  DAMAGED = 'DAMAGED',
  SHRINKAGE = 'SHRINKAGE',
  COUNT_CORRECTION = 'COUNT_CORRECTION',
  FOUND = 'FOUND',
  EXPIRED = 'EXPIRED',
  INTERNAL_USE = 'INTERNAL_USE',
  LEDGER_RECONCILIATION = 'LEDGER_RECONCILIATION',
}

