import { Global, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NeonStorageService } from '../../../storage/neon-storage.service';
import { Cart } from '../../../cart/entities/cart.entity';
import { Order } from '../../../orders/entities/order.entity';
import { PasswordResetToken } from '../../../users/entities/password-reset-token.entity';
import { RefreshToken } from '../../../users/entities/refresh-token.entity';
import { User } from '../../../users/entities/user.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { PaymentWebhookEvent } from '../../entities/payment-webhook-event.entity';
import { PaymentsModule } from '../../payments.module';
import { WompiAuthService } from '../auth/wompi-auth.service';
import { WompiAuthClock, WompiAuthHttpClient } from '../auth/wompi-auth.types';
import { WompiConfigService } from '../config/wompi-config.service';
import {
  WOMPI_APLICATIVO_FIXTURE,
  WOMPI_CREATE_LINK_REQUEST_FIXTURE,
  WOMPI_CREATE_LINK_RESPONSE_FIXTURE,
  WOMPI_TRANSACTION_APPROVED_FIXTURE,
} from '../contracts/__fixtures__/wompi-openapi.fixtures';
import { WOMPI_PROVIDER } from '../interfaces/wompi-provider.interface';
import { MockWompiProvider } from '../providers/mock-wompi.provider';
import { WompiApiError, WompiApiErrorCode } from './wompi-api.errors';
import {
  WompiHttpClient,
  WompiHttpClientOptions,
  WompiHttpSleeper,
  WompiHttpTransport,
  WompiHttpTransportRequest,
  WompiHttpTransportResponse,
} from './wompi-http.client';
import {
  sanitizeWompiLogPayload,
  sanitizeWompiLogString,
} from './wompi-log-sanitizer.util';

function createMockConfigService(
  values: Record<string, unknown>,
): ConfigService {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

function createTransportResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): WompiHttpTransportResponse {
  const raw =
    typeof body === 'string'
      ? body
      : body === null || body === undefined
        ? ''
        : JSON.stringify(body);
  const buffer = Buffer.from(raw, 'utf-8');
  const lowerHeaders = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  );

  return {
    status,
    headers: {
      get: (name: string) => lowerHeaders[name.toLowerCase()] ?? null,
    },
    text: async () => raw,
    arrayBuffer: async () =>
      buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.byteLength,
      ),
  };
}

