import { ConflictException } from '@nestjs/common';

export class ImmutableLedgerException extends ConflictException {
  constructor(
    message = 'El historial de movimientos de inventario es estrictamente inmutable (append-only). Las operaciones de actualización o eliminación están prohibidas.',
  ) {
    super({
      code: 'IMMUTABLE_INVENTORY_LEDGER',
      message,
    });
  }
}
