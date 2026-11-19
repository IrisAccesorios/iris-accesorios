
export interface ModulePermissionOption {
  code: string;
  label: string;
  description: string;
}

export interface ModulePermissionsCatalogResponse {
  data: ModulePermissionOption[];
}

export interface UserModulePermission {
  moduleCode: string;
  label: string;
  description: string;
  enabled: boolean;
}

export interface UserModulePermissions {
  userId: string;
  visualRoles: string[];
  isPrivileged: boolean;
  assignedModules: string[];
  modules: UserModulePermission[];
}

export interface UpdateModulePermissionsPayload {
  modulePermissions: string[];
}
