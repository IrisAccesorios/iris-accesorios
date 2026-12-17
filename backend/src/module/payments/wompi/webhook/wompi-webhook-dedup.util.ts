import * as crypto from 'crypto';
import { sanitizeWompiWebhookPayload } from './wompi-webhook-payload-sanitizer.util';

export interface WompiWebhookDedupInput {
  readonly payload?: unknown;
  readonly rawBody?: Buffer | string | null;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

/**
 * Genera una clave de deduplicación determinista (<= 128 chars).
 * - Prioriza los identificadores oficiales verificables (`IdTransaccion`,
 *   `ResultadoTransaccion`, `IdIntentoPago` / `EnlacePago.Id`) normalizados.
 * - Si algún identificador primario falta, respalda mediante SHA-256 del `rawBody`
 *   o del payload canónico sanitizado.
 */
export function computeWompiWebhookDeduplicationKey(
  input: WompiWebhookDedupInput,
): string {
  if (input.payload && typeof input.payload === 'object') {
    const sanitized = sanitizeWompiWebhookPayload(input.payload);
    const txId = sanitized.idTransaccion?.trim().toLowerCase();
    const resultado = sanitized.resultadoTransaccion?.trim().toLowerCase();

    if (txId && resultado) {
      const attemptPart =
        sanitized.idIntentoPago !== undefined &&
        sanitized.idIntentoPago !== null
          ? String(sanitized.idIntentoPago).trim().toLowerCase()
          : '';
      const linkPart =
        sanitized.enlacePago?.id !== undefined &&
        sanitized.enlacePago?.id !== null
          ? String(sanitized.enlacePago.id).trim().toLowerCase()
          : '';

      const canonicalIdentity = [
        'wompi:v1',
        `tx=${txId}`,
        `res=${resultado}`,
        `att=${attemptPart}`,
        `link=${linkPart}`,
      ].join('|');

      const digest = crypto
        .createHash('sha256')
        .update(canonicalIdentity, 'utf8')
        .digest('hex');

      return `id:${digest}`;
    }
  }

  if (input.rawBody !== undefined && input.rawBody !== null) {
    const rawBuffer = Buffer.isBuffer(input.rawBody)
      ? input.rawBody
      : Buffer.from(String(input.rawBody), 'utf8');

    if (rawBuffer.length > 0) {
      const digest = crypto
        .createHash('sha256')
        .update(rawBuffer)
        .digest('hex');
      return `raw:${digest}`;
    }
  }

  if (input.payload && typeof input.payload === 'object') {
    const sanitized = sanitizeWompiWebhookPayload(input.payload);
    const canonicalJson = stableStringify(sanitized);
    if (canonicalJson && canonicalJson !== '{}') {
      const digest = crypto
        .createHash('sha256')
        .update(canonicalJson, 'utf8')
        .digest('hex');
      return `canon:${digest}`;
    }
  }

  throw new Error(
    'No se pudo derivar deduplicationKey: faltan identificadores de evento y cuerpo válido.',
  );
}
