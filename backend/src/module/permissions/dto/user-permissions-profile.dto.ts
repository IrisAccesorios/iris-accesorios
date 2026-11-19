import { ModuleCode } from '../../users/enums/module-code.enum';

export interface UserSummaryDto {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string | null;
  isActive?: boolean;
}

export class UserPermissionsProfileDto {
  assignedModules!: ModuleCode[];
  resolvedPermissions!: string[];
  visualRoles!: string[];
  isPrivileged!: boolean;
  user!: UserSummaryDto;
}
