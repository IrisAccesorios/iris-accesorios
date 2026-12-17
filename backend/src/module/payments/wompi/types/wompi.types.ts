export type WompiLinkStatus = 'ACTIVE' | 'PAID' | 'DISABLED' | 'EXPIRED';

export type WompiTransactionStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'DECLINED'
  | 'VOIDED'
  | 'ERROR';

export type WompiPaymentForm =
  | 'CARDS'
  | 'AGRICOLA'
  | 'QUICKPAY'
  | 'BNPL'
  | 'N1CO'
  | 'UNSPECIFIED';

export interface CreateWompiLinkInput {
  /** Monto autoritativo calculado por el backend en USD. */
  amount: number;
  /** Código de moneda ISO-4217. Por defecto 'USD' para El Salvador. */
  currency?: string;
  /** Referencia de negocio única (ej. orderNumber o paymentAttemptId). */
  reference: string;
  /** Descripción visible en el enlace de pago de Wompi. */
  description: string;
  /** Correo electrónico del comprador para notificaciones o trazabilidad. */
  customerEmail?: string | null;
  /** Nombre completo del comprador. */
  customerName?: string | null;
  /** URL de retorno en frontend una vez completado o cancelado el pago. */
  redirectUrl?: string | null;
  /** URL pública de notificación webhook servidor-a-servidor (opcional según configuración). */
  webhookUrl?: string | null;
  /** Fecha límite de vigencia del enlace de pago. */
  expiresAt?: Date | null;
  /** Formas de pago habilitadas en Wompi (pendiente de definición final de formaPago). */
  allowedPaymentForms?: WompiPaymentForm[];
  /** Metadatos adicionales agnósticos al transporte. */
  metadata?: Record<string, string | number | boolean | null>;
}

export interface WompiLinkResult {
  linkId: string;
  urlEnlace: string;
  qrCodeUrl?: string | null;
  status: WompiLinkStatus;
  reference: string;
  amount: string;
  currency: string;
  expiresAt?: Date | null;
  createdAt: Date;
}

export interface WompiLinkDetails {
  linkId: string;
  urlEnlace: string;
  status: WompiLinkStatus;
  amount: string;
  currency: string;
  reference?: string | null;
  transactionId?: string | null;
  expiresAt?: Date | null;
}

export interface WompiLinkDisableResult {
  linkId: string;
  disabled: boolean;
  status: WompiLinkStatus;
  disabledAt: Date;
}

export interface WompiTransactionDetails {
  transactionId: string;
  linkId?: string | null;
  reference?: string | null;
  status: WompiTransactionStatus;
  amount: string;
  currency: string;
  authorizationCode?: string | null;
  paymentForm?: string | null;
  cardLastFour?: string | null;
  cardBrand?: string | null;
  processedAt?: Date | null;
  isSandbox: boolean;
  failureReason?: string | null;
}

export interface WompiReceiptFile {
  transactionId: string;
  fileName: string;
  contentType: string;
  content: Buffer;
  byteLength: number;
}