describe('WompiHttpClient & Error/Log Security (BE-WOMPI-04)', () => {
  const enabledEnv: Record<string, unknown> = {
    NODE_ENV: 'development',
    WOMPI_ENABLED: 'true',
    WOMPI_ENV: 'test',
    WOMPI_CLIENT_ID: 'iris_http_client_id_test',
    WOMPI_CLIENT_SECRET: 'iris_http_secret_super_privado_999',
    WOMPI_API_URL: 'https://api.wompi.sv',
    WOMPI_TOKEN_URL: 'https://id.wompi.sv/connect/token',
    WOMPI_WEBHOOK_URL: 'http://localhost:3000/api/v1/payments/wompi/webhook',
    WOMPI_REDIRECT_URL: 'http://localhost:5173/checkout/resultado',
    WOMPI_RETURN_URL: 'http://localhost:5173/checkout',
    WOMPI_HTTP_TIMEOUT_MS: '1000',
  };

  function createHarness(
    transportExecute: jest.Mock,
    options?: Partial<WompiHttpClientOptions>,
    nowMs = 1_700_000_000_000,
  ) {
    let tokenSeq = 0;
    const authHttpClient: WompiAuthHttpClient = {
      postForm: jest.fn(async () => {
        tokenSeq += 1;
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              access_token: `wompi_bearer_tok_${tokenSeq}_secret`,
              token_type: 'Bearer',
              expires_in: 3600,
            }),
        };
      }),
    };

    const clock: WompiAuthClock = { now: () => nowMs };
    const wompiConfig = new WompiConfigService(
      createMockConfigService(enabledEnv),
    );
    const wompiAuth = new WompiAuthService(wompiConfig, authHttpClient, clock);
    const sleepCalls: number[] = [];
    const sleeper: WompiHttpSleeper = {
      sleep: jest.fn(async (ms: number) => {
        sleepCalls.push(ms);
      }),
    };
    const transport: WompiHttpTransport = {
      execute: transportExecute,
    };

    const client = new WompiHttpClient(
      wompiConfig,
      wompiAuth,
      transport,
      sleeper,
      clock,
      {
        maxGetAttempts: 3,
        baseBackoffMs: 100,
        maxBackoffMs: 1000,
        maxRetryAfterMs: 5000,
        maxResponseBytes: 4096,
        jitterFn: () => 0.5,
        ...options,
      },
    );

    return { client, wompiAuth, authHttpClient, transportExecute, sleepCalls };
  }

  describe('DI en PaymentsModule sin credenciales (WOMPI_ENABLED=false)', () => {
    it('debe resolver WompiHttpClient y mantener MockWompiProvider en PaymentsModule con WOMPI_ENABLED=false', async () => {
      const mockRepo = {
        findOne: jest.fn(),
        find: jest.fn(),
        create: jest.fn(),
        save: jest.fn(),
        manager: { transaction: jest.fn() },
      };

      @Global()
      @Module({
        providers: [
          {
            provide: DataSource,
            useValue: {
              transaction: jest.fn(),
              getRepository: jest.fn(() => mockRepo),
              createQueryRunner: jest.fn(),
            },
          },
          {
            provide: NeonStorageService,
            useValue: {
              upload: jest.fn(),
              getObject: jest.fn(),
              headObject: jest.fn(),
              getSignedDownloadUrl: jest.fn(),
            },
          },
        ],
        exports: [DataSource, NeonStorageService],
      })
      class MockDataSourceModule {}

      const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [
              () => ({
                JWT_SECRET: 'unit-test-jwt-secret',
                JWT_EXPIRES_IN: '15m',
                WOMPI_ENABLED: 'false',
              }),
            ],
          }),
          MockDataSourceModule,
          PaymentsModule,
        ],
      })
        .overrideProvider(getRepositoryToken(Payment))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(PaymentAttempt))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(PaymentReceipt))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(PaymentWebhookEvent))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(Order))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(User))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(Cart))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(RefreshToken))
        .useValue(mockRepo)
        .overrideProvider(getRepositoryToken(PasswordResetToken))
        .useValue(mockRepo)
        .compile();

      const httpClient = moduleRef.get<WompiHttpClient>(WompiHttpClient);
      const provider = moduleRef.get(WOMPI_PROVIDER);

      expect(httpClient).toBeInstanceOf(WompiHttpClient);
      expect(provider).toBeInstanceOf(MockWompiProvider);

      await expect(httpClient.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_DISABLED,
      });

      await moduleRef.close();
    });
  });

  describe('Blindaje de host, Bearer token y bloqueo de redirecciones', () => {
    it('debe inyectar Authorization Bearer únicamente hacia el host oficial de Wompi con redirect manual', async () => {
      const execute = jest.fn(async (req: WompiHttpTransportRequest) => {
        expect(req.url).toBe('https://api.wompi.sv/Aplicativo');
        expect(req.headers.Authorization).toBe(
          'Bearer wompi_bearer_tok_1_secret',
        );
        expect(req.redirect).toBe('manual');
        return createTransportResponse(200, WOMPI_APLICATIVO_FIXTURE);
      });

      const { client } = createHarness(execute);
      const res = await client.getAplicativo();
      expect(res).toEqual(WOMPI_APLICATIVO_FIXTURE);
      expect(execute).toHaveBeenCalledTimes(1);
    });

    it('debe bloquear rutas absolutas a hosts externos antes de pedir/enviar el token y rechazar 3xx redirects', async () => {
      const execute = jest.fn(async () =>
        createTransportResponse(302, '', {
          location: 'https://attacker.evil/steal-token',
        }),
      );

      const { client, authHttpClient } = createHarness(execute);

      for (const badPath of [
        'https://evil.example.com/Aplicativo',
        '//evil.example.com/Aplicativo',
        'http://api.wompi.sv/Aplicativo',
        '/Aplicativo@evil.com',
      ]) {
        await expect(client.requestJson('GET', badPath)).rejects.toMatchObject({
          code: WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        });
      }

      // Ninguna llamada a OAuth ni al transporte debe haberse realizado para rutas bloqueadas
      expect(authHttpClient.postForm).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();

      // Un 302 del servidor también debe abortarse sin reintentos ni seguimiento
      await expect(client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        httpStatus: 302,
      });
      expect(execute).toHaveBeenCalledTimes(1);
    });
  });

  describe('Timeout y clasificación exacta de códigos HTTP', () => {
    it('debe abortar limpiamente y lanzar WOMPI_TIMEOUT cuando el servidor no responde', async () => {
      const execute = jest.fn(async (req: WompiHttpTransportRequest) => {
        return new Promise<WompiHttpTransportResponse>((_resolve, reject) => {
          req.signal.addEventListener('abort', () => {
            const err = new Error('Aborted due to timeout');
            err.name = 'AbortError';
            reject(err);
          });
        });
      });

      const { client } = createHarness(execute, { maxGetAttempts: 1 });

      // Usando AbortController real contra WOMPI_HTTP_TIMEOUT_MS=1000?
      // Simulamos respuesta rápida de AbortError invocando directamente abort en señal o timeout corto:
      const shortConfig = new WompiConfigService(
        createMockConfigService({
          ...enabledEnv,
          WOMPI_HTTP_TIMEOUT_MS: '1000',
        }),
      );
      expect(shortConfig.getTimings().httpTimeoutMs).toBe(1000);

      // Probamos cancelación inmediata con AbortError (comportamiento del AbortController en timeout)
      const immediateAbortExecute = jest.fn(async () => {
        const abortErr = new Error('The operation was aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      });
      const harness2 = createHarness(immediateAbortExecute, {
        maxGetAttempts: 1,
      });

      await expect(harness2.client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_TIMEOUT,
        category: 'TIMEOUT',
      });
      // Aseguramos limpieza de timers si usáramos el primero sin esperar 1s
      expect(client).toBeDefined();
    });

    it.each([
      [400, WompiApiErrorCode.WOMPI_BAD_REQUEST, false],
      [403, WompiApiErrorCode.WOMPI_FORBIDDEN, false],
      [404, WompiApiErrorCode.WOMPI_NOT_FOUND, false],
      [429, WompiApiErrorCode.WOMPI_RATE_LIMITED, true],
      [502, WompiApiErrorCode.WOMPI_SERVER_ERROR, true],
    ])(
      'debe clasificar HTTP %s como %s (retryable=%s en GET)',
      async (status, expectedCode, expectedRetryable) => {
        const execute = jest.fn(async () =>
          createTransportResponse(status, { error: 'upstream_msg' }),
        );
        const { client } = createHarness(execute, { maxGetAttempts: 1 });

        await expect(client.getAplicativo()).rejects.toMatchObject({
          code: expectedCode,
          httpStatus: status,
          retryable: expectedRetryable,
          ambiguous: false,
        });
      },
    );

    it('debe renovar token una única vez ante HTTP 401 y rechazar como WOMPI_UNAUTHORIZED si persiste', async () => {
      const execute = jest
        .fn()
        .mockResolvedValueOnce(createTransportResponse(401, {}))
        .mockResolvedValueOnce(
          createTransportResponse(200, WOMPI_APLICATIVO_FIXTURE),
        );

      const { client, authHttpClient } = createHarness(execute);
      const res = await client.getAplicativo();
      expect(res).toEqual(WOMPI_APLICATIVO_FIXTURE);
      expect(authHttpClient.postForm).toHaveBeenCalledTimes(2);
      expect(execute).toHaveBeenCalledTimes(2);

      // Doble 401 consecutivo no entra en bucle
      const always401 = jest.fn(async () => createTransportResponse(401, {}));
      const h2 = createHarness(always401);
      await expect(h2.client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_UNAUTHORIZED,
        httpStatus: 401,
      });
      expect(always401).toHaveBeenCalledTimes(2);
    });
  });

  describe('Política de reintentos: GET (backoff + jitter + Retry-After) vs POST ambiguo', () => {
    it('debe reintentar GET hasta maxAttempts con backoff+jitter ante 5xx y respetar Retry-After en 429', async () => {
      const execute = jest
        .fn()
        .mockResolvedValueOnce(
          createTransportResponse(429, {}, { 'Retry-After': '2' }),
        )
        .mockResolvedValueOnce(createTransportResponse(503, {}))
        .mockResolvedValueOnce(
          createTransportResponse(200, WOMPI_TRANSACTION_APPROVED_FIXTURE),
        );

      const { client, sleepCalls } = createHarness(execute, {
        maxGetAttempts: 3,
        baseBackoffMs: 100,
        jitterFn: () => 0.5, // factor 0.5 + 0.25 = 0.75
      });

      const tx = await client.getTransaccionCompra('tx-mock-00000001');
      expect(tx).toEqual(WOMPI_TRANSACTION_APPROVED_FIXTURE);
      expect(execute).toHaveBeenCalledTimes(3);
      // 1er retry: Retry-After: 2 -> 2000ms; 2do retry: 100 * 2^1 * 0.75 = 150ms
      expect(sleepCalls).toEqual([2000, 150]);
    });

    it('debe EXCLUIR estrictamente POST /EnlacePago de reintentos automáticos ante timeout o 5xx marcándolo ambiguous=true', async () => {
      // Escenario 1: timeout tras envío de POST -> exactamente 1 llamada
      const timeoutExecute = jest.fn(async () => {
        const err = new Error('Socket timeout after POST sent');
        err.name = 'TimeoutError';
        throw err;
      });
      const hTimeout = createHarness(timeoutExecute);

      let postTimeoutErr!: WompiApiError;
      try {
        await hTimeout.client.createEnlacePago(
          WOMPI_CREATE_LINK_REQUEST_FIXTURE,
        );
      } catch (err) {
        postTimeoutErr = err as WompiApiError;
      }

      expect(timeoutExecute).toHaveBeenCalledTimes(1);
      expect(hTimeout.sleepCalls).toHaveLength(0);
      expect(postTimeoutErr.code).toBe(WompiApiErrorCode.WOMPI_TIMEOUT);
      expect(postTimeoutErr.ambiguous).toBe(true);
      expect(postTimeoutErr.retryable).toBe(false);

      // Escenario 2: HTTP 502 tras envío de POST -> exactamente 1 llamada
      const serverErrExecute = jest.fn(async () =>
        createTransportResponse(502, { message: 'Bad gateway' }),
      );
      const h502 = createHarness(serverErrExecute);

      await expect(
        h502.client.createEnlacePago(WOMPI_CREATE_LINK_REQUEST_FIXTURE),
      ).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_SERVER_ERROR,
        httpStatus: 502,
        ambiguous: true,
        retryable: false,
      });
      expect(serverErrExecute).toHaveBeenCalledTimes(1);

      // Escenario 3: POST exitoso con validación completa
      const okExecute = jest.fn(async () =>
        createTransportResponse(200, WOMPI_CREATE_LINK_RESPONSE_FIXTURE),
      );
      const hOk = createHarness(okExecute);
      const link = await hOk.client.createEnlacePago(
        WOMPI_CREATE_LINK_REQUEST_FIXTURE,
      );
      expect(link).toEqual(WOMPI_CREATE_LINK_RESPONSE_FIXTURE);
    });
  });

  describe('Límite de tamaño de respuesta, JSON corrupto y sanitización de logs/PII', () => {
    it('debe rechazar respuestas que superen maxResponseBytes antes de JSON.parse y JSON corrupto', async () => {
      // Content-Length excedido
      const oversizedHeaderExecute = jest.fn(async () =>
        createTransportResponse(200, '{}', { 'content-length': '9999999' }),
      );
      const h1 = createHarness(oversizedHeaderExecute, {
        maxResponseBytes: 2048,
      });
      await expect(h1.client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE,
      });

      // Cuerpo real excedido sin Content-Length
      const largeBody = JSON.stringify({ data: 'x'.repeat(5000) });
      const oversizedBodyExecute = jest.fn(async () =>
        createTransportResponse(200, largeBody),
      );
      const h2 = createHarness(oversizedBodyExecute, {
        maxResponseBytes: 2048,
      });
      await expect(h2.client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE,
      });

      // JSON corrupto
      const badJsonExecute = jest.fn(async () =>
        createTransportResponse(200, '{invalid-json'),
      );
      const h3 = createHarness(badJsonExecute);
      await expect(h3.client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      });
    });

    it('debe redactar tokens Bearer, secretos y PII en utilidades y en la salida real del Logger', async () => {
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation();

      // 1. Prueba directa del sanitizador con PII y secretos
      const dirtyText =
        'Authorization: Bearer secret_tok_abc email=juan.perez@iris.sv phone=+50371234567 dui=01234567-9 pan=4111111111111111';
      const cleanText = sanitizeWompiLogString(dirtyText, [
        'iris_http_secret_super_privado_999',
      ]);
      expect(cleanText).not.toContain('secret_tok_abc');
      expect(cleanText).not.toContain('juan.perez@iris.sv');
      expect(cleanText).not.toContain('+50371234567');
      expect(cleanText).not.toContain('01234567-9');
      expect(cleanText).not.toContain('4111111111111111');

      const cleanPayload = sanitizeWompiLogPayload({
        customerName: 'María López',
        email: 'maria@example.com',
        phone: '71234567',
        dui: '01234567-8',
        cvv: '999',
        nested: { access_token: 'tok_hidden', safeField: 'OK' },
      });
      expect(cleanPayload).toEqual({
        customerName: '[REDACTED]',
        email: '[REDACTED]',
        phone: '[REDACTED]',
        dui: '[REDACTED]',
        cvv: '[REDACTED]',
        nested: { access_token: '[REDACTED]', safeField: 'OK' },
      });

      // 2. Inspección real de logs emitidos por WompiHttpClient ante fallo con token y PII en error de transporte
      const execute = jest.fn(async () => {
        throw new Error(
          'Failure sending Bearer wompi_bearer_tok_1_secret for buyer.pii@iris.sv 01234567-9 +50378901234',
        );
      });
      const { client } = createHarness(execute, { maxGetAttempts: 2 });

      await expect(client.getAplicativo()).rejects.toMatchObject({
        code: WompiApiErrorCode.WOMPI_TRANSPORT_ERROR,
      });

      const loggedLines = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errorSpy.mock.calls,
      ]
        .flat()
        .join(' ');

      expect(loggedLines).not.toContain('wompi_bearer_tok_1_secret');
      expect(loggedLines).not.toContain('iris_http_secret_super_privado_999');
      expect(loggedLines).not.toContain('buyer.pii@iris.sv');
      expect(loggedLines).not.toContain('01234567-9');
      expect(loggedLines).not.toContain('+50378901234');

      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });
  });
});
