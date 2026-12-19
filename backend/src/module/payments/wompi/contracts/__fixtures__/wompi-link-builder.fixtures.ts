import type { WompiCreateLinkRequest } from '../wompi-external.dtos';

export const WOMPI_LINK_BUILDER_SANDBOX_FIXTURE: WompiCreateLinkRequest = {
  identificadorEnlaceComercio: 'IRIS-ORD2026001-ABCD1234',
  monto: 44.0,
  nombreProducto: 'Compra Iris Accesorios - Orden ORD2026001',
  cantidad: 1,
  formaPago: {
    permitirTarjetaCreditoDebido: true,
    permitirPagoConPuntoAgricola: false,
    permitirPagoEnCuotasAgricola: false,
    permitirPagoEnBitcoin: false,
    permitePagoQuickPay: false,
  },
  configuracion: {
    urlRedirect: 'https://shop.irisaccesorios.test/checkout/resultado',
    urlWebhook: 'https://api.irisaccesorios.test/api/v1/payments/wompi/webhook',
    esMontoEditable: false,
    esCantidadEditable: false,
    cantidadPorDefecto: 1,
    duracionInterfazIntentoMinutos: 15,
    notificarTransaccionCliente: false,
  },
  vigencia: {
    fechaInicio: '2026-12-15T20:00:00.000Z',
    fechaFin: '2026-12-15T20:15:00.000Z',
  },
  limitesDeUso: {
    cantidadMaximaPagosExitosos: 1,
  },
};
