import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';

export interface SanitizedWompiWebhookAplicativo {
  readonly id?: string | null;
}

export interface SanitizedWompiWebhookEnlacePago {
  readonly id?: string | number | null;
  readonly identificadorEnlaceComercio?: string | null;
}

export interface SanitizedWompiWebhookPayload {
  readonly idTransaccion?: string | null;
  readonly idIntentoPago?: string | number | null;
  readonly resultadoTransaccion?: string | null;
  readonly codigoAutorizacion?: string | null;
  readonly fechaTransaccion?: string | null;
  readonly monto?: number | null;
  readonly cantidad?: number | null;
  readonly esProductiva?: boolean | null;
  readonly formaPagoUtilizada?: string | null;
  readonly moduloUtilizado?: string | null;
  readonly aplicativo?: SanitizedWompiWebhookAplicativo;
  readonly enlacePago?: SanitizedWompiWebhookEnlacePago;
}

export interface WompiWebhookCorrelationMeta {
  readonly transactionId: string | null;
  readonly externalLinkId: string | null;
  readonly merchantReference: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function pickProp(
  obj: Record<string, unknown>,
  ...candidates: string[]
): unknown {
  for (const key of candidates) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      return obj[key];
    }
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of candidates) {
    const found = lowerMap.get(key.toLowerCase());
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

function extractSafeString(
  value: unknown,
  maxLength = 255,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
    return undefined;
  }
  const trimmed = [...value.trim()]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 0x1f && code !== 0x7f;
    })
    .join('');
  if (!trimmed) return null;
  // Si es UUID estándar, preservar intacto sin someterlo a heurísticas PAN/teléfono.
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return sanitizeWompiLogString(trimmed).slice(0, maxLength);
}

function extractSafeId(value: unknown): string | number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string') {
    return extractSafeString(value, 120);
  }
  return undefined;
}

function extractSafeNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (typeof value === 'string' && value.trim()) {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function extractSafeBoolean(value: unknown): boolean | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'boolean') return value;
  return undefined;
}

/**
 * Extrae únicamente la lista blanca mínima del contrato webhook de Wompi SV,
 * eliminando PAN, CVV, vencimientos, tokens, `wompi_hash`, cabeceras y toda
 * la información personal del objeto `cliente`.
 */
export function sanitizeWompiWebhookPayload(
  rawPayload: unknown,
): SanitizedWompiWebhookPayload {
  const obj = asRecord(rawPayload);
  if (!obj) {
    throw new Error(
      'El payload del webhook Wompi debe ser un objeto JSON válido.',
    );
  }

  const out: Record<string, unknown> = {};

  const assignIfDefined = (key: string, val: unknown) => {
    if (val !== undefined) {
      out[key] = val;
    }
  };

  assignIfDefined(
    'idTransaccion',
    extractSafeString(pickProp(obj, 'idTransaccion', 'IdTransaccion'), 255),
  );
  assignIfDefined(
    'idIntentoPago',
    extractSafeId(pickProp(obj, 'idIntentoPago', 'IdIntentoPago')),
  );
  assignIfDefined(
    'resultadoTransaccion',
    extractSafeString(
      pickProp(obj, 'resultadoTransaccion', 'ResultadoTransaccion'),
      120,
    ),
  );
  assignIfDefined(
    'codigoAutorizacion',
    extractSafeString(
      pickProp(obj, 'codigoAutorizacion', 'CodigoAutorizacion'),
      120,
    ),
  );
  assignIfDefined(
    'fechaTransaccion',
    extractSafeString(
      pickProp(obj, 'fechaTransaccion', 'FechaTransaccion'),
      80,
    ),
  );
  assignIfDefined('monto', extractSafeNumber(pickProp(obj, 'monto', 'Monto')));
  assignIfDefined(
    'cantidad',
    extractSafeNumber(pickProp(obj, 'cantidad', 'Cantidad')),
  );
  assignIfDefined(
    'esProductiva',
    extractSafeBoolean(pickProp(obj, 'esProductiva', 'EsProductiva')),
  );
  assignIfDefined(
    'formaPagoUtilizada',
    extractSafeString(
      pickProp(obj, 'formaPagoUtilizada', 'FormaPagoUtilizada'),
      120,
    ),
  );
  assignIfDefined(
    'moduloUtilizado',
    extractSafeString(pickProp(obj, 'moduloUtilizado', 'ModuloUtilizado'), 120),
  );

  const rawAplicativo = asRecord(pickProp(obj, 'aplicativo', 'Aplicativo'));
  if (rawAplicativo) {
    const appId = extractSafeString(
      pickProp(rawAplicativo, 'id', 'Id', 'idAplicativo', 'IdAplicativo'),
      120,
    );
    if (appId !== undefined) {
      out.aplicativo = { id: appId };
    }
  }

  const rawEnlace = asRecord(pickProp(obj, 'enlacePago', 'EnlacePago'));
  if (rawEnlace) {
    const enlaceOut: Record<string, unknown> = {};
    const enlaceId = extractSafeId(
      pickProp(rawEnlace, 'id', 'Id', 'idEnlace', 'IdEnlace'),
    );
    const merchantRef = extractSafeString(
      pickProp(
        rawEnlace,
        'identificadorEnlaceComercio',
        'IdentificadorEnlaceComercio',
      ),
      100,
    );
    if (enlaceId !== undefined) {
      enlaceOut.id = enlaceId;
    }
    if (merchantRef !== undefined) {
      enlaceOut.identificadorEnlaceComercio = merchantRef;
    }
    if (Object.keys(enlaceOut).length > 0) {
      out.enlacePago = enlaceOut;
    }
  }

  return out;
}

export function extractWompiWebhookCorrelationMeta(
  sanitized: SanitizedWompiWebhookPayload,
): WompiWebhookCorrelationMeta {
  const transactionId =
    typeof sanitized.idTransaccion === 'string' &&
    sanitized.idTransaccion.trim()
      ? sanitized.idTransaccion.trim()
      : null;

  const rawLinkId = sanitized.enlacePago?.id;
  const externalLinkId =
    rawLinkId !== undefined && rawLinkId !== null && String(rawLinkId).trim()
      ? String(rawLinkId).trim().slice(0, 100)
      : null;

  const merchantReference =
    typeof sanitized.enlacePago?.identificadorEnlaceComercio === 'string' &&
    sanitized.enlacePago.identificadorEnlaceComercio.trim()
      ? sanitized.enlacePago.identificadorEnlaceComercio.trim().slice(0, 100)
      : null;

  return {
    transactionId,
    externalLinkId,
    merchantReference,
  };
}
