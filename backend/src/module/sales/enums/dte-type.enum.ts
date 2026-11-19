/**
 * Catálogo técnico DTE (Documentos Tributarios Electrónicos - Ministerio de Hacienda).
 * IMPORTANTE: El tipo '05' (Nota de Crédito) es un valor técnico reservado exclusivamente
 * para flujos posteriores de anulación o ajuste, y está prohibido en el checkout ordinario de POS.
 */
export enum DteType {
  FACTURA = '01', // Factura de Consumidor Final
  CREDITO_FISCAL = '03', // Comprobante de Crédito Fiscal (CCF)
  NOTA_CREDITO = '05', // Nota de Crédito (Reservado técnicamente)
}
