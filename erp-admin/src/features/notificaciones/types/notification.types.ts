import type { PaginationMetadata } from "@/types/pagination.types";

export type NotificationModule =
  | "ORDERS"
  | "INVENTORY"
  | "CUSTOMERS";

export type NotificationPriority =
  | "HIGH"
  | "MEDIUM"
  | "LOW";

export type NotificationStatus =
  | "NEW"
  | "IN_REVIEW"
  | "RESOLVED";

export interface NotificationOrderRef {
  id?: string;
  orderNumber?: string;
}

export interface NotificationProductRef {
  id?: string;
  commercialName?: string;
  price?: number;
}

export interface NotificationItem {
  id: string;
  type: string;
  tab?: string;

  title: string;
  message: string;

  orderRef?: NotificationOrderRef | null;
  productRef?: NotificationProductRef | null;

  metadata?: Record<string, unknown> | null;
  actionUrl?: string | null;

  isRead: boolean;
  readAt?: string | null;

  module?: NotificationModule;
  priority?: NotificationPriority;
  status?: NotificationStatus;

  referenceId?: string | null;
  referenceType?: string | null;

  createdAt: string;
}

export interface NotificationPaginationMeta extends PaginationMetadata {
  unreadCount: number;
}

/**
 * Respuesta interna utilizada por el Frontend.
 *
 * El servicio transforma la respuesta del Backend
 * data.notifications -> items.
 */
export interface NotificationsResponse {
  items: NotificationItem[];
  meta: NotificationPaginationMeta;
}

export interface BackendNotificationsResponse {
  success: boolean;
  data: {
    notifications: NotificationItem[];
    meta: NotificationPaginationMeta;
  };
}

export interface UnreadNotificationCount {
  count: number;
}

export interface MarkNotificationAsReadResponse {
  unreadCount: number;
}

export interface MarkNotificationsAsReadResponse {
  requestedCount: number;
  updatedCount: number;
  alreadyReadCount: number;
  affectedCount?: number;
}

export interface MarkAllNotificationsAsReadResponse {
  updatedCount: number;
  unreadCount: number;
}

export interface NotificationKpiCount {
  count: number;
}