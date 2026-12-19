import {
  CreateWompiLinkInput,
  WompiLinkDetails,
  WompiLinkDisableResult,
  WompiLinkResult,
  WompiReceiptFile,
  WompiTransactionDetails,
} from '../types/wompi.types';

export const WOMPI_PROVIDER = 'WOMPI_PROVIDER';

/**
 * Contrato desacoplado de integración con Wompi El Salvador (https://docs.wompi.sv/).
 * El dominio de pagos y órdenes interactúa exclusivamente contra este puerto;
 * las implementaciones concretas (MockWompiProvider o el futuro cliente HTTP OAuth)
 * encapsulan autenticación, transporte y mapeo de payloads externos.
 */
export interface WompiProvider {
  /** Mapeado a POST /EnlacePago */
  createLink(input: CreateWompiLinkInput): Promise<WompiLinkResult>;

  /** Mapeado a GET /EnlacePago/{id} */
  getLink(linkId: string): Promise<WompiLinkDetails>;

  /** Mapeado a PUT /EnlacePago/{id}/desactivar */
  disableLink(linkId: string): Promise<WompiLinkDisableResult>;

  /** Mapeado a GET /TransaccionCompra/{id} */
  getTransaction(transactionId: string): Promise<WompiTransactionDetails>;

  /** Mapeado a GET /TransaccionCompra/{idTransaccion}/comprobante */
  getReceipt(transactionId: string): Promise<WompiReceiptFile>;
}
