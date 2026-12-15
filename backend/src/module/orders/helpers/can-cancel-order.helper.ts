import { OrderStatus } from '../enums/order-status.enum';

export type CancellationRoleGroup = 'CUSTOMER' | 'ADMIN' | 'STAFF' | 'NONE';

export interface CancellableOrderShape {
  status?: OrderStatus | string | null;
  customerId?: string | null;
  delivery?: {
    branchId?: string | null;
  } | null;
}

function extractNormalizedRoles(actor: any): string[] {
  if (!actor || typeof actor !== 'object') {
    return [];
  }

  const collected: string[] = [];

  if (Array.isArray(actor.roles)) {
    for (const item of actor.roles) {
      const roleName = typeof item === 'string' ? item : item?.name;
      if (typeof roleName === 'string' && roleName.trim().length > 0) {
        collected.push(roleName.trim().toUpperCase());
      }
    }
  }

  for (const field of [actor.role, actor.rol, actor.type]) {
    const val = typeof field === 'string' ? field : field?.name;
    if (typeof val === 'string' && val.trim().length > 0) {
      collected.push(val.trim().toUpperCase());
    }
  }

  return collected;
}

export function resolveCancellationRoleGroup(
  actor: any,
): CancellationRoleGroup {
  if (!actor) {
    return 'NONE';
  }

  if (typeof actor === 'string') {
    return 'ADMIN';
  }

  const roles = extractNormalizedRoles(actor);

  if (roles.some((r) => r === 'CUSTOMER' || r === 'CLIENTE')) {
    return 'CUSTOMER';
  }

  const permissions: string[] = Array.isArray(actor.permissions)
    ? actor.permissions.map((p: any) => String(p).trim().toLowerCase())
    : [];

  if (
    roles.some(
      (r) => r === 'ADMIN' || r === 'SUPERADMIN' || r === 'ADMINISTRADOR',
    ) ||
    permissions.includes('orders:update') ||
    permissions.includes('orders:cancel')
  ) {
    return 'ADMIN';
  }

  if (
    roles.some((r) =>
      [
        'STAFF',
        'CAJERO',
        'CASHIER',
        'VENDEDOR',
        'BODEGA',
        'WAREHOUSE',
        'EMPLEADO',
      ].includes(r),
    )
  ) {
    return 'STAFF';
  }

  return 'NONE';
}

export function canCancelOrder(
  order: CancellableOrderShape | null | undefined,
  actor: any,
): boolean {
  if (!order || !order.status) {
    return false;
  }

  const status = String(order.status).trim().toUpperCase();

  if (status === OrderStatus.DELIVERED || status === OrderStatus.CANCELLED) {
    return false;
  }

  const roleGroup = resolveCancellationRoleGroup(actor);
  if (roleGroup === 'NONE') {
    return false;
  }

  if (roleGroup === 'CUSTOMER') {
    const actorId = actor?.id ?? actor?.customerId ?? actor?.userId ?? null;
    if (
      !actorId ||
      !order.customerId ||
      String(order.customerId) !== String(actorId)
    ) {
      return false;
    }

    return status === OrderStatus.NEW || status === OrderStatus.PENDING;
  }

  if (roleGroup === 'ADMIN') {
    return (
      status === OrderStatus.NEW ||
      status === OrderStatus.PENDING ||
      status === OrderStatus.READY_FOR_PICKUP ||
      status === OrderStatus.ON_ROUTE ||
      status === 'PAID'
    );
  }

  const actorBranchId = actor?.branchId ?? actor?.assignedBranchId ?? null;
  const orderBranchId = order?.delivery?.branchId ?? null;
  if (
    actorBranchId &&
    orderBranchId &&
    String(actorBranchId) !== String(orderBranchId)
  ) {
    return false;
  }

  const roles = extractNormalizedRoles(actor);
  const isWarehouseOnly =
    roles.some((r) => r === 'BODEGA' || r === 'WAREHOUSE') &&
    !roles.some(
      (r) =>
        r === 'STAFF' ||
        r === 'CAJERO' ||
        r === 'CASHIER' ||
        r === 'VENDEDOR',
    );

  if (isWarehouseOnly) {
    return status === OrderStatus.NEW || status === OrderStatus.PENDING;
  }

  return (
    status === OrderStatus.NEW ||
    status === OrderStatus.PENDING ||
    status === OrderStatus.READY_FOR_PICKUP ||
    status === 'PAID'
  );
}
