import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import {
  WompiAplicativoResponse,
  WompiCreateLinkResponse,
  WompiDisableLinkResponse,
  WompiGetLinkResponse,
  WompiTransactionResponse,
} from './wompi-external.dtos';

function assertPlainObject(
  payload: unknown,
  context: string,
): Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `La respuesta de ${context} en Wompi debe ser un objeto JSON.`,
      { retryable: false, ambiguous: false },
    );
  }
  return payload as Record<string, unknown>;
}

function assertValidLinkId(
  value: unknown,
  context: string,
): number | string {
  if (typeof value === 'number') {
    if (Number.isFinite(value) && value > 0) {
      return value;
    }
  } else if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  throw new WompiApiError(
    WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
    `La respuesta de ${context} en Wompi carece de un idEnlace válido.`,
    { retryable: false, ambiguous: false },
  );
}

function assertValidHttpUrl(
  value: unknown,
  field: string,
  context: string,
): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `La respuesta de ${context} en Wompi carece de '${field}'.`,
      { retryable: false, ambiguous: false },
    );
  }
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Invalid protocol');
    }
    return parsed.toString();
  } catch {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `El campo '${field}' de ${context} en Wompi no es una URL válida.`,
      { retryable: false, ambiguous: false },
    );
  }
}

function assertOptionalHttpUrl(
  value: unknown,
  field: string,
  context: string,
): string | null | undefined {
  if (value === undefined || value === null || value === '') {
    return value === null ? null : undefined;
  }
  return assertValidHttpUrl(value, field, context);
}

