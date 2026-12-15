import { ModuleCode } from '../../users/enums/module-code.enum';

export interface ModuleDefinition {
  code: ModuleCode;
  label: string;
  description: string;
  atomicPermissions: readonly string[];
}

// Discrepancia de controladores: suppliers se consume como 'suppliers:*' en controladores estándar y 'providers:*' en alias legacy
const SUPPLIERS_PERMISSIONS: readonly string[] = Object.freeze([
  'suppliers:read',
  'suppliers:create',
  'suppliers:update',
  'suppliers:delete',
  'providers:read',
  'providers:create',
  'providers:update',
  'providers:delete',
]);

const PURCHASES_PERMISSIONS: readonly string[] = Object.freeze([
  'purchases:read',
  'purchases:create',
  'purchases:update',
  'purchases:delete',
  'purchases:approve',
  'purchases:receive',
  'purchases:write',
  'suppliers:read',
  'providers:read',
]);

const PRODUCTS_PERMISSIONS: readonly string[] = Object.freeze([
  'products:read',
  'products:create',
  'products:update',
  'products:delete',
  'categories:read',
  'categories:create',
  'categories:update',
  'categories:delete',
  'product-categories:read',
  'product-categories:create',
  'product-categories:update',
  'product-categories:delete',
  'branches:read',
  'branches:create',
  'branches:update',
  'branches:delete',
]);

const INVENTORY_PERMISSIONS: readonly string[] = Object.freeze([
  'inventory:read',
  'inventory:adjust',
  'inventory:reconcile',
  'inventory:write',
]);

const CUSTOMERS_PERMISSIONS: readonly string[] = Object.freeze([
  'customers:read',
  'customers:create',
  'customers:update',
  'customers:delete',
]);

const POS_PERMISSIONS: readonly string[] = Object.freeze([
  'pos:read',
  'pos:access',
  'pos.products.read',
  'pos:checkout',
  'sales:create',
  'pos.sales.create',
  'pos.discounts.apply',
  'pos:manage_services',
  'pos.services.manage',
  'services:read',
  'services:create',
  'services:update',
  'services:delete',
]);

const ORDERS_PERMISSIONS: readonly string[] = Object.freeze([
  'orders:read',
  'orders:update',
]);

// Exclusión crítica: reembolsos (payments:refund) y reversas contables son financieras sensibles, separadas de sales
const SALES_PERMISSIONS: readonly string[] = Object.freeze([
  'sales:read',
  'sales:create',
  'pos.sales.create',
  'pos:sales:read',
]);

// Exclusión crítica de seguridad: creación/edición de usuarios, asignación de roles y desbloqueo reservados exclusivamente a ADMIN
const TEAM_PERMISSIONS: readonly string[] = Object.freeze([
  'users:read',
  'roles:read',
]);

const CMS_PERMISSIONS: readonly string[] = Object.freeze([
  'CONTENT_READ',
  'CONTENT_WRITE',
  'CONTENT_DELETE',
  'CONTENT_PUBLISH',
  'content:read',
  'content:write',
  'content:delete',
  'content:publish',
]);

