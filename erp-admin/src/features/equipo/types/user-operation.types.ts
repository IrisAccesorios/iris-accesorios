export interface UserRole {
  id: string;
  name: string;
  description?: string;
}

export interface UserOperationDetails {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  roles: UserRole[];
}

export interface UnlockedUserRole {
  id: string;
  name: string;
  description?: string | null;
}

export interface UnlockedUserDetails {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  isBlocked: boolean;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  roles: UnlockedUserRole[];
}
