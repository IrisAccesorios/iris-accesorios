import 'reflect-metadata';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  validateSync,
} from 'class-validator';
import {
  collectAllowedFrontendOrigins,
  collectAllowedWebhookOrigins,
  hasTestCredentialMarkers,
  isPlaceholderOrBlankSecret,
  parseStrictEnvBoolean,
  parseStrictEnvInteger,
  validateIrisEndpointUrl,
  validateOfficialWompiUrl,
  WOMPI_DEFAULT_API_URL,
  WOMPI_DEFAULT_TOKEN_URL,
  WompiEnvironment,
  WOMPI_OFFICIAL_API_HOSTS,
  WOMPI_OFFICIAL_TOKEN_HOSTS,
  WOMPI_TIMING_BOUNDS,
} from './module/payments/wompi/config/wompi-env.validators';

export class EnvironmentVariables {
  @IsOptional()
  @IsString()
  NODE_ENV?: string;

  @IsOptional()
  @IsString()
  API_PREFIX?: string;

  @IsOptional()
  @IsString()
  APP_BASE_URL?: string;

  @IsOptional()
  @IsString()
  APP_URL?: string;

  @IsOptional()
  @IsString()
  RENDER_EXTERNAL_URL?: string;

  @IsOptional()
  @IsString()
  RENDER_EXTERNAL_HOSTNAME?: string;

  @IsOptional()
  @IsString()
  CORS_ORIGINS?: string;

  @IsNumber()
  @IsNotEmpty()
  PORT!: number;

  @IsString()
  @IsNotEmpty()
  DB_HOST!: string;

  @IsNumber()
  @IsNotEmpty()
  DB_PORT!: number;

  @IsString()
  @IsNotEmpty()
  DB_USERNAME!: string;

  @IsString()
  @IsNotEmpty()
  DB_PASSWORD!: string;

  @IsString()
  @IsNotEmpty()
  DB_NAME!: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET!: string;

  @IsString()
  @IsNotEmpty()
  JWT_EXPIRES_IN!: string;

  @IsString()
  @IsNotEmpty()
  JWT_REFRESH_SECRET!: string;

  @IsString()
  @IsNotEmpty()
  JWT_REFRESH_EXPIRES_IN!: string;

