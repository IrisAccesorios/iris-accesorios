const SENSITIVE_KEY_REGEX =
  /^(authorization|bearer|access_token|accesstoken|client_secret|clientsecret|client_id|clientid|wompi_hash|wompihash|signature|x-webhook-signature|email|correo|correoElectronico|phone|telefono|celular|dui|documento|customerName|fullName|nombre|nombreCliente|cliente|pan|cvv|cvc|securityCode|cardNumber|numeroTarjeta)$/i;

/**
 * Redacta tokens OAuth, secretos de integración y datos personales (PII / tarjetas)
 * en cadenas de texto antes de emitir logs operativos.
 */
export function sanitizeWompiLogString(
  rawText: string,
  extraSecrets: readonly (string | null | undefined)[] = [],
): string {
  let out = String(rawText || '');

  for (const secret of extraSecrets) {
    if (typeof secret === 'string' && secret.trim().length > 0) {
      out = out.split(secret).join('[REDACTED_SECRET]');
    }
  }

  // Tokens Bearer y parámetros sensibles en texto/URL/headers
  out = out.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]');
  out = out.replace(
    /(Authorization\s*[:=]\s*)(?!Bearer\s+\[REDACTED_TOKEN\])([^\s,;]+)/gi,
    '$1[REDACTED]',
  );
  out = out.replace(
    /(access_token|client_secret|client_id|wompi_hash|cvv|cvc|pan)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,&}]+)/gi,
    '$1=[REDACTED]',
  );

  // Correos electrónicos
  out = out.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    '[REDACTED_EMAIL]',
  );

  // DUI El Salvador (8 dígitos - 1 dígito)
  out = out.replace(/\b\d{8}-\d\b/g, '[REDACTED_DUI]');

  // Tarjetas (13 a 19 dígitos con o sin separadores)
  out = out.replace(/(?<!\d)(?:\d[ -]*?){13,19}(?!\d)/g, '[REDACTED_PAN]');

  // Teléfonos El Salvador (+503XXXXXXXX o 8 dígitos locales sin exigir \b tras 503)
  out = out.replace(
    /(?<!\d)(?:\+?503[\s-]?)?[267]\d{3}[\s-]?\d{4}(?!\d)/g,
    '[REDACTED_PHONE]',
  );

  return out;
}

/**
 * Redacta recursivamente objetos estructurados antes de serializar o loggear.
 */
export function sanitizeWompiLogPayload(
  value: unknown,
  extraSecrets: readonly (string | null | undefined)[] = [],
  seen = new WeakSet<object>(),
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return sanitizeWompiLogString(value, extraSecrets);
  }
  if (typeof value !== 'object') {
    return value;
  }

  if (seen.has(value as object)) {
    return '[Circular]';
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.map((item) =>
      sanitizeWompiLogPayload(item, extraSecrets, seen),
    );
  }

  const sanitizedObj: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_REGEX.test(key)) {
      sanitizedObj[key] = '[REDACTED]';
    } else {
      sanitizedObj[key] = sanitizeWompiLogPayload(val, extraSecrets, seen);
    }
  }
  return sanitizedObj;
}
