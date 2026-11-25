

export type PermissionCode =
  | "dashboard:read"
  | "products:read"
  | "orders:read"
  | "pos:access"
  | "inventory:read"
  | "customers:read"
  | "users:read"
  | "suppliers:read"
  | "purchases:read"
  | "CONTENT_READ"
  | "CONTENT_WRITE"
  | "notifications.read"
  | "branches:read"
  | "branches:create"
  | "branches:update";

export interface UserPermissions {
  permissions: PermissionCode[];
}
