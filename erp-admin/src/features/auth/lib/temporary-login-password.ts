"use client";

// Solo vive en memoria durante la transición al cambio obligatorio.
let pendingPassword = "";
let expirationTimer: ReturnType<typeof setTimeout> | undefined;

export function clearTemporaryLoginPassword() {
  pendingPassword = "";
  clearTimeout(expirationTimer);
}

export function storeTemporaryLoginPassword(password: string) {
  clearTemporaryLoginPassword();
  pendingPassword = password;
  expirationTimer = setTimeout(clearTemporaryLoginPassword, 60_000);
}

export function takeTemporaryLoginPassword(): string {
  const password = pendingPassword;
  clearTemporaryLoginPassword();
  return password;
}