export const MODULE_DEFINITIONS: readonly ModuleDefinition[] = Object.freeze([
  {
    code: ModuleCode.DASHBOARD,
    label: 'Dashboard',
    description: 'Acceso exclusivo de lectura al panel de métricas y KPIs',
    atomicPermissions: Object.freeze(['dashboard:read']),
  },
  {
    code: ModuleCode.SUPPLIERS,
    label: 'Proveedores',
    description: 'Gestión y mantenimiento del directorio de proveedores',
    atomicPermissions: SUPPLIERS_PERMISSIONS,
  },
  {
    code: ModuleCode.PURCHASES,
    label: 'Compras',
    description: 'Gestión y registro de órdenes de compra y reabastecimiento',
    atomicPermissions: PURCHASES_PERMISSIONS,
  },
  {
    code: ModuleCode.PRODUCTS,
    label: 'Productos',
    description: 'Mantenimiento del catálogo de productos y categorías',
    atomicPermissions: PRODUCTS_PERMISSIONS,
  },
  {
    code: ModuleCode.INVENTORY,
    label: 'Inventario',
    description: 'Consulta de stock, movimientos y ajustes manuales',
    atomicPermissions: INVENTORY_PERMISSIONS,
  },
  {
    code: ModuleCode.CUSTOMERS,
    label: 'Clientes',
    description: 'Consulta y administración de clientes ERP',
    atomicPermissions: CUSTOMERS_PERMISSIONS,
  },
  {
    code: ModuleCode.POS,
    label: 'Punto de Venta',
    description: 'Operación de caja, catálogo POS y servicios cobrables',
    atomicPermissions: POS_PERMISSIONS,
  },
  {
    code: ModuleCode.ORDERS,
    label: 'Pedidos',
    description: 'Seguimiento y cambio de estado de pedidos omnicanal',
    atomicPermissions: ORDERS_PERMISSIONS,
  },
  {
    code: ModuleCode.SALES,
    label: 'Ventas',
    description: 'Consulta y registro de transacciones comerciales',
    atomicPermissions: SALES_PERMISSIONS,
  },
  {
    code: ModuleCode.TEAM,
    label: 'Equipo',
    description: 'Visualización de integrantes y roles del equipo',
    atomicPermissions: TEAM_PERMISSIONS,
  },
  {
    code: ModuleCode.CMS,
    label: 'Gestión de Contenido',
    description: 'Administración y publicación de contenido del sitio (CMS)',
    atomicPermissions: CMS_PERMISSIONS,
  },
]);

export const MODULE_TO_PERMISSIONS_MAP: Readonly<
  Record<ModuleCode, readonly string[]>
> = Object.freeze(
  MODULE_DEFINITIONS.reduce(
    (acc, def) => {
      acc[def.code] = def.atomicPermissions;
      return acc;
    },
    {} as Record<ModuleCode, readonly string[]>,
  ),
);

export const ALL_CANONICAL_PERMISSIONS: readonly string[] = Object.freeze(
  Array.from(
    new Set([
      ...MODULE_DEFINITIONS.flatMap((def) => def.atomicPermissions),
      'notifications.read',
      'notifications.update',
      'notifications.delete',
      'notifications.admin',
      'notifications.manage.all',
      'notifications:read',
      'notifications:update',
      'notifications:delete',
      'notifications:create',
    ]),
  ),
);

const MODULE_ALIASES: Readonly<Record<string, ModuleCode>> = Object.freeze({
  dashboard: ModuleCode.DASHBOARD,
  suppliers: ModuleCode.SUPPLIERS,
  proveedores: ModuleCode.SUPPLIERS,
  providers: ModuleCode.SUPPLIERS,
  purchases: ModuleCode.PURCHASES,
  compras: ModuleCode.PURCHASES,
  products: ModuleCode.PRODUCTS,
  productos: ModuleCode.PRODUCTS,
  inventory: ModuleCode.INVENTORY,
  inventario: ModuleCode.INVENTORY,
  customers: ModuleCode.CUSTOMERS,
  clientes: ModuleCode.CUSTOMERS,
  pos: ModuleCode.POS,
  'punto de venta': ModuleCode.POS,
  'punto-de-venta': ModuleCode.POS,
  orders: ModuleCode.ORDERS,
  pedidos: ModuleCode.ORDERS,
  sales: ModuleCode.SALES,
  ventas: ModuleCode.SALES,
  team: ModuleCode.TEAM,
  equipo: ModuleCode.TEAM,
  users: ModuleCode.TEAM,
  cms: ModuleCode.CMS,
  content: ModuleCode.CMS,
  'content-manager': ModuleCode.CMS,
  'gestion de contenido': ModuleCode.CMS,
  'gestion-de-contenido': ModuleCode.CMS,
});

export function normalizeModuleCode(raw: string): ModuleCode | null {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return MODULE_ALIASES[normalized] || null;
}
