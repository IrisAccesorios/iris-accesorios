import * as net from 'net';

export enum WompiEnvironment {
  TEST = 'test',
  PRODUCTION = 'production',
}

export const WOMPI_DEFAULT_API_URL = 'https://api.wompi.sv';
export const WOMPI_DEFAULT_TOKEN_URL = 'https://id.wompi.sv/connect/token';

export const WOMPI_OFFICIAL_API_HOSTS: readonly string[] = [
  'api.wompi.sv',
  'sandbox.api.wompi.sv',
];

export const WOMPI_OFFICIAL_TOKEN_HOSTS: readonly string[] = ['id.wompi.sv'];

export const WOMPI_TIMING_BOUNDS = {
  RESERVATION_TTL_MINUTES: { default: 15, min: 5, max: 120 },
  LINK_GRACE_MINUTES: { default: 5, min: 1, max: 60 },
  HTTP_TIMEOUT_MS: { default: 10000, min: 1000, max: 30000 },
  CAPABILITIES_CACHE_TTL_SECONDS: { default: 300, min: 30, max: 3600 },
  WEBHOOK_RETENTION_DAYS: { default: 90, min: 30, max: 3650 },
  MAX_INSTALLMENTS: { min: 1, max: 48 },
} as const;

const OFFICIAL_IRIS_RENDER_ORIGINS: readonly string[] = [
  'https://iris-accesorios-1.onrender.com',
  'https://iris-accesorios-2.onrender.com',
];

const PLACEHOLDER_SECRET_REGEX =
  /^(tu_|your_|changeme|placeholder|example|replace_me|secret_here|client_id_here|client_secret_here|wompi_client|xxxx+|dummy|fake|none|null|undefined|<[^>]+>)/i;

const TEST_CREDENTIAL_PREFIX_REGEX =
  /^(test_|sandbox_|pk_test_|sk_test_|demo_|mock_|dev_)/i;

const TEST_CREDENTIAL_SUFFIX_REGEX = /(_test|_sandbox|_mock)$/i;

/**
 * Convierte de forma estricta un valor de entorno a booleano sin caer en la
 * coerción implícita de class-transformer ("false" -> true).
 */
export function parseStrictEnvBoolean(
  rawValue: unknown,
  defaultValue: boolean,
): unknown {
  if (rawValue === undefined || rawValue === null) {
    return defaultValue;
  }
  if (typeof rawValue === 'boolean') {
    return rawValue;
  }
  if (typeof rawValue === 'string') {
    const normalized = rawValue.trim().toLowerCase();
    if (normalized === '') {
      return defaultValue;
    }
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }
  return '__INVALID_ENV_BOOLEAN__';
}

/**
 * Convierte de forma estricta un valor de entorno a entero.
 */
export function parseStrictEnvInteger(
  rawValue: unknown,
  defaultValue: number,
): unknown {
  if (rawValue === undefined || rawValue === null) {
    return defaultValue;
  }
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) ? rawValue : Number.NaN;
  }
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (trimmed === '') {
      return defaultValue;
    }
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
  }
  return Number.NaN;
}

export function isPlaceholderOrBlankSecret(value: unknown): boolean {
  if (typeof value !== 'string') {
    return true;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }
  if (PLACEHOLDER_SECRET_REGEX.test(trimmed)) {
    return true;
  }
  if (/reemplazar|pon_aqui|put_your/i.test(trimmed)) {
    return true;
  }
  return false;
}

export function hasTestCredentialMarkers(value: unknown): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return (
    TEST_CREDENTIAL_PREFIX_REGEX.test(trimmed) ||
    TEST_CREDENTIAL_SUFFIX_REGEX.test(trimmed)
  );
}

export function validateOfficialWompiUrl(
  rawUrl: unknown,
  allowedHosts: readonly string[],
  variableName: string,
): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return `${variableName} debe ser una URL HTTPS válida`;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return `${variableName} no tiene un formato de URL válido`;
  }

  if (parsed.username || parsed.password) {
    return `${variableName} no puede incluir credenciales embebidas en la URL`;
  }

  if (parsed.protocol !== 'https:') {
    return `${variableName} debe usar estrictamente protocolo https://`;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || net.isIP(hostname) !== 0) {
    return `${variableName} no permite direcciones IP; debe usar un host oficial de Wompi`;
  }

  if (!allowedHosts.includes(hostname)) {
    return `${variableName} apunta a un host no autorizado (${hostname}). Hosts permitidos: ${allowedHosts.join(', ')}`;
  }

  return null;
}

