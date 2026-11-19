// src/inventory/enums/movement-type.enum.ts
export enum MovementType {
  IN = 'Entrada',
  OUT = 'Salida',
  ADJUST = 'Ajuste',
  RESERVE = 'Reserva',
  CONSUME = 'Consumo',
  RELEASE = 'Liberacion',
}

export const PHYSICAL_MOVEMENT_TYPES: readonly MovementType[] = [
  MovementType.IN,
  MovementType.OUT,
  MovementType.ADJUST,
  MovementType.CONSUME,
];

export const LOGICAL_MOVEMENT_TYPES: readonly MovementType[] = [
  MovementType.RESERVE,
  MovementType.RELEASE,
];

export function isPhysicalMovement(type: MovementType): boolean {
  return PHYSICAL_MOVEMENT_TYPES.includes(type);
}

export function isLogicalMovement(type: MovementType): boolean {
  return LOGICAL_MOVEMENT_TYPES.includes(type);
}
