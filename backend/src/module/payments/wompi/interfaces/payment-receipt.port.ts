export const PAYMENT_RECEIPT_PORT = 'PAYMENT_RECEIPT_PORT';

export interface GetPaymentReceiptInput {
  orderId: string;
  orderNumber: string;
  paymentId: string;
  transactionId: string;
}

export interface PaymentReceiptMetadata {
  orderId: string;
  paymentId: string;
  transactionId: string;
  storageKey: string;
  downloadUrl: string;
  contentType: string;
  fileName: string;
  cachedInStorage: boolean;
}

export interface PaymentReceiptDownload {
  fileName: string;
  contentType: string;
  content: Buffer;
  byteLength: number;
}

/**
 * Puerto de gestión y recuperación de comprobantes bancarios de Wompi.
 * Nota de dominio: El comprobante de Wompi es exclusivamente bancario y no
 * sustituye un Documento Tributario Electrónico (DTE / factura fiscal).
 */
export interface PaymentReceiptPort {
  ensureAndGetReceiptMetadata(
    input: GetPaymentReceiptInput,
  ): Promise<PaymentReceiptMetadata>;

  getReceiptDownload(
    input: GetPaymentReceiptInput,
  ): Promise<PaymentReceiptDownload>;
}
