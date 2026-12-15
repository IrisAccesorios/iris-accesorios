import { sanitizeWompiWebhookPayload } from './wompi-webhook-payload-sanitizer.util';

describe('wompi-webhook-payload-sanitizer.util (BE-WOMPI-09)', () => {
  it('conserva únicamente la lista blanca oficial y elimina PAN, CVV, tokens, wompi_hash y PII del cliente', () => {
    const dirtyWebhookPayload = {
      IdTransaccion: 'tx-wompi-abc-1',
      IdIntentoPago: 501,
      ResultadoTransaccion: 'ExitosaAprobada',
      CodigoAutorizacion: 'AUTH777',
      FechaTransaccion: '2026-12-15T18:30:00Z',
      Monto: 45.5,
      Cantidad: 1,
      EsProductiva: false,
      FormaPagoUtilizada: 'Tarjeta',
      ModuloUtilizado: 'EnlacePago',
      wompi_hash: 'hmac-secret-signature-value',
      token: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret',
      pan: '4111111111111111',
      cvv: '999',
      fechaVencimiento: '12/29',
      cliente: {
        Email: 'cliente@example.com',
        Nombre: 'María Pérez',
        Telefono: '+50370001111',
        Dui: '01234567-8',
        Direccion: 'San Salvador, Col. Escalón',
      },
      Aplicativo: {
        Id: '11111111-1111-4111-8111-111111111111',
        ClientSecret: 'super-secret-value',
      },
      EnlacePago: {
        Id: 900123,
        IdentificadorEnlaceComercio: 'ORD-0001-ATT-1',
        WebhookSecret: 'do-not-store',
      },
    };

    const sanitized = sanitizeWompiWebhookPayload(dirtyWebhookPayload);
    const json = JSON.stringify(sanitized);

    // Campos mínimos preservados
    expect(sanitized).toEqual({
      idTransaccion: 'tx-wompi-abc-1',
      idIntentoPago: 501,
      resultadoTransaccion: 'ExitosaAprobada',
      codigoAutorizacion: 'AUTH777',
      fechaTransaccion: '2026-12-15T18:30:00Z',
      monto: 45.5,
      cantidad: 1,
      esProductiva: false,
      formaPagoUtilizada: 'Tarjeta',
      moduloUtilizado: 'EnlacePago',
      aplicativo: {
        id: '11111111-1111-4111-8111-111111111111',
      },
      enlacePago: {
        id: 900123,
        identificadorEnlaceComercio: 'ORD-0001-ATT-1',
      },
    });

    // Ningún dato sensible ni PII sobrevive
    for (const forbidden of [
      'hmac-secret-signature-value',
      'eyJhbGciOiJIUzI1NiJ9',
      '4111111111111111',
      '999',
      '12/29',
      'cliente@example.com',
      'María Pérez',
      '+50370001111',
      '01234567-8',
      'San Salvador',
      'super-secret-value',
      'do-not-store',
      'wompi_hash',
      'cliente',
    ]) {
      expect(json).not.toContain(forbidden);
    }
  });
});
