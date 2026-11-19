import { NotificationType } from '../enums/notification-type.enum';
import { NotificationTab } from '../enums/notification-tab.enum';
import { ModuleCode } from '../../users/enums/module-code.enum';
import { TECHNICAL_NOTIFICATION_EVENTS } from './technical-events.constant';

export const NOTIFICATION_TYPE_TO_TAB: Readonly<
  Record<NotificationType, NotificationTab>
> = {
  [NotificationType.ORDER_STATUS_CHANGED]: NotificationTab.ORDERS,
  [NotificationType.FAVORITE_PRICE_DROPPED]: NotificationTab.OFFERS,
  [NotificationType.SYSTEM_ANNOUNCEMENT]: NotificationTab.SYSTEM,
};

export const NOTIFICATION_TAB_TO_TYPES: Readonly<
  Record<Exclude<NotificationTab, NotificationTab.ALL>, NotificationType[]>
> = {
  [NotificationTab.ORDERS]: [NotificationType.ORDER_STATUS_CHANGED],
  [NotificationTab.OFFERS]: [NotificationType.FAVORITE_PRICE_DROPPED],
  [NotificationTab.SYSTEM]: [NotificationType.SYSTEM_ANNOUNCEMENT],
};

export function getNotificationTab(
  type?: string | NotificationType | null,
): NotificationTab {
  if (!type) {
    return NotificationTab.SYSTEM;
  }

  const normalized = type as NotificationType;
  return NOTIFICATION_TYPE_TO_TAB[normalized] ?? NotificationTab.SYSTEM;
}

export function getNotificationTypesForTab(
  tab?: NotificationTab | string | null,
): NotificationType[] | null {
  if (!tab || tab === 'ALL') {
    return null;
  }

  return (
    NOTIFICATION_TAB_TO_TYPES[
      tab as Exclude<NotificationTab, NotificationTab.ALL>
    ] ?? null
  );
}

export const NOTIFICATION_TYPE_TO_MODULE_MAP: Readonly<
  Record<string, ModuleCode>
> = {
  [NotificationType.ORDER_STATUS_CHANGED]: ModuleCode.ORDERS,
  [TECHNICAL_NOTIFICATION_EVENTS.ORDER_PENDING_CONFIRMATION]: ModuleCode.ORDERS,
  [TECHNICAL_NOTIFICATION_EVENTS.ORDER_READY_FOR_DISPATCH]: ModuleCode.ORDERS,
  [TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK]: ModuleCode.INVENTORY,
  [TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_LOW_STOCK]: ModuleCode.INVENTORY,
  [TECHNICAL_NOTIFICATION_EVENTS.CUSTOMER_REGISTERED]: ModuleCode.CUSTOMERS,
  [NotificationType.FAVORITE_PRICE_DROPPED]: ModuleCode.CUSTOMERS,
  ORDERS: ModuleCode.ORDERS,
  INVENTORY: ModuleCode.INVENTORY,
  CUSTOMERS: ModuleCode.CUSTOMERS,
  PURCHASES: ModuleCode.PURCHASES,
  SUPPLIERS: ModuleCode.SUPPLIERS,
  PRODUCTS: ModuleCode.PRODUCTS,
  SALES: ModuleCode.SALES,
  POS: ModuleCode.POS,
  TEAM: ModuleCode.TEAM,
  CMS: ModuleCode.CMS,
  DASHBOARD: ModuleCode.DASHBOARD,
};

export const MODULE_CODE_TO_DB_MAP: Readonly<Record<ModuleCode, string>> = {
  [ModuleCode.DASHBOARD]: 'DASHBOARD',
  [ModuleCode.SUPPLIERS]: 'SUPPLIERS',
  [ModuleCode.PURCHASES]: 'PURCHASES',
  [ModuleCode.PRODUCTS]: 'PRODUCTS',
  [ModuleCode.INVENTORY]: 'INVENTORY',
  [ModuleCode.CUSTOMERS]: 'CUSTOMERS',
  [ModuleCode.POS]: 'POS',
  [ModuleCode.ORDERS]: 'ORDERS',
  [ModuleCode.SALES]: 'SALES',
  [ModuleCode.TEAM]: 'TEAM',
  [ModuleCode.CMS]: 'CMS',
};

export function resolveModuleForNotificationType(
  type?: string | null,
): ModuleCode | null {
  if (!type) return null;
  return NOTIFICATION_TYPE_TO_MODULE_MAP[type] ?? null;
}

export function resolveUserAllowedNotificationModules(
  user?: {
    roles?: string[];
    permissions?: string[];
    modulePermissions?: Array<
      string | { moduleCode?: string; module?: string }
    >;
    isPrivileged?: boolean;
  } | null,
): string[] | null {
  if (!user) return [];

  const isPrivileged =
    user.isPrivileged === true ||
    user.roles?.includes('ADMIN') ||
    user.roles?.includes('SUPERADMIN') ||
    user.permissions?.includes('notifications.admin') ||
    user.permissions?.includes('notifications.manage.all');

  if (isPrivileged) {
    return null;
  }

  const rawModules = user.modulePermissions;
  if (!rawModules || !Array.isArray(rawModules) || rawModules.length === 0) {
    return [];
  }

  const allowedDbModules: string[] = [];
  for (const item of rawModules) {
    const code =
      typeof item === 'string' ? item : item?.moduleCode || item?.module;
    if (code && typeof code === 'string') {
      const normalized = code.trim().toLowerCase();
      const dbModule = MODULE_CODE_TO_DB_MAP[normalized as ModuleCode];
      if (dbModule && !allowedDbModules.includes(dbModule)) {
        allowedDbModules.push(dbModule);
      }
    }
  }

  return allowedDbModules;
}
