import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import {
  WompiConfiguracionEnlaceRequest,
  WompiCreateLinkRequest,
  WompiFormaPagoRequest,
  WompiInfoProductoRequest,
  WompiLimitesDeUsoRequest,
  WompiVigenciaEnlaceRequest,
} from './wompi-external.dtos';

const ROOT_ALLOWED_KEYS = new Set<string>([
  'identificadorEnlaceComercio',
  'monto',
  'nombreProducto',
  'formaPago',
  'cantidad',
  'infoProducto',
  'configuracion',
  'vigencia',
  'limitesDeUso',
]);

const FORMA_PAGO_KEYS: readonly (keyof WompiFormaPagoRequest)[] = [
  'permitirTarjetaCreditoDebido',
  'permitirPagoConPuntoAgricola',
  'permitirPagoEnCuotasAgricola',
  'permitirPagoEnBitcoin',
  'permitePagoQuickPay',
];

const INFO_PRODUCTO_ALLOWED_KEYS = new Set<string>([
  'descripcionProducto',
  'urlImagenProducto',
]);

const CONFIGURACION_ALLOWED_KEYS = new Set<string>([
  'urlRedirect',
  'esMontoEditable',
  'esCantidadEditable',
  'cantidadPorDefecto',
  'duracionInterfazIntentoMinutos',
  'urlWebhook',
  'notificarTransaccionCliente',
]);

const VIGENCIA_ALLOWED_KEYS = new Set<string>(['fechaInicio', 'fechaFin']);

const LIMITES_ALLOWED_KEYS = new Set<string>([
  'cantidadMaximaPagosExitosos',
  'cantidadMaximaPagosFallidos',
]);

function assertAllowedKeys(
  obj: Record<string, unknown>,
  allowedKeys: Set<string>,
  section: string,
): void {
  const unexpected = Object.keys(obj).filter((k) => !allowedKeys.has(k));
  if (unexpected.length > 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      `El contrato externo de Wompi no admite propiedades inesperadas en ${section}: ${unexpected.join(', ')}`,
      { retryable: false, ambiguous: false },
    );
  }
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      `El campo obligatorio '${field}' de la solicitud Wompi debe ser un string no vacío.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value.trim();
}

function assertPositiveFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      `El campo '${field}' de la solicitud Wompi debe ser un número finito mayor a 0.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value;
}