  // ── Configuración Wompi El Salvador (BE-WOMPI-02) ─────────────────────────
  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], false))
  @IsBoolean({
    message: 'WOMPI_ENABLED debe ser estrictamente "true" o "false"',
  })
  WOMPI_ENABLED: boolean = false;

  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return WompiEnvironment.TEST;
    }
    return String(raw).trim().toLowerCase();
  })
  @IsEnum(WompiEnvironment, {
    message: 'WOMPI_ENV debe ser estrictamente "test" o "production"',
  })
  WOMPI_ENV: WompiEnvironment = WompiEnvironment.TEST;

  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], false))
  @IsBoolean({
    message:
      'WOMPI_ALLOW_SANDBOX_IN_PROD debe ser estrictamente "true" o "false"',
  })
  WOMPI_ALLOW_SANDBOX_IN_PROD: boolean = false;

  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    return typeof raw === 'string' ? raw.trim() : raw;
  })
  @IsString({ message: 'WOMPI_CLIENT_ID debe ser una cadena de texto' })
  WOMPI_CLIENT_ID?: string;

  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    return typeof raw === 'string' ? raw.trim() : raw;
  })
  @IsString({ message: 'WOMPI_CLIENT_SECRET debe ser una cadena de texto' })
  WOMPI_CLIENT_SECRET?: string;

  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    return typeof raw === 'string' ? raw.trim() : raw;
  })
  @IsString({ message: 'WOMPI_WEBHOOK_SECRET debe ser una cadena de texto' })
  WOMPI_WEBHOOK_SECRET?: string;

  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return WOMPI_DEFAULT_API_URL;
    }
    return String(raw).trim().replace(/\/+$/, '');
  })
  @IsString({ message: 'WOMPI_API_URL debe ser una URL válida' })
  WOMPI_API_URL: string = WOMPI_DEFAULT_API_URL;

  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return WOMPI_DEFAULT_TOKEN_URL;
    }
    return String(raw).trim();
  })
  @IsString({ message: 'WOMPI_TOKEN_URL debe ser una URL válida' })
  WOMPI_TOKEN_URL: string = WOMPI_DEFAULT_TOKEN_URL;

  @IsOptional()
  @IsString({ message: 'WOMPI_WEBHOOK_URL debe ser una URL válida' })
  WOMPI_WEBHOOK_URL?: string;

  @IsOptional()
  @IsString({ message: 'WOMPI_REDIRECT_URL debe ser una URL válida' })
  WOMPI_REDIRECT_URL?: string;

  @IsOptional()
  @IsString({ message: 'WOMPI_RETURN_URL debe ser una URL válida' })
  WOMPI_RETURN_URL?: string;

  @IsOptional()
  @IsString()
  WOMPI_ALLOWED_RETURN_ORIGINS?: string;

  @Transform(({ obj, key }) =>
    parseStrictEnvInteger(
      obj?.[key],
      WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.default,
    ),
  )
  @IsInt({
    message: 'WOMPI_RESERVATION_TTL_MINUTES debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.min, {
    message: `WOMPI_RESERVATION_TTL_MINUTES debe ser al menos ${WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.min} minutos`,
  })
  @Max(WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.max, {
    message: `WOMPI_RESERVATION_TTL_MINUTES no debe superar ${WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.max} minutos`,
  })
  WOMPI_RESERVATION_TTL_MINUTES: number =
    WOMPI_TIMING_BOUNDS.RESERVATION_TTL_MINUTES.default;

  @Transform(({ obj, key }) => {
    const primary = obj?.[key];
    const fallback = obj?.WOMPI_RECONCILIATION_MARGIN_MINUTES;
    const raw =
      primary !== undefined && primary !== null && String(primary).trim() !== ''
        ? primary
        : fallback;
    return parseStrictEnvInteger(
      raw,
      WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.default,
    );
  })
  @IsInt({
    message: 'WOMPI_LINK_GRACE_MINUTES debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.min, {
    message: `WOMPI_LINK_GRACE_MINUTES debe ser al menos ${WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.min} minuto`,
  })
  @Max(WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.max, {
    message: `WOMPI_LINK_GRACE_MINUTES no debe superar ${WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.max} minutos`,
  })
  WOMPI_LINK_GRACE_MINUTES: number =
    WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.default;

  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return undefined;
    }
    return parseStrictEnvInteger(
      raw,
      WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.default,
    );
  })
  @IsInt({
    message:
      'WOMPI_RECONCILIATION_MARGIN_MINUTES debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.min, {
    message: `WOMPI_RECONCILIATION_MARGIN_MINUTES debe ser al menos ${WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.min} minuto`,
  })
  @Max(WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.max, {
    message: `WOMPI_RECONCILIATION_MARGIN_MINUTES no debe superar ${WOMPI_TIMING_BOUNDS.LINK_GRACE_MINUTES.max} minutos`,
  })
  WOMPI_RECONCILIATION_MARGIN_MINUTES?: number;

  @Transform(({ obj, key }) =>
    parseStrictEnvInteger(
      obj?.[key],
      WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.default,
    ),
  )
  @IsInt({
    message: 'WOMPI_HTTP_TIMEOUT_MS debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.min, {
    message: `WOMPI_HTTP_TIMEOUT_MS debe ser al menos ${WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.min} ms`,
  })
  @Max(WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.max, {
    message: `WOMPI_HTTP_TIMEOUT_MS no debe superar ${WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.max} ms`,
  })
  WOMPI_HTTP_TIMEOUT_MS: number = WOMPI_TIMING_BOUNDS.HTTP_TIMEOUT_MS.default;

  @Transform(({ obj, key }) => {
    const primary = obj?.[key];
    const fallback = obj?.ECOMMERCE_ALLOW_PAY_AT_STORE;
    const raw =
      primary !== undefined && primary !== null && String(primary).trim() !== ''
        ? primary
        : fallback;
    return parseStrictEnvBoolean(raw, false);
  })
  @IsBoolean({
    message:
      'ECOMMERCE_PAY_AT_STORE_ENABLED debe ser estrictamente "true" o "false"',
  })
  ECOMMERCE_PAY_AT_STORE_ENABLED: boolean = false;

  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], true))
  @IsBoolean({
    message: 'WOMPI_ALLOW_CARD debe ser estrictamente "true" o "false"',
  })
  WOMPI_ALLOW_CARD: boolean = true;

  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], false))
  @IsBoolean({
    message:
      'WOMPI_ALLOW_PUNTOS_AGRICOLA debe ser estrictamente "true" o "false"',
  })
  WOMPI_ALLOW_PUNTOS_AGRICOLA: boolean = false;

  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], false))
  @IsBoolean({
    message:
      'WOMPI_ALLOW_CUOTAS_AGRICOLA debe ser estrictamente "true" o "false"',
  })
  WOMPI_ALLOW_CUOTAS_AGRICOLA: boolean = false;

  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], false))
  @IsBoolean({
    message: 'WOMPI_ALLOW_BITCOIN debe ser estrictamente "true" o "false"',
  })
  WOMPI_ALLOW_BITCOIN: boolean = false;

  @Transform(({ obj, key }) => parseStrictEnvBoolean(obj?.[key], false))
  @IsBoolean({
    message: 'WOMPI_ALLOW_QUICKPAY debe ser estrictamente "true" o "false"',
  })
  WOMPI_ALLOW_QUICKPAY: boolean = false;

  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    return typeof raw === 'string' && raw.trim() !== ''
      ? raw.trim()
      : undefined;
  })
  @IsString({
    message: 'WOMPI_EXPECTED_APP_ID debe ser una cadena de texto',
  })
  WOMPI_EXPECTED_APP_ID?: string;

  @IsOptional()
  @Transform(({ obj, key }) => {
    const raw = obj?.[key];
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return undefined;
    }
    return parseStrictEnvInteger(raw, 0);
  })
  @IsInt({
    message: 'WOMPI_MAX_INSTALLMENTS debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.min, {
    message: `WOMPI_MAX_INSTALLMENTS debe ser al menos ${WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.min}`,
  })
  @Max(WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.max, {
    message: `WOMPI_MAX_INSTALLMENTS no debe superar ${WOMPI_TIMING_BOUNDS.MAX_INSTALLMENTS.max}`,
  })
  WOMPI_MAX_INSTALLMENTS?: number;

  @Transform(({ obj, key }) =>
    parseStrictEnvInteger(
      obj?.[key],
      WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.default,
    ),
  )
  @IsInt({
    message:
      'WOMPI_CAPABILITIES_CACHE_TTL_SECONDS debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.min, {
    message: `WOMPI_CAPABILITIES_CACHE_TTL_SECONDS debe ser al menos ${WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.min} segundos`,
  })
  @Max(WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.max, {
    message: `WOMPI_CAPABILITIES_CACHE_TTL_SECONDS no debe superar ${WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.max} segundos`,
  })
  WOMPI_CAPABILITIES_CACHE_TTL_SECONDS: number =
    WOMPI_TIMING_BOUNDS.CAPABILITIES_CACHE_TTL_SECONDS.default;

  @Transform(({ obj, key }) =>
    parseStrictEnvInteger(
      obj?.[key],
      WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.default,
    ),
  )
  @IsInt({
    message: 'WOMPI_WEBHOOK_RETENTION_DAYS debe ser un número entero positivo',
  })
  @Min(WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.min, {
    message: `WOMPI_WEBHOOK_RETENTION_DAYS debe ser al menos ${WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.min} días`,
  })
  @Max(WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.max, {
    message: `WOMPI_WEBHOOK_RETENTION_DAYS no debe superar ${WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.max} días`,
  })
  WOMPI_WEBHOOK_RETENTION_DAYS: number =
    WOMPI_TIMING_BOUNDS.WEBHOOK_RETENTION_DAYS.default;
}

