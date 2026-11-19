export interface CurrentUserContext {
  userId?: string;
  email?: string;
  ipAddress?: string;
  userAgent?: string;
  roles?: string[];
  [key: string]: any;
}
