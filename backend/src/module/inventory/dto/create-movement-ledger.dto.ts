import { MovementType } from '../enums/movement-type.enum';
import { MovementReferenceType } from '../enums/movement-reference-type.enum';
import { MovementChannel } from '../enums/movement-channel.enum';

export interface CreateMovementLedgerDto {
  type: MovementType;
  quantity: number;
  referenceType?: MovementReferenceType | string;
  referenceId?: string;
  productVariantId?: string | null;
  productId?: string | null;
  inventoryDetailId?: string | null;
  branchId?: string | null;
  userId?: string | null;
  idempotencyKey?: string | null;
  notes?: string | null;
  channel?: MovementChannel;
}
