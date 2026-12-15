export const WOMPI_OPENAPI_CONTRACT_META = Object.freeze({
  provider: 'Wompi El Salvador',
  apiVersion: 'v1',
  swaggerJsonUrl: 'https://api.wompi.sv/swagger/v1/swagger.json',
  swaggerUiUrl: 'https://api.wompi.sv/index.html',
  reviewedAt: '2026-12-15',
  endpoints: Object.freeze({
    aplicativo: 'GET /Aplicativo',
    createLink: 'POST /EnlacePago',
    getLink: 'GET /EnlacePago/{id}',
    disableLink: 'PUT /EnlacePago/{id}/desactivar',
    getTransaction: 'GET /TransaccionCompra/{id}',
    getReceipt: 'GET /TransaccionCompra/{idTransaccion}/comprobante',
  }),
});
