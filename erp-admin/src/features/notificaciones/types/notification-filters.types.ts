export type NotificationModuleFilter =
  | "ALL"
  | "ORDERS"
  | "INVENTORY"
  | "CUSTOMERS";

export type NotificationPriorityFilter =
  | "ALL"
  | "HIGH"
  | "MEDIUM"
  | "LOW";

export type NotificationStatusFilter =
  | "ALL"
  | "NEW"
  | "IN_REVIEW"
  | "RESOLVED";

export interface NotificationFilters {
  module: NotificationModuleFilter;
  priority: NotificationPriorityFilter;
  status: NotificationStatusFilter;
}