export function isLocalhostHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]'
  );
}

function parseOriginsList(rawList: unknown): string[] {
  if (typeof rawList !== 'string' || !rawList.trim()) {
    return [];
  }
  const origins: string[] = [];
  for (const item of rawList.split(',')) {
    const trimmed = item.trim();
    if (!trimmed || trimmed === '*') {
      continue;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.push(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignorar entradas malformadas
    }
  }
  return Array.from(new Set(origins));
}

export function collectAllowedWebhookOrigins(
  config: Record<string, unknown>,
): string[] {
  const candidates = [
    config.APP_BASE_URL,
    config.APP_URL,
    config.RENDER_EXTERNAL_URL,
    typeof config.RENDER_EXTERNAL_HOSTNAME === 'string' &&
    config.RENDER_EXTERNAL_HOSTNAME.trim()
      ? `https://${config.RENDER_EXTERNAL_HOSTNAME.trim()}`
      : undefined,
  ];

  const origins: string[] = [];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.push(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignorar URLs base inválidas
    }
  }

  for (const explicitOrigin of parseOriginsList(
    config.WOMPI_ALLOWED_RETURN_ORIGINS,
  )) {
    origins.push(explicitOrigin);
  }

  return Array.from(new Set(origins));
}

export function collectAllowedFrontendOrigins(
  config: Record<string, unknown>,
): string[] {
  const fromAllowedReturn = parseOriginsList(
    config.WOMPI_ALLOWED_RETURN_ORIGINS,
  );
  const fromCors = parseOriginsList(config.CORS_ORIGINS);

  return Array.from(
    new Set([
      ...OFFICIAL_IRIS_RENDER_ORIGINS,
      ...fromCors,
      ...fromAllowedReturn,
    ]),
  );
}

export interface IrisUrlValidationOptions {
  variableName: string;
  isProductionApp: boolean;
  isProductionWompi: boolean;
  allowedOrigins: string[];
  requiredPathSubstring?: string;
}

export function validateIrisEndpointUrl(
  rawUrl: unknown,
  options: IrisUrlValidationOptions,
): string | null {
  const {
    variableName,
    isProductionApp,
    isProductionWompi,
    allowedOrigins,
    requiredPathSubstring,
  } = options;

  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return `${variableName} es requerida cuando WOMPI_ENABLED=true`;
  }

  const trimmed = rawUrl.trim();
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return `${variableName} utiliza un esquema prohibido por seguridad`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return `${variableName} no tiene un formato de URL válido`;
  }

  if (parsed.username || parsed.password) {
    return `${variableName} no puede contener credenciales embebidas`;
  }

  const isLocal = isLocalhostHost(parsed.hostname);
  const strictHttpsRequired = isProductionApp || isProductionWompi;

  if (strictHttpsRequired) {
    if (parsed.protocol !== 'https:') {
      return `${variableName} debe usar protocolo https:// en ambiente productivo`;
    }
    if (isLocal || net.isIP(parsed.hostname) !== 0) {
      return `${variableName} no puede apuntar a localhost ni a direcciones IP en producción`;
    }
  } else {
    if (
      parsed.protocol !== 'https:' &&
      !(parsed.protocol === 'http:' && isLocal)
    ) {
      return `${variableName} debe usar https:// (solo se admite http://localhost en desarrollo local)`;
    }
  }

  const originLower = parsed.origin.toLowerCase();
  const isAllowedLocalDev = !strictHttpsRequired && isLocal;
  if (!isAllowedLocalDev && !allowedOrigins.includes(originLower)) {
    return `${variableName} pertenece a un origen no autorizado para Iris (${originLower})`;
  }

  if (
    requiredPathSubstring &&
    !parsed.pathname.toLowerCase().includes(requiredPathSubstring.toLowerCase())
  ) {
    return `${variableName} debe apuntar a la ruta del webhook (${requiredPathSubstring})`;
  }

  return null;
}
