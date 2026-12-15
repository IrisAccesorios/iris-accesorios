import { WompiLinkStatus } from '../types/wompi.types';

export const PAYMENT_INITIATION_PORT = 'PAYMENT_INITIATION_PORT';

export interface InitiatePaymentInput {
  orderId: string;
  orderNumber: string;
  amount: string;
  currency: string;
  customerEmail?: string | null;
  customerName?: string | null;
  redirectUrl?: string | null;
  idempotencyKey: string;
}

export interface InitiatePaymentResult {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  linkId: string;
  checkoutUrl: string;
  linkStatus: WompiLinkStatus;
  expiresAt?: Date | null;
}

export interface RetryPaymentLinkInput {
  orderId: string;
  orderNumber: string;
  previousLinkId?: string | null;
  amount: string;
  currency: string;
  customerEmail?: string | null;
  customerName?: string | null;
  redirectUrl?: string | null;
  idempotencyKey: string;
}

/**
 * Puerto de responsabilidad de Checkout / Inicio de intento de pago online.
 * Genera o reintenta un enlace de pago sin aprobar anticipadamente la orden ni
 * consumir stock físico antes de la confirmación bancaria.
 */
export interface PaymentInitiationPort {
  initiateOnlinePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentResult>;

  retryOnlinePaymentLink(
    input: RetryPaymentLinkInput,
  ): Promise<InitiatePaymentResult>;

  cancelActiveLink(linkId: string): Promise<void>;
}
