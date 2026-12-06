export interface PasswordRevealBoxProps {
  password: string;
  /** Horas hasta el vencimiento. Usa null cuando el flujo no informa un plazo. */
  expiresInHours?: number | null;
}
