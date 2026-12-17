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
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiAuthError, WompiAuthErrorCode } from './wompi-auth.errors';
import { WompiAuthService } from './wompi-auth.service';
import {
  WompiAuthClock,
  WompiAuthHttpClient,
  WompiAuthHttpRequest,
  WompiAuthHttpResponse,
} from './wompi-auth.types';

function createMockConfigService(
  values: Record<string, unknown>,
): ConfigService {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

function createJsonResponse(
  status: number,
  body: unknown,
): WompiAuthHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

describe('WompiAuthService (BE-WOMPI-03)', () => {
  const baseEnabledConfig: Record<string, unknown> = {
    NODE_ENV: 'development',
    WOMPI_ENABLED: 'true',
    WOMPI_ENV: 'test',
    WOMPI_CLIENT_ID: 'iris_oauth_client_id_test',
    WOMPI_CLIENT_SECRET: 'super_secret_oauth_value_do_not_leak_999',
    WOMPI_API_URL: 'https://api.wompi.sv',
    WOMPI_TOKEN_URL: 'https://id.wompi.sv/connect/token',
    WOMPI_WEBHOOK_URL: 'http://localhost:3000/api/v1/payments/wompi/webhook',
    WOMPI_REDIRECT_URL: 'http://localhost:5173/checkout/resultado',
    WOMPI_RETURN_URL: 'http://localhost:5173/checkout',
    WOMPI_HTTP_TIMEOUT_MS: '5000',
  };

  describe('Resolución DI en PaymentsModule', () => {
    const createRepoMock = () => ({
      findOne: jest.fn(),
      find: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      manager: { transaction: jest.fn() },
    });

    const mockDataSource = {
      transaction: jest.fn(),
      getRepository: jest.fn(),
      createQueryRunner: jest.fn(),
    };
    @Global()
    @Module({
      providers: [
        { provide: DataSource, useValue: mockDataSource },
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

    it('debe resolver WompiAuthService desde PaymentsModule con WOMPI_ENABLED=false sin solicitar tokens y fallar de forma controlada si se invoca', async () => {
      const mockRepo = createRepoMock();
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

      const authService = moduleRef.get<WompiAuthService>(WompiAuthService);
      expect(authService).toBeDefined();
      expect(authService.hasValidCachedToken()).toBe(false);

      await expect(authService.getAccessToken()).rejects.toMatchObject({
        name: 'WompiAuthError',
        code: WompiAuthErrorCode.WOMPI_DISABLED,
      });

      await moduleRef.close();
    });

    it('debe resolver WompiAuthService desde PaymentsModule con WOMPI_ENABLED=true usando configuración mock', async () => {
      const mockRepo = createRepoMock();
      const moduleRef: TestingModule = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [
              () => ({
                ...baseEnabledConfig,
                JWT_SECRET: 'unit-test-jwt-secret',
                JWT_EXPIRES_IN: '15m',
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

      const authService = moduleRef.get<WompiAuthService>(WompiAuthService);
      expect(authService).toBeDefined();
      expect(authService).toBeInstanceOf(WompiAuthService);

      await moduleRef.close();
    });
  });

  describe('Construcción exacta de solicitud OAuth 2.0 client_credentials', () => {
    it('debe enviar POST con application/x-www-form-urlencoded y URLSearchParams sin secretos en query string', async () => {
      const capturedRequests: WompiAuthHttpRequest[] = [];
      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(async (req) => {
          capturedRequests.push(req);
          return createJsonResponse(200, {
            access_token: 'wompi_access_token_abc123',
            token_type: 'bearer',
            expires_in: 3600,
          });
        }),
      };

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, httpClient, {
        now: () => 1_700_000_000_000,
      });

      const header = await authService.getAuthorizationHeader();
      expect(header).toBe('Bearer wompi_access_token_abc123');
      expect(capturedRequests).toHaveLength(1);

      const req = capturedRequests[0];
      expect(req.method).toBe('POST');
      expect(req.method).not.toBe('GET');
      expect(req.url).toBe('https://id.wompi.sv/connect/token');

      const parsedUrl = new URL(req.url);
      expect(parsedUrl.search).toBe('');
      expect(req.url).not.toContain('client_id');
      expect(req.url).not.toContain('client_secret');

      expect(req.headers['Content-Type']).toBe(
        'application/x-www-form-urlencoded',
      );
      expect(req.headers['Accept']).toBe('application/json');
      expect(req.signal).toBeInstanceOf(AbortSignal);

      const params = new URLSearchParams(req.body);
      expect(params.get('grant_type')).toBe('client_credentials');
      expect(params.get('client_id')).toBe('iris_oauth_client_id_test');
      expect(params.get('client_secret')).toBe(
        'super_secret_oauth_value_do_not_leak_999',
      );
      expect(params.get('audience')).toBe('wompi_api');
      expect(params.get('scope')).toBe('wompi_api');
    });
  });

  describe('Validación estricta de respuesta de token', () => {
    it.each([
      ['JSON corrupto', '{not-valid-json'],
      ['JSON no objeto', '["unexpected"]'],
      ['access_token ausente', { token_type: 'Bearer', expires_in: 3600 }],
      [
        'access_token vacío',
        { access_token: '   ', token_type: 'Bearer', expires_in: 3600 },
      ],
      [
        'token_type inválido',
        { access_token: 'tok_123', token_type: 'Basic', expires_in: 3600 },
      ],
      [
        'expires_in cero',
        { access_token: 'tok_123', token_type: 'Bearer', expires_in: 0 },
      ],
      [
        'expires_in negativo',
        { access_token: 'tok_123', token_type: 'Bearer', expires_in: -60 },
      ],
      [
        'expires_in no numérico',
        { access_token: 'tok_123', token_type: 'Bearer', expires_in: '3600' },
      ],
    ])(
      'debe rechazar respuesta inválida (%s) con WOMPI_AUTH_INVALID_RESPONSE',
      async (_label, payload) => {
        const httpClient: WompiAuthHttpClient = {
          postForm: jest.fn(async () => createJsonResponse(200, payload)),
        };
        const wompiConfig = new WompiConfigService(
          createMockConfigService(baseEnabledConfig),
        );
        const authService = new WompiAuthService(wompiConfig, httpClient);

        await expect(authService.getAccessToken()).rejects.toMatchObject({
          name: 'WompiAuthError',
          code: WompiAuthErrorCode.WOMPI_AUTH_INVALID_RESPONSE,
        });
      },
    );
  });

  describe('Caché en memoria con reloj controlado y margen de renovación', () => {
    it('debe reutilizar el token antes del margen de 60s y renovar al entrar en la ventana de renovación', async () => {
      let currentMs = 1_700_000_000_000;
      const clock: WompiAuthClock = { now: () => currentMs };
      let counter = 0;

      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(async () => {
          counter += 1;
          return createJsonResponse(200, {
            access_token: `token_v${counter}`,
            token_type: 'Bearer',
            expires_in: 300, // 300s -> vence en +300_000ms, renueva en +240_000ms
          });
        }),
      };

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, httpClient, clock);

      // t = 0s -> solicita token_v1
      expect(await authService.getAccessToken()).toBe('token_v1');
      expect(httpClient.postForm).toHaveBeenCalledTimes(1);

      // t = 239s (1s antes del margen) -> reutiliza caché
      currentMs += 239_000;
      expect(authService.hasValidCachedToken()).toBe(true);
      expect(await authService.getAccessToken()).toBe('token_v1');
      expect(httpClient.postForm).toHaveBeenCalledTimes(1);

      // t = 240s (exactamente en el margen de 60s) -> renueva a token_v2
      currentMs += 1_000;
      expect(authService.hasValidCachedToken()).toBe(false);
      expect(await authService.getAccessToken()).toBe('token_v2');
      expect(httpClient.postForm).toHaveBeenCalledTimes(2);
    });

    it('debe ajustar de forma segura el margen si expires_in es menor al margen configurado (evita expiración instantánea)', async () => {
      let currentMs = 1_700_000_000_000;
      const clock: WompiAuthClock = { now: () => currentMs };
      let counter = 0;

      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(async () => {
          counter += 1;
          return createJsonResponse(200, {
            access_token: `short_tok_${counter}`,
            token_type: 'Bearer',
            expires_in: 30, // Menor que el margen por defecto de 60s -> margen efectivo 6s (20%)
          });
        }),
      };

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, httpClient, clock);

      expect(await authService.getAccessToken()).toBe('short_tok_1');
      expect(httpClient.postForm).toHaveBeenCalledTimes(1);

      // t = 20s -> sigue vigente (margen ajustado a 6s, renueva a los 24s)
      currentMs += 20_000;
      expect(await authService.getAccessToken()).toBe('short_tok_1');
      expect(httpClient.postForm).toHaveBeenCalledTimes(1);

      // t = 24s -> renueva
      currentMs += 4_000;
      expect(await authService.getAccessToken()).toBe('short_tok_2');
      expect(httpClient.postForm).toHaveBeenCalledTimes(2);
    });
  });

  describe('Concurrencia Single-Flight', () => {
    it('debe ejecutar una única petición HTTP cuando 10 solicitudes llegan simultáneamente', async () => {
      let resolvePending!: (value: WompiAuthHttpResponse) => void;
      const pendingPromise = new Promise<WompiAuthHttpResponse>((resolve) => {
        resolvePending = resolve;
      });

      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(() => pendingPromise),
      };

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, httpClient, {
        now: () => 1_700_000_000_000,
      });

      const calls = Array.from({ length: 10 }, () =>
        authService.getAccessToken(),
      );
      expect(httpClient.postForm).toHaveBeenCalledTimes(1);

      resolvePending(
        createJsonResponse(200, {
          access_token: 'single_flight_token_xyz',
          token_type: 'Bearer',
          expires_in: 3600,
        }),
      );

      const results = await Promise.all(calls);
      expect(results).toEqual(Array(10).fill('single_flight_token_xyz'));
      expect(httpClient.postForm).toHaveBeenCalledTimes(1);
    });

    it('debe limpiar la promesa en vuelo en finally tras un error para permitir recuperación posterior', async () => {
      const postForm = jest
        .fn()
        .mockRejectedValueOnce(new Error('Network glitch'))
        .mockResolvedValueOnce(
          createJsonResponse(200, {
            access_token: 'recovered_token',
            token_type: 'Bearer',
            expires_in: 3600,
          }),
        );

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, { postForm });

      await expect(authService.getAccessToken()).rejects.toMatchObject({
        code: WompiAuthErrorCode.WOMPI_AUTH_TRANSPORT_ERROR,
      });

      expect(await authService.getAccessToken()).toBe('recovered_token');
      expect(postForm).toHaveBeenCalledTimes(2);
    });
  });

  describe('Invalidación ante 401 sin bucle infinito', () => {
    it('debe renovar una sola vez tras un 401 y detenerse si recibe un segundo 401 consecutivo', async () => {
      let tokenSeq = 0;
      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(async () => {
          tokenSeq += 1;
          return createJsonResponse(200, {
            access_token: `tok_${tokenSeq}`,
            token_type: 'Bearer',
            expires_in: 3600,
          });
        }),
      };

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, httpClient, {
        now: () => 1_700_000_000_000,
      });

      // Caso 1: primer 401 renueva y segundo intento tiene éxito
      let attempt = 0;
      const okResult = await authService.executeWithBearerToken(
        async (_authHeader, rawToken) => {
          attempt += 1;
          if (attempt === 1) {
            expect(rawToken).toBe('tok_1');
            throw Object.assign(new Error('Unauthorized'), { status: 401 });
          }
          expect(rawToken).toBe('tok_2');
          return 'ok_after_single_refresh';
        },
      );

      expect(okResult).toBe('ok_after_single_refresh');
      expect(httpClient.postForm).toHaveBeenCalledTimes(2);

      // Caso 2: 401 consecutivo debe fallar en el segundo intento sin entrar en bucle infinito
      const consecutiveOp = jest.fn(async () => {
        throw Object.assign(new Error('Unauthorized'), { status: 401 });
      });

      await expect(
        authService.executeWithBearerToken(consecutiveOp),
      ).rejects.toMatchObject({
        name: 'WompiAuthError',
        code: WompiAuthErrorCode.WOMPI_AUTH_UNAUTHORIZED_RETRY_EXHAUSTED,
        httpStatus: 401,
      });

      // tok_2 estaba cacheado -> 1 intento con tok_2 (401) -> 1 renovación a tok_3 -> 2do intento (401) -> aborta
      expect(consecutiveOp).toHaveBeenCalledTimes(2);
      expect(httpClient.postForm).toHaveBeenCalledTimes(3);
    });

    it('no debe volver a renovar si failedToken ya fue reemplazado en caché por otro hilo', async () => {
      let tokenSeq = 0;
      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(async () => {
          tokenSeq += 1;
          return createJsonResponse(200, {
            access_token: `concurrent_tok_${tokenSeq}`,
            token_type: 'Bearer',
            expires_in: 3600,
          });
        }),
      };

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authService = new WompiAuthService(wompiConfig, httpClient, {
        now: () => 1_700_000_000_000,
      });

      const first = await authService.getAccessToken();
      expect(first).toBe('concurrent_tok_1');

      // Primer hilo invalida y renueva
      const renewed = await authService.refreshAfterUnauthorized(first);
      expect(renewed).toBe('concurrent_tok_2');
      expect(httpClient.postForm).toHaveBeenCalledTimes(2);

      // Segundo hilo rezagado reporta el mismo token viejo -> reutiliza concurrent_tok_2
      const reused = await authService.refreshAfterUnauthorized(first);
      expect(reused).toBe('concurrent_tok_2');
      expect(httpClient.postForm).toHaveBeenCalledTimes(2);
    });
  });

  describe('Normalización de errores y sanitización estricta de logs/excepciones', () => {
    it('debe normalizar errores 400/401, timeout y transporte sin filtrar client_secret ni access_token en logs ni excepciones', async () => {
      const secret = String(baseEnabledConfig.WOMPI_CLIENT_SECRET);
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      const errorSpy = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation();

      const wompiConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );

      // 1. 401 del servidor de identidad
      const invalidCredsService = new WompiAuthService(wompiConfig, {
        postForm: jest.fn(async () =>
          createJsonResponse(401, { error: 'invalid_client' }),
        ),
      });

      let credErr!: WompiAuthError;
      try {
        await invalidCredsService.getAccessToken();
      } catch (err) {
        credErr = err as WompiAuthError;
      }
      expect(credErr.code).toBe(
        WompiAuthErrorCode.WOMPI_AUTH_INVALID_CREDENTIALS,
      );
      expect(credErr.message).not.toContain(secret);
      expect(JSON.stringify(credErr)).not.toContain(secret);

      // 2. Timeout (AbortError)
      const timeoutService = new WompiAuthService(wompiConfig, {
        postForm: jest.fn(async () => {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }),
      });
      await expect(timeoutService.getAccessToken()).rejects.toMatchObject({
        code: WompiAuthErrorCode.WOMPI_AUTH_TIMEOUT,
        retryable: true,
      });

      // 3. Error de transporte que accidentalmente contiene el secreto
      const transportService = new WompiAuthService(wompiConfig, {
        postForm: jest.fn(async () => {
          throw new Error(
            `ECONNREFUSED with client_secret=${secret} and Bearer secret_tok_999`,
          );
        }),
      });

      let netErr!: WompiAuthError;
      try {
        await transportService.getAccessToken();
      } catch (err) {
        netErr = err as WompiAuthError;
      }
      expect(netErr.code).toBe(WompiAuthErrorCode.WOMPI_AUTH_TRANSPORT_ERROR);
      expect(netErr.message).not.toContain(secret);
      expect(netErr.message).not.toContain('secret_tok_999');

      // 4. HTTP 503 del servidor OAuth
      const unavailableService = new WompiAuthService(wompiConfig, {
        postForm: jest.fn(async () => createJsonResponse(503, 'Unavailable')),
      });
      await expect(unavailableService.getAccessToken()).rejects.toMatchObject({
        code: WompiAuthErrorCode.WOMPI_AUTH_UNAVAILABLE,
        httpStatus: 503,
        retryable: true,
      });

      // Verificar que los logs tampoco contengan secretos
      const allLoggedText = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errorSpy.mock.calls,
      ]
        .flat()
        .join(' ');
      expect(allLoggedText).not.toContain(secret);

      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });
  });

  describe('Rotación de credenciales y reinicio de caché', () => {
    it('debe limpiar la caché con clearCache() y emitir nuevo token tras cambio de credenciales', async () => {
      const receivedBodies: string[] = [];
      let seq = 0;
      const httpClient: WompiAuthHttpClient = {
        postForm: jest.fn(async (req) => {
          receivedBodies.push(req.body);
          seq += 1;
          return createJsonResponse(200, {
            access_token: `rotated_tok_${seq}`,
            token_type: 'Bearer',
            expires_in: 3600,
          });
        }),
      };

      const oldConfig = new WompiConfigService(
        createMockConfigService(baseEnabledConfig),
      );
      const authServiceOld = new WompiAuthService(oldConfig, httpClient, {
        now: () => 1_700_000_000_000,
      });

      expect(await authServiceOld.getAccessToken()).toBe('rotated_tok_1');
      authServiceOld.clearCache();
      expect(authServiceOld.hasValidCachedToken()).toBe(false);

      // Simulación de rotación en entorno controlado: nuevas credenciales
      const rotatedConfig = new WompiConfigService(
        createMockConfigService({
          ...baseEnabledConfig,
          WOMPI_CLIENT_ID: 'iris_oauth_client_id_v2',
          WOMPI_CLIENT_SECRET: 'new_rotated_secret_v2_888',
        }),
      );
      const authServiceRotated = new WompiAuthService(
        rotatedConfig,
        httpClient,
        { now: () => 1_700_000_010_000 },
      );

      expect(await authServiceRotated.getAccessToken()).toBe('rotated_tok_2');
      expect(receivedBodies).toHaveLength(2);
      expect(new URLSearchParams(receivedBodies[0]).get('client_id')).toBe(
        'iris_oauth_client_id_test',
      );
      expect(new URLSearchParams(receivedBodies[1]).get('client_id')).toBe(
        'iris_oauth_client_id_v2',
      );
      expect(new URLSearchParams(receivedBodies[1]).get('client_secret')).toBe(
        'new_rotated_secret_v2_888',
      );
    });
  });
});