function assertBooleanField(
  value: unknown,
  field: string,
  context: string,
): boolean {
  if (typeof value !== 'boolean') {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `El campo '${field}' de ${context} en Wompi debe ser booleano.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value;
}

function assertPositiveNumberField(
  value: unknown,
  field: string,
  context: string,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `El campo '${field}' de ${context} en Wompi debe ser un número finito positivo.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value;
}

function assertRequiredStringField(
  value: unknown,
  field: string,
  context: string,
): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `El campo '${field}' de ${context} en Wompi es obligatorio y debe ser texto no vacío.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value.trim();
}

export function validateWompiCreateLinkResponse(
  payload: unknown,
): WompiCreateLinkResponse {
  const obj = assertPlainObject(payload, 'POST /EnlacePago');

  return {
    idEnlace: assertValidLinkId(obj.idEnlace, 'POST /EnlacePago'),
    urlEnlace: assertValidHttpUrl(
      obj.urlEnlace,
      'urlEnlace',
      'POST /EnlacePago',
    ),
    urlEnlaceLargo: assertOptionalHttpUrl(
      obj.urlEnlaceLargo,
      'urlEnlaceLargo',
      'POST /EnlacePago',
    ),
    urlQrCodeEnlace: assertOptionalHttpUrl(
      obj.urlQrCodeEnlace,
      'urlQrCodeEnlace',
      'POST /EnlacePago',
    ),
    estaProductivo: assertBooleanField(
      obj.estaProductivo,
      'estaProductivo',
      'POST /EnlacePago',
    ),
  };
}

export function validateWompiGetLinkResponse(
  payload: unknown,
): WompiGetLinkResponse {
  const obj = assertPlainObject(payload, 'GET /EnlacePago/{id}');

  return {
    idEnlace: assertValidLinkId(obj.idEnlace, 'GET /EnlacePago/{id}'),
    identificadorEnlaceComercio:
      typeof obj.identificadorEnlaceComercio === 'string'
        ? obj.identificadorEnlaceComercio.trim()
        : null,
    urlEnlace: assertValidHttpUrl(
      obj.urlEnlace,
      'urlEnlace',
      'GET /EnlacePago/{id}',
    ),
    urlEnlaceLargo: assertOptionalHttpUrl(
      obj.urlEnlaceLargo,
      'urlEnlaceLargo',
      'GET /EnlacePago/{id}',
    ),
    urlQrCodeEnlace: assertOptionalHttpUrl(
      obj.urlQrCodeEnlace,
      'urlQrCodeEnlace',
      'GET /EnlacePago/{id}',
    ),
    monto: assertPositiveNumberField(
      obj.monto,
      'monto',
      'GET /EnlacePago/{id}',
    ),
    nombreProducto: assertRequiredStringField(
      obj.nombreProducto,
      'nombreProducto',
      'GET /EnlacePago/{id}',
    ),
    estaProductivo: assertBooleanField(
      obj.estaProductivo,
      'estaProductivo',
      'GET /EnlacePago/{id}',
    ),
    estaActivo:
      typeof obj.estaActivo === 'boolean' ? obj.estaActivo : undefined,
    fechaCreacion:
      typeof obj.fechaCreacion === 'string' ? obj.fechaCreacion : null,
    formaPago:
      obj.formaPago && typeof obj.formaPago === 'object'
        ? (obj.formaPago as WompiGetLinkResponse['formaPago'])
        : undefined,
  };
}

export function validateWompiDisableLinkResponse(
  payload: unknown,
  requestedLinkId: string | number,
): WompiDisableLinkResponse {
  if (payload === null || payload === undefined || payload === '') {
    return {
      idEnlace: requestedLinkId,
      estaActivo: false,
      desactivado: true,
    };
  }
  if (typeof payload === 'boolean') {
    return {
      idEnlace: requestedLinkId,
      estaActivo: !payload,
      desactivado: payload,
    };
  }
  const obj = assertPlainObject(payload, 'PUT /EnlacePago/{id}/desactivar');
  const estaActivo =
    typeof obj.estaActivo === 'boolean' ? obj.estaActivo : false;
  const desactivado =
    typeof obj.desactivado === 'boolean' ? obj.desactivado : !estaActivo;

  return {
    idEnlace:
      obj.idEnlace !== undefined && obj.idEnlace !== null
        ? assertValidLinkId(obj.idEnlace, 'PUT /EnlacePago/{id}/desactivar')
        : requestedLinkId,
    estaActivo,
    desactivado,
  };
}

export function validateWompiTransactionResponse(
  payload: unknown,
): WompiTransactionResponse {
  const obj = assertPlainObject(payload, 'GET /TransaccionCompra/{id}');
  const fechaTransaccion = assertRequiredStringField(
    obj.fechaTransaccion,
    'fechaTransaccion',
    'GET /TransaccionCompra/{id}',
  );
  if (Number.isNaN(Date.parse(fechaTransaccion))) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      "El campo 'fechaTransaccion' de GET /TransaccionCompra/{id} no es una fecha válida.",
      { retryable: false, ambiguous: false },
    );
  }

  return {
    idTransaccion: assertRequiredStringField(
      obj.idTransaccion,
      'idTransaccion',
      'GET /TransaccionCompra/{id}',
    ),
    esReal: assertBooleanField(
      obj.esReal,
      'esReal',
      'GET /TransaccionCompra/{id}',
    ),
    esAprobada: assertBooleanField(
      obj.esAprobada,
      'esAprobada',
      'GET /TransaccionCompra/{id}',
    ),
    codigoAutorizacion:
      typeof obj.codigoAutorizacion === 'string'
        ? obj.codigoAutorizacion.trim()
        : null,
    monto: assertPositiveNumberField(
      obj.monto,
      'monto',
      'GET /TransaccionCompra/{id}',
    ),
    fechaTransaccion,
    resultadoTransaccion: assertRequiredStringField(
      obj.resultadoTransaccion,
      'resultadoTransaccion',
      'GET /TransaccionCompra/{id}',
    ),
    idEnlace:
      typeof obj.idEnlace === 'number' || typeof obj.idEnlace === 'string'
        ? obj.idEnlace
        : null,
    identificadorEnlaceComercio:
      typeof obj.identificadorEnlaceComercio === 'string'
        ? obj.identificadorEnlaceComercio.trim()
        : null,
    idAplicativo:
      typeof obj.idAplicativo === 'string' ? obj.idAplicativo.trim() : null,
    formaPago:
      typeof obj.formaPago === 'string' ? obj.formaPago.trim() : null,
    mensajeError:
      typeof obj.mensajeError === 'string' ? obj.mensajeError.trim() : null,
  };
}

export function validateWompiAplicativoResponse(
  payload: unknown,
): WompiAplicativoResponse {
  const obj = assertPlainObject(payload, 'GET /Aplicativo');

  for (const boolField of [
    'estaProductivo',
    'esProductiva',
    'aplicaPagoConPuntos',
    'aplicaPagoConBitcoin',
    'aplicaPagoConQuickPay',
  ] as const) {
    if (
      obj[boolField] !== undefined &&
      typeof obj[boolField] !== 'boolean'
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
        `El campo '${boolField}' de GET /Aplicativo en Wompi debe ser booleano.`,
        { retryable: false, ambiguous: false },
      );
    }
  }

  let cuotasDisponibles:
    | Array<{ cantidadCuotas: number; tasa: number }>
    | undefined;
  if (obj.cuotasDisponibles !== undefined && obj.cuotasDisponibles !== null) {
    if (!Array.isArray(obj.cuotasDisponibles)) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
        "El campo 'cuotasDisponibles' de GET /Aplicativo debe ser un arreglo.",
        { retryable: false, ambiguous: false },
      );
    }
    cuotasDisponibles = obj.cuotasDisponibles.map((item, idx) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
          `Elemento inválido en cuotasDisponibles[${idx}] de GET /Aplicativo.`,
          { retryable: false, ambiguous: false },
        );
      }
      const rec = item as Record<string, unknown>;
      if (
        typeof rec.cantidadCuotas !== 'number' ||
        !Number.isInteger(rec.cantidadCuotas) ||
        rec.cantidadCuotas <= 0
      ) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
          `El campo 'cantidadCuotas' en cuotasDisponibles[${idx}] debe ser un entero positivo.`,
          { retryable: false, ambiguous: false },
        );
      }
      if (
        typeof rec.tasa !== 'number' ||
        !Number.isFinite(rec.tasa) ||
        rec.tasa < 0
      ) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
          `El campo 'tasa' en cuotasDisponibles[${idx}] debe ser un número finito >= 0.`,
          { retryable: false, ambiguous: false },
        );
      }
      return {
        cantidadCuotas: rec.cantidadCuotas,
        tasa: rec.tasa,
      };
    });
  }

  return {
    idAplicativo: assertRequiredStringField(
      obj.idAplicativo,
      'idAplicativo',
      'GET /Aplicativo',
    ),
    ...(obj.clientIdApi !== undefined
      ? {
          clientIdApi:
            typeof obj.clientIdApi === 'string' ? obj.clientIdApi.trim() : null,
        }
      : {}),
    ...(obj.numeroCuenta !== undefined
      ? {
          numeroCuenta:
            typeof obj.numeroCuenta === 'string' ? obj.numeroCuenta.trim() : null,
        }
      : {}),
    ...(obj.nombre !== undefined
      ? { nombre: typeof obj.nombre === 'string' ? obj.nombre.trim() : null }
      : {}),
    ...(obj.urlAplicativo !== undefined
      ? {
          urlAplicativo:
            typeof obj.urlAplicativo === 'string'
              ? obj.urlAplicativo.trim()
              : null,
        }
      : {}),
    ...(typeof obj.estaProductivo === 'boolean'
      ? { estaProductivo: obj.estaProductivo }
      : {}),
    ...(typeof obj.esProductiva === 'boolean'
      ? { esProductiva: obj.esProductiva }
      : {}),
    ...(obj.urlLogo !== undefined
      ? { urlLogo: typeof obj.urlLogo === 'string' ? obj.urlLogo.trim() : null }
      : {}),
    ...(typeof obj.aplicaPagoConPuntos === 'boolean'
      ? { aplicaPagoConPuntos: obj.aplicaPagoConPuntos }
      : {}),
    ...(typeof obj.aplicaPagoConBitcoin === 'boolean'
      ? { aplicaPagoConBitcoin: obj.aplicaPagoConBitcoin }
      : {}),
    ...(typeof obj.aplicaPagoConQuickPay === 'boolean'
      ? { aplicaPagoConQuickPay: obj.aplicaPagoConQuickPay }
      : {}),
    ...(cuotasDisponibles !== undefined ? { cuotasDisponibles } : {}),
    ...(obj.estado !== undefined
      ? { estado: typeof obj.estado === 'string' ? obj.estado.trim() : null }
      : {}),
  };
}
