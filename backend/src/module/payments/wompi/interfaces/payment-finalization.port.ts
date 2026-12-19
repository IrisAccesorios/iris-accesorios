import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiTransactionStatus } from '../types/wompi.types';

export const PAYMENT_FINALIZATION_PORT = 'PAYMENT_FINALIZATION_PORT';

export interface FinalizePaymentFromGatewayInput {
  orderId?: string | null;
  linkId?: string | null;
  transactionId: string;
  gatewayStatus: WompiTransactionStatus;
  amount: string;
  currency: string;
  authorizationCode?: string | null;
  paymentForm?: string | null;
  cardLastFour?: string | null;
  cardBrand?: string | null;
  rawEventId?: string | null;
  processedAt?: Date | null;
}

export interface FinalizePaymentResult {
  orderId: string;
  paymentId: string;
  paymentStatus: PaymentStatus;
  alreadyFinalized: boolean;
  stockCommitted: boolean;
  metricsCounted: boolean;
  correlationId: string;
}

/**
 * Puerto de finalización atómica de pago y orden.
 * Ejecuta de forma idempotente bajo bloqueo pesimista la transición de Payment,
 * actualización del estado de la Order, compromiso/liberación de inventario y
 * contabilización de métricas de cliente tras confirmación verificada de Wompi.
 */
export interface PaymentFinalizationPort {
  finalizeFromGatewayNotification(
    input: FinalizePaymentFromGatewayInput,
  ): Promise<FinalizePaymentResult>;

  reconcilePendingAttempt(paymentId: string): Promise<FinalizePaymentResult>;
}
