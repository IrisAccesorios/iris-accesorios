import {
  WompiAplicativoResponse,
  WompiCreateLinkRequest,
  WompiCreateLinkResponse,
  WompiDisableLinkResponse,
  WompiGetLinkResponse,
  WompiTransactionResponse,
} from '../wompi-external.dtos';

/**
 * Fixtures sanitizados del contrato OpenAPI v1 de Wompi El Salvador.
 * No contienen credenciales reales ni datos personales (PII).
 */
export const WOMPI_CREATE_LINK_REQUEST_FIXTURE: WompiCreateLinkRequest = {
  identificadorEnlaceComercio: 'ORD-TEST-0001',
  monto: 45.5,
  nombreProducto: 'Pedido Ecommerce ORD-TEST-0001',
  formaPago: {
    permitirTarjetaCreditoDebido: true,
    permitirPagoConPuntoAgricola: false,
    permitirPagoEnCuotasAgricola: false,
    permitirPagoEnBitcoin: false,
    permitePagoQuickPay: false,
  },
  cantidad: 1,
  infoProducto: {
    descripcionProducto: 'Compra de accesorios en tienda en línea',
  },
  configuracion: {
    urlRedirect: 'https://tienda.example.invalid/checkout/resultado',
    urlWebhook: 'https://api.example.invalid/api/v1/payments/wompi/webhook',
    esMontoEditable: false,
    esCantidadEditable: false,
    duracionInterfazIntentoMinutos: 15,
    notificarTransaccionCliente: false,
  },
  limitesDeUso: {
    cantidadMaximaPagosExitosos: 1,
  },
};

export const WOMPI_CREATE_LINK_RESPONSE_FIXTURE: WompiCreateLinkResponse = {
  idEnlace: 900123,
  urlEnlace: 'https://lk.wompi.sv/MockLink01',
  urlEnlaceLargo: 'https://pagos.wompi.sv/EnlacePago/MockLink01',
  urlQrCodeEnlace: 'https://api.wompi.sv/qr/MockLink01.png',
  estaProductivo: false,
};

export const WOMPI_GET_LINK_RESPONSE_FIXTURE: WompiGetLinkResponse = {
  idEnlace: 900123,
  identificadorEnlaceComercio: 'ORD-TEST-0001',
  urlEnlace: 'https://lk.wompi.sv/MockLink01',
  urlEnlaceLargo: 'https://pagos.wompi.sv/EnlacePago/MockLink01',
  urlQrCodeEnlace: 'https://api.wompi.sv/qr/MockLink01.png',
  monto: 45.5,
  nombreProducto: 'Pedido Ecommerce ORD-TEST-0001',
  estaProductivo: false,
  estaActivo: true,
  fechaCreacion: '2026-12-15T18:00:00Z',
  formaPago: {
    permitirTarjetaCreditoDebido: true,
    permitirPagoConPuntoAgricola: false,
    permitirPagoEnCuotasAgricola: false,
    permitirPagoEnBitcoin: false,
    permitePagoQuickPay: false,
  },
};

export const WOMPI_DISABLE_LINK_RESPONSE_FIXTURE: WompiDisableLinkResponse = {
  idEnlace: 900123,
  estaActivo: false,
  desactivado: true,
};

export const WOMPI_TRANSACTION_APPROVED_FIXTURE: WompiTransactionResponse = {
  idTransaccion: 'tx-mock-00000001',
  esReal: false,
  esAprobada: true,
  codigoAutorizacion: 'AUTH0001',
  monto: 45.5,
  fechaTransaccion: '2026-12-15T18:05:00Z',
  resultadoTransaccion: 'ExitosaAprobada',
  idEnlace: 900123,
  identificadorEnlaceComercio: 'ORD-TEST-0001',
  idAplicativo: 'app-mock-0001',
  formaPago: 'Tarjeta',
  mensajeError: null,
};

export const WOMPI_APLICATIVO_FIXTURE: WompiAplicativoResponse = {
  idAplicativo: '11111111-1111-4111-8111-111111111111',
  clientIdApi: '22222222-2222-4222-8222-222222222222',
  numeroCuenta: '000012345678',
  nombre: 'Iris Accesorios Test App',
  urlAplicativo: 'https://tienda.example.invalid',
  estaProductivo: false,
  urlLogo: null,
  aplicaPagoConPuntos: true,
  aplicaPagoConBitcoin: true,
  aplicaPagoConQuickPay: true,
  cuotasDisponibles: [
    { cantidadCuotas: 3, tasa: 5 },
    { cantidadCuotas: 6, tasa: 5.5 },
  ],
};