export function validate(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  const validationMessages: string[] = errors.flatMap((err) =>
    Object.values(err.constraints || {}),
  );

  // 1. Validación estricta de endpoints oficiales de Wompi (HTTPS + allowlist)
  const apiUrlError = validateOfficialWompiUrl(
    validatedConfig.WOMPI_API_URL,
    WOMPI_OFFICIAL_API_HOSTS,
    'WOMPI_API_URL',
  );
  if (apiUrlError) {
    validationMessages.push(apiUrlError);
  }

  const tokenUrlError = validateOfficialWompiUrl(
    validatedConfig.WOMPI_TOKEN_URL,
    WOMPI_OFFICIAL_TOKEN_HOSTS,
    'WOMPI_TOKEN_URL',
  );
  if (tokenUrlError) {
    validationMessages.push(tokenUrlError);
  }

  // 2. Coherencia de tiempos operativos (margen < duración de reserva)
  if (
    Number.isInteger(validatedConfig.WOMPI_LINK_GRACE_MINUTES) &&
    Number.isInteger(validatedConfig.WOMPI_RESERVATION_TTL_MINUTES) &&
    validatedConfig.WOMPI_LINK_GRACE_MINUTES >=
      validatedConfig.WOMPI_RESERVATION_TTL_MINUTES
  ) {
    validationMessages.push(
      'WOMPI_LINK_GRACE_MINUTES debe ser estrictamente menor que WOMPI_RESERVATION_TTL_MINUTES para no contradecir la ventana de reserva',
    );
  }

  const rawGrace = config.WOMPI_LINK_GRACE_MINUTES;
  const rawMargin = config.WOMPI_RECONCILIATION_MARGIN_MINUTES;
  const rawGraceStr =
    typeof rawGrace === 'string' || typeof rawGrace === 'number'
      ? String(rawGrace).trim()
      : '';
  const rawMarginStr =
    typeof rawMargin === 'string' || typeof rawMargin === 'number'
      ? String(rawMargin).trim()
      : '';
  if (
    rawGraceStr !== '' &&
    rawMarginStr !== '' &&
    Number(rawGraceStr) !== Number(rawMarginStr)
  ) {
    validationMessages.push(
      'WOMPI_LINK_GRACE_MINUTES y WOMPI_RECONCILIATION_MARGIN_MINUTES contienen valores contradictorios',
    );
  }

  // 3. Validaciones condicionales cuando WOMPI_ENABLED === true
  const isProductionApp =
    String(validatedConfig.NODE_ENV || '')
      .trim()
      .toLowerCase() === 'production';
  const isProductionWompi =
    validatedConfig.WOMPI_ENV === WompiEnvironment.PRODUCTION;

  if (validatedConfig.WOMPI_ENABLED === true) {
    // Credenciales obligatorias sin valores por defecto ni placeholders (sin exponer secretos)
    if (isPlaceholderOrBlankSecret(validatedConfig.WOMPI_CLIENT_ID)) {
      validationMessages.push(
        'WOMPI_CLIENT_ID es requerido y no puede estar vacío ni usar placeholders cuando WOMPI_ENABLED=true',
      );
    }

    if (isPlaceholderOrBlankSecret(validatedConfig.WOMPI_CLIENT_SECRET)) {
      validationMessages.push(
        'WOMPI_CLIENT_SECRET es requerido y no puede estar vacío ni usar placeholders cuando WOMPI_ENABLED=true',
      );
    }

    if (
      validatedConfig.WOMPI_WEBHOOK_SECRET !== undefined &&
      String(validatedConfig.WOMPI_WEBHOOK_SECRET).trim() !== '' &&
      isPlaceholderOrBlankSecret(validatedConfig.WOMPI_WEBHOOK_SECRET)
    ) {
      validationMessages.push(
        'WOMPI_WEBHOOK_SECRET no puede contener un valor placeholder',
      );
    }

    // Separación estricta de ambientes y bloqueo de mezcla test/production
    if (
      isProductionApp &&
      !isProductionWompi &&
      !validatedConfig.WOMPI_ALLOW_SANDBOX_IN_PROD
    ) {
      validationMessages.push(
        'No se permite ejecutar NODE_ENV=production con WOMPI_ENV=test cuando WOMPI_ENABLED=true (use WOMPI_ENV=production o habilite WOMPI_ALLOW_SANDBOX_IN_PROD=true solo en staging)',
      );
    }

    if (isProductionWompi) {
      if (hasTestCredentialMarkers(validatedConfig.WOMPI_CLIENT_ID)) {
        validationMessages.push(
          'WOMPI_CLIENT_ID no puede usar prefijos ni marcadores de prueba cuando WOMPI_ENV=production',
        );
      }
      if (hasTestCredentialMarkers(validatedConfig.WOMPI_CLIENT_SECRET)) {
        validationMessages.push(
          'WOMPI_CLIENT_SECRET no puede usar prefijos ni marcadores de prueba cuando WOMPI_ENV=production',
        );
      }
      if (
        validatedConfig.WOMPI_WEBHOOK_SECRET &&
        hasTestCredentialMarkers(validatedConfig.WOMPI_WEBHOOK_SECRET)
      ) {
        validationMessages.push(
          'WOMPI_WEBHOOK_SECRET no puede usar prefijos ni marcadores de prueba cuando WOMPI_ENV=production',
        );
      }
      if (
        typeof validatedConfig.WOMPI_API_URL === 'string' &&
        validatedConfig.WOMPI_API_URL.toLowerCase().includes('sandbox.')
      ) {
        validationMessages.push(
          'WOMPI_API_URL no puede apuntar a sandbox cuando WOMPI_ENV=production',
        );
      }
    }

    // URLs propias de Iris (webhook, redirect y retorno)
    const allowedWebhookOrigins = collectAllowedWebhookOrigins(config);
    const allowedFrontendOrigins = collectAllowedFrontendOrigins(config);

    const webhookError = validateIrisEndpointUrl(
      validatedConfig.WOMPI_WEBHOOK_URL,
      {
        variableName: 'WOMPI_WEBHOOK_URL',
        isProductionApp,
        isProductionWompi,
        allowedOrigins: allowedWebhookOrigins,
        requiredPathSubstring: '/payments/wompi/webhook',
      },
    );
    if (webhookError) {
      validationMessages.push(webhookError);
    }

    const redirectError = validateIrisEndpointUrl(
      validatedConfig.WOMPI_REDIRECT_URL,
      {
        variableName: 'WOMPI_REDIRECT_URL',
        isProductionApp,
        isProductionWompi,
        allowedOrigins: allowedFrontendOrigins,
      },
    );
    if (redirectError) {
      validationMessages.push(redirectError);
    }

    const returnError = validateIrisEndpointUrl(
      validatedConfig.WOMPI_RETURN_URL,
      {
        variableName: 'WOMPI_RETURN_URL',
        isProductionApp,
        isProductionWompi,
        allowedOrigins: allowedFrontendOrigins,
      },
    );
    if (returnError) {
      validationMessages.push(returnError);
    }
  } else {
    // Incluso con WOMPI_ENABLED=false, si alguien configura URLs peligrosas se rechazan
    for (const [varName, rawVal] of [
      ['WOMPI_WEBHOOK_URL', validatedConfig.WOMPI_WEBHOOK_URL],
      ['WOMPI_REDIRECT_URL', validatedConfig.WOMPI_REDIRECT_URL],
      ['WOMPI_RETURN_URL', validatedConfig.WOMPI_RETURN_URL],
    ] as const) {
      if (typeof rawVal === 'string' && rawVal.trim() !== '') {
        if (/^(javascript|data|vbscript|file):/i.test(rawVal.trim())) {
          validationMessages.push(
            `${varName} utiliza un esquema prohibido por seguridad`,
          );
        }
      }
    }
  }

  if (validationMessages.length > 0) {
    throw new Error(
      `Error de validación de configuración: \n${validationMessages.join('\n')}`,
    );
  }

  return validatedConfig;
}
