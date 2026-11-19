export type RequestCodeBody = {
  email: string;
};

export type VerifyCodeBody = RequestCodeBody & {
  code: string;
};

export type RecoveryAuthorization = {
  resetAuthorization: string;
  expiresIn: number;
};

export type ResetPasswordBody = {
  resetAuthorization: string;
  newPassword: string;
  confirmPassword: string;
};

export type RecoveryMessage = {
  message: string;
};

export type RecoverySuccess<T> = {
  success: true;
  data: T;
};

export type RecoveryError = {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  timestamp: string;
};
