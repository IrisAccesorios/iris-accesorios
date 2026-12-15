import { computeWompiWebhookDeduplicationKey } from './wompi-webhook-dedup.util';

describe('wompi-webhook-dedup.util (BE-WOMPI-09)', () => {
  it('genera clave determinista normalizada a partir de identificadores oficiales de Wompi', () => {
    const keyA = computeWompiWebhookDeduplicationKey({
      payload: {
        IdTransaccion: 'TX-WOMPI-12345',
        ResultadoTransaccion: 'ExitosaAprobada',
        IdIntentoPago: 77,
        EnlacePago: { Id: 900123 },
      },
    });

    const keyB = computeWompiWebhookDeduplicationKey({
      payload: {
        idTransaccion: '  tx-wompi-12345 ',
        resultadoTransaccion: 'exitosaaprobada',
        idIntentoPago: '77',
        enlacePago: { id: '900123' },
      },
    });

    expect(keyA).toBe(keyB);
    expect(keyA.startsWith('id:')).toBe(true);
    expect(keyA.length).toBeLessThanOrEqual(128);
  });

  it('usa SHA-256 sobre rawBody como respaldo seguro cuando faltan identificadores primarios', () => {
    const raw = Buffer.from('{"Evento":"Ping","Timestamp":1700000000}', 'utf8');
    const key1 = computeWompiWebhookDeduplicationKey({
      payload: { Evento: 'Ping', Timestamp: 1700000000 },
      rawBody: raw,
    });
    const key2 = computeWompiWebhookDeduplicationKey({
      payload: { Evento: 'Ping', Timestamp: 1700000000 },
      rawBody: raw,
    });

    expect(key1).toBe(key2);
    expect(key1.startsWith('raw:')).toBe(true);
  });

  it('usa JSON canónico ordenado como último respaldo si no hay rawBody ni IDs primarios', () => {
    const key1 = computeWompiWebhookDeduplicationKey({
      payload: { moduloUtilizado: 'EnlacePago', monto: 25.5 },
    });
    const key2 = computeWompiWebhookDeduplicationKey({
      payload: { monto: 25.5, moduloUtilizado: 'EnlacePago' },
    });

    expect(key1).toBe(key2);
    expect(key1.startsWith('canon:')).toBe(true);
  });
});