function assertOptionalBoolean(
  value: unknown,
  field: string,
): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      `El campo '${field}' debe ser booleano.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value;
}

function assertOptionalString(
  value: unknown,
  field: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      `El campo '${field}' debe ser un string no vacío cuando se envía.`,
      { retryable: false, ambiguous: false },
    );
  }
  return value.trim();
}

/**
 * Valida y serializa estrictamente la solicitud `POST /EnlacePago`
 * asegurando la presencia de los 5 booleanos de `formaPago` y bloqueando
 * cualquier propiedad externa ajena al contrato oficial de Wompi.
 */
export function serializeWompiCreateLinkRequest(
  rawInput: WompiCreateLinkRequest,
): WompiCreateLinkRequest {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      'La solicitud de creación de enlace Wompi debe ser un objeto válido.',
      { retryable: false, ambiguous: false },
    );
  }

  const inputRecord = rawInput as unknown as Record<string, unknown>;
  assertAllowedKeys(inputRecord, ROOT_ALLOWED_KEYS, 'WompiCreateLinkRequest');

  const identificadorEnlaceComercio = assertNonEmptyString(
    inputRecord.identificadorEnlaceComercio,
    'identificadorEnlaceComercio',
  );
  const monto = Number(
    assertPositiveFiniteNumber(inputRecord.monto, 'monto').toFixed(2),
  );
  const nombreProducto = assertNonEmptyString(
    inputRecord.nombreProducto,
    'nombreProducto',
  );

  const rawFormaPago = inputRecord.formaPago;
  if (
    !rawFormaPago ||
    typeof rawFormaPago !== 'object' ||
    Array.isArray(rawFormaPago)
  ) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_BAD_REQUEST,
      "El objeto 'formaPago' es obligatorio en la solicitud de enlace Wompi.",
      { retryable: false, ambiguous: false },
    );
  }

  const formaPagoRecord = rawFormaPago as Record<string, unknown>;
  assertAllowedKeys(
    formaPagoRecord,
    new Set<string>(FORMA_PAGO_KEYS),
    'formaPago',
  );

  for (const key of FORMA_PAGO_KEYS) {
    if (typeof formaPagoRecord[key] !== 'boolean') {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        `El campo 'formaPago.${key}' es obligatorio y debe ser booleano.`,
        { retryable: false, ambiguous: false },
      );
    }
  }

  const formaPago: WompiFormaPagoRequest = {
    permitirTarjetaCreditoDebido:
      formaPagoRecord.permitirTarjetaCreditoDebido as boolean,
    permitirPagoConPuntoAgricola:
      formaPagoRecord.permitirPagoConPuntoAgricola as boolean,
    permitirPagoEnCuotasAgricola:
      formaPagoRecord.permitirPagoEnCuotasAgricola as boolean,
    permitirPagoEnBitcoin: formaPagoRecord.permitirPagoEnBitcoin as boolean,
    permitePagoQuickPay: formaPagoRecord.permitePagoQuickPay as boolean,
  };

  let cantidad: number | undefined;
  if (inputRecord.cantidad !== undefined) {
    const qty = assertPositiveFiniteNumber(inputRecord.cantidad, 'cantidad');
    if (!Number.isInteger(qty)) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        "El campo 'cantidad' debe ser un entero positivo.",
        { retryable: false, ambiguous: false },
      );
    }
    cantidad = qty;
  }

  let infoProducto: WompiInfoProductoRequest | undefined;
  if (inputRecord.infoProducto !== undefined) {
    if (
      !inputRecord.infoProducto ||
      typeof inputRecord.infoProducto !== 'object' ||
      Array.isArray(inputRecord.infoProducto)
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        "El campo 'infoProducto' debe ser un objeto.",
        { retryable: false, ambiguous: false },
      );
    }
    const rec = inputRecord.infoProducto as Record<string, unknown>;
    assertAllowedKeys(rec, INFO_PRODUCTO_ALLOWED_KEYS, 'infoProducto');
    infoProducto = {
      ...(rec.descripcionProducto !== undefined
        ? {
            descripcionProducto: assertOptionalString(
              rec.descripcionProducto,
              'infoProducto.descripcionProducto',
            ),
          }
        : {}),
      ...(rec.urlImagenProducto !== undefined
        ? {
            urlImagenProducto: assertOptionalString(
              rec.urlImagenProducto,
              'infoProducto.urlImagenProducto',
            ),
          }
        : {}),
    };
  }

  let configuracion: WompiConfiguracionEnlaceRequest | undefined;
  if (inputRecord.configuracion !== undefined) {
    if (
      !inputRecord.configuracion ||
      typeof inputRecord.configuracion !== 'object' ||
      Array.isArray(inputRecord.configuracion)
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        "El campo 'configuracion' debe ser un objeto.",
        { retryable: false, ambiguous: false },
      );
    }
    const rec = inputRecord.configuracion as Record<string, unknown>;
    assertAllowedKeys(rec, CONFIGURACION_ALLOWED_KEYS, 'configuracion');
    configuracion = {
      ...(rec.urlRedirect !== undefined
        ? {
            urlRedirect: assertOptionalString(
              rec.urlRedirect,
              'configuracion.urlRedirect',
            ),
          }
        : {}),
      ...(rec.esMontoEditable !== undefined
        ? {
            esMontoEditable: assertOptionalBoolean(
              rec.esMontoEditable,
              'configuracion.esMontoEditable',
            ),
          }
        : {}),
      ...(rec.esCantidadEditable !== undefined
        ? {
            esCantidadEditable: assertOptionalBoolean(
              rec.esCantidadEditable,
              'configuracion.esCantidadEditable',
            ),
          }
        : {}),
      ...(rec.cantidadPorDefecto !== undefined
        ? {
            cantidadPorDefecto: assertPositiveFiniteNumber(
              rec.cantidadPorDefecto,
              'configuracion.cantidadPorDefecto',
            ),
          }
        : {}),
      ...(rec.duracionInterfazIntentoMinutos !== undefined
        ? {
            duracionInterfazIntentoMinutos: assertPositiveFiniteNumber(
              rec.duracionInterfazIntentoMinutos,
              'configuracion.duracionInterfazIntentoMinutos',
            ),
          }
        : {}),
      ...(rec.urlWebhook !== undefined
        ? {
            urlWebhook: assertOptionalString(
              rec.urlWebhook,
              'configuracion.urlWebhook',
            ),
          }
        : {}),
      ...(rec.notificarTransaccionCliente !== undefined
        ? {
            notificarTransaccionCliente: assertOptionalBoolean(
              rec.notificarTransaccionCliente,
              'configuracion.notificarTransaccionCliente',
            ),
          }
        : {}),
    };
  }

  let vigencia: WompiVigenciaEnlaceRequest | undefined;
  if (inputRecord.vigencia !== undefined) {
    if (
      !inputRecord.vigencia ||
      typeof inputRecord.vigencia !== 'object' ||
      Array.isArray(inputRecord.vigencia)
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        "El campo 'vigencia' debe ser un objeto.",
        { retryable: false, ambiguous: false },
      );
    }
    const rec = inputRecord.vigencia as Record<string, unknown>;
    assertAllowedKeys(rec, VIGENCIA_ALLOWED_KEYS, 'vigencia');
    vigencia = {
      ...(rec.fechaInicio !== undefined
        ? {
            fechaInicio: assertOptionalString(
              rec.fechaInicio,
              'vigencia.fechaInicio',
            ),
          }
        : {}),
      ...(rec.fechaFin !== undefined
        ? { fechaFin: assertOptionalString(rec.fechaFin, 'vigencia.fechaFin') }
        : {}),
    };
  }

  let limitesDeUso: WompiLimitesDeUsoRequest | undefined;
  if (inputRecord.limitesDeUso !== undefined) {
    if (
      !inputRecord.limitesDeUso ||
      typeof inputRecord.limitesDeUso !== 'object' ||
      Array.isArray(inputRecord.limitesDeUso)
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        "El campo 'limitesDeUso' debe ser un objeto.",
        { retryable: false, ambiguous: false },
      );
    }
    const rec = inputRecord.limitesDeUso as Record<string, unknown>;
    assertAllowedKeys(rec, LIMITES_ALLOWED_KEYS, 'limitesDeUso');
    limitesDeUso = {
      ...(rec.cantidadMaximaPagosExitosos !== undefined
        ? {
            cantidadMaximaPagosExitosos: assertPositiveFiniteNumber(
              rec.cantidadMaximaPagosExitosos,
              'limitesDeUso.cantidadMaximaPagosExitosos',
            ),
          }
        : {}),
      ...(rec.cantidadMaximaPagosFallidos !== undefined
        ? {
            cantidadMaximaPagosFallidos: assertPositiveFiniteNumber(
              rec.cantidadMaximaPagosFallidos,
              'limitesDeUso.cantidadMaximaPagosFallidos',
            ),
          }
        : {}),
    };
  }

  return {
    identificadorEnlaceComercio,
    monto,
    nombreProducto,
    formaPago,
    ...(cantidad !== undefined ? { cantidad } : {}),
    ...(infoProducto !== undefined ? { infoProducto } : {}),
    ...(configuracion !== undefined ? { configuracion } : {}),
    ...(vigencia !== undefined ? { vigencia } : {}),
    ...(limitesDeUso !== undefined ? { limitesDeUso } : {}),
  };
}
