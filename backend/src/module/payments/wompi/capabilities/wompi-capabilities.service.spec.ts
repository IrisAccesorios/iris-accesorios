import { Global, Module } from '@nestjs/common';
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
import { WOMPI_APLICATIVO_FIXTURE } from '../contracts/__fixtures__/wompi-openapi.fixtures';
import { WompiAplicativoResponse } from '../contracts/wompi-external.dtos';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { WompiCapabilitiesErrorCode } from './wompi-capabilities.errors';
import { WompiCapabilitiesService } from './wompi-capabilities.service';
import { WompiCapabilitiesClock } from './wompi-capabilities.types';

function createMockConfigService(
  values: Record<string, unknown>,
): ConfigService {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('WompiCapabilitiesService (BE-WOMPI-05)', () => {
  const baseEnabledTestEnv: Record<string, unknown> = {
    NODE_ENV: 'development',
    WOMPI_ENABLED: 'true',
    WOMPI_ENV: 'test',
    WOMPI_CLIENT_ID: '11111111-1111-4111-8111-111111111111',
    WOMPI_CLIENT_SECRET: 'super_secret_capabilities_never_cache_999',
    WOMPI_API_URL: 'https://api.wompi.sv',
    WOMPI_TOKEN_URL: 'https://id.wompi.sv/connect/token',
    WOMPI_WEBHOOK_URL: 'http://localhost:3000/api/v1/payments/wompi/webhook',
    WOMPI_REDIRECT_URL: 'http://localhost:5173/checkout/resultado',
    WOMPI_RETURN_URL: 'http://localhost:5173/checkout',
    WOMPI_CAPABILITIES_CACHE_TTL_SECONDS: '300',
  };

  function createHarness(
    envOverrides: Record<string, unknown> = {},
    aplicativoImpl?: () => Promise<WompiAplicativoResponse>,
    initialNowMs = 1_700_000_000_000,
  ) {
    let nowMs = initialNowMs;
    const clock: WompiCapabilitiesClock = {
      now: () => nowMs,
    };
    const wompiConfig = new WompiConfigService(
      createMockConfigService({ ...baseEnabledTestEnv, ...envOverrides }),
    );
    const getAplicativo = jest.fn(
      aplicativoImpl ?? (async () => ({ ...WOMPI_APLICATIVO_FIXTURE })),
    );
    const wompiHttp = {
      getAplicativo,
    } as unknown as WompiHttpClient;

    const service = new WompiCapabilitiesService(wompiConfig, wompiHttp, clock);

    return {
      service,
      getAplicativo,
      advanceClockMs: (ms: number) => {
        nowMs += ms;
      },
    };
  }

  describe('DI en PaymentsModule con WOMPI_ENABLED=false', () => {
    it('debe resolver WompiCapabilitiesService sin credenciales y reportar estado DISABLED de forma segura', async () => {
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

      const capabilitiesService = moduleRef.get<WompiCapabilitiesService>(
        WompiCapabilitiesService,
      );
      expect(capabilitiesService).toBeInstanceOf(WompiCapabilitiesService);

      await expect(
        capabilitiesService.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_DISABLED,
      });

      const report = await capabilitiesService.getSanitizedCapabilitiesReport();
      expect(report.status).toBe('DISABLED');
      expect(report.verifiedInLive).toBe(false);
      expect(report.enabled).toBe(false);

      await moduleRef.close();
    });
  });

  describe('Consulta GET /Aplicativo, identificación de comercio y fail-closed de ambiente', () => {
    it('debe consultar GET /Aplicativo, identificar comercio sanitizado y validar ambiente coincidente', async () => {
      const { service, getAplicativo } = createHarness({
        WOMPI_EXPECTED_APP_ID: WOMPI_APLICATIVO_FIXTURE.idAplicativo,
      });

      const caps = await service.getCapabilities();
      expect(getAplicativo).toHaveBeenCalledTimes(1);
      expect(caps.merchant).toEqual({
        idAplicativo: '11111111-1111-4111-8111-111111111111',
        nombre: 'Iris Accesorios Test App',
        numeroCuentaMasked: '****5678',
      });
      expect(caps.estaProductivo).toBe(false);
      expect(caps.availableInstallmentTerms).toEqual([3, 6]);
    });

    it('debe rechazar fail-closed cuando estaProductivo contradice WOMPI_ENV', async () => {
      // Caso 1: Iris en test, Wompi responde estaProductivo=true
      const { service: testService } = createHarness(
        { WOMPI_ENV: 'test' },
        async () => ({ ...WOMPI_APLICATIVO_FIXTURE, estaProductivo: true }),
      );
      await expect(
        testService.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_ENVIRONMENT_MISMATCH,
      });

      // Caso 2: Iris en production, Wompi responde estaProductivo=false
      const { service: prodService } = createHarness(
        {
          NODE_ENV: 'production',
          APP_BASE_URL: 'https://api.iris.sv',
          CORS_ORIGINS: 'https://iris.sv',
          WOMPI_ENV: 'production',
          WOMPI_CLIENT_ID: 'prod_client_id_iris',
          WOMPI_CLIENT_SECRET: 'prod_secret_iris_12345',
          WOMPI_WEBHOOK_URL:
            'https://api.iris.sv/api/v1/payments/wompi/webhook',
          WOMPI_REDIRECT_URL: 'https://iris.sv/checkout/resultado',
          WOMPI_RETURN_URL: 'https://iris.sv/checkout',
        },
        async () => ({ ...WOMPI_APLICATIVO_FIXTURE, estaProductivo: false }),
      );
      await expect(
        prodService.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_ENVIRONMENT_MISMATCH,
      });
    });

    it('debe rechazar fail-closed si falta estaProductivo, si falla GET /Aplicativo o si no coincide WOMPI_EXPECTED_APP_ID', async () => {
      const { service: missingEnvSvc } = createHarness({}, async () => ({
        ...WOMPI_APLICATIVO_FIXTURE,
        estaProductivo: undefined,
      }));
      await expect(
        missingEnvSvc.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_INVALID_ENVIRONMENT,
      });

      const { service: timeoutSvc } = createHarness({}, async () => {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_TIMEOUT,
          'Timeout en GET /Aplicativo',
          { retryable: true, ambiguous: false },
        );
      });
      await expect(
        timeoutSvc.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_CAPABILITIES_UNAVAILABLE,
      });

      const { service: wrongAppSvc } = createHarness({
        WOMPI_EXPECTED_APP_ID: '99999999-9999-4999-8999-999999999999',
      });
      await expect(
        wrongAppSvc.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_APP_ID_MISMATCH,
      });
    });
  });

  describe('Intersección estricta, defaults seguros, regla de no-vacío y cuotas', () => {
    it('debe mantener Puntos, QuickPay, Bitcoin y Cuotas en false por defecto aunque GET /Aplicativo devuelva true', async () => {
      const { service } = createHarness();
      const policy = await service.resolveAuthorizedPaymentPolicy();

      expect(policy.formaPago).toEqual({
        permitirTarjetaCreditoDebido: true,
        permitirPagoConPuntoAgricola: false,
        permitirPagoEnCuotasAgricola: false,
        permitirPagoEnBitcoin: false,
        permitePagoQuickPay: false,
      });
      expect(policy.maxAuthorizedInstallments).toBeNull();
    });

    it('debe activar Puntos, QuickPay o Bitcoin solo con aprobación comercial explícita AND capacidad activa en Wompi', async () => {
      // Iris aprueba todos, pero Wompi tiene Bitcoin=false
      const { service } = createHarness(
        {
          WOMPI_ALLOW_CARD: 'true',
          WOMPI_ALLOW_PUNTOS_AGRICOLA: 'true',
          WOMPI_ALLOW_QUICKPAY: 'true',
          WOMPI_ALLOW_BITCOIN: 'true',
        },
        async () => ({
          ...WOMPI_APLICATIVO_FIXTURE,
          aplicaPagoConPuntos: true,
          aplicaPagoConQuickPay: true,
          aplicaPagoConBitcoin: false,
        }),
      );

      const policy = await service.resolveAuthorizedPaymentPolicy();
      expect(policy.formaPago).toEqual({
        permitirTarjetaCreditoDebido: true,
        permitirPagoConPuntoAgricola: true,
        permitirPagoEnCuotasAgricola: false,
        permitirPagoEnBitcoin: false, // Intersección: Wompi=false -> false
        permitePagoQuickPay: true,
      });
    });

    it('debe rechazar cuando ningún método de pago queda habilitado en formaPago', async () => {
      const { service } = createHarness({
        WOMPI_ALLOW_CARD: 'false',
        WOMPI_ALLOW_PUNTOS_AGRICOLA: 'false',
        WOMPI_ALLOW_CUOTAS_AGRICOLA: 'false',
        WOMPI_ALLOW_BITCOIN: 'false',
        WOMPI_ALLOW_QUICKPAY: 'false',
      });

      await expect(service.assertReadyForLinkCreation()).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_NO_PAYMENT_METHODS_ENABLED,
      });
    });

    it('debe validar cuotasDisponibles y rechazar cantidadMaximaCuotas o selecciones fuera de rango', async () => {
      // Caso 1: WOMPI_MAX_INSTALLMENTS=12 cuando Wompi solo soporta [3, 6] -> error
      const { service: invalidMaxSvc } = createHarness({
        WOMPI_ALLOW_CUOTAS_AGRICOLA: 'true',
        WOMPI_MAX_INSTALLMENTS: '12',
      });
      await expect(
        invalidMaxSvc.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
      });

      // Caso 2: WOMPI_ALLOW_CUOTAS_AGRICOLA=true pero cuotasDisponibles=[] -> error
      const { service: emptyTermsSvc } = createHarness(
        { WOMPI_ALLOW_CUOTAS_AGRICOLA: 'true' },
        async () => ({ ...WOMPI_APLICATIVO_FIXTURE, cuotasDisponibles: [] }),
      );
      await expect(
        emptyTermsSvc.assertReadyForLinkCreation(),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
      });

      // Caso 3: Configuración válida [3, 6] con max=6 -> acepta 3 y 6, rechaza 9 o 12
      const { service: validCuotasSvc } = createHarness({
        WOMPI_ALLOW_CUOTAS_AGRICOLA: 'true',
        WOMPI_MAX_INSTALLMENTS: '6',
      });
      const authorized = await validCuotasSvc.assertReadyForLinkCreation(6);
      expect(authorized.formaPago.permitirPagoEnCuotasAgricola).toBe(true);
      expect(authorized.maxAuthorizedInstallments).toBe(6);

      await expect(
        validCuotasSvc.assertReadyForLinkCreation(12),
      ).rejects.toMatchObject({
        code: WompiCapabilitiesErrorCode.WOMPI_INVALID_INSTALLMENTS_SELECTION,
      });
    });
  });

  describe('Serialización exacta de matriz formaPago (5 booleanos Wompi SV)', () => {
    it('debe serializar exactamente las 5 llaves oficiales de Wompi SV sin typos ni llaves extra', async () => {
      const { service } = createHarness();
      const policy = await service.resolveAuthorizedPaymentPolicy();
      const serialized = JSON.parse(JSON.stringify(policy.formaPago)) as Record<
        string,
        unknown
      >;

      expect(Object.keys(serialized)).toEqual([
        'permitirTarjetaCreditoDebido',
        'permitirPagoConPuntoAgricola',
        'permitirPagoEnCuotasAgricola',
        'permitirPagoEnBitcoin',
        'permitePagoQuickPay',
      ]);
      expect(serialized).not.toHaveProperty('permitirTarjetaCreditoDebito');
      expect(serialized).not.toHaveProperty('permitirPagoQuickPay');

      for (const val of Object.values(serialized)) {
        expect(typeof val).toBe('boolean');
      }
      expect(Object.values(serialized).some(Boolean)).toBe(true);
    });
  });

  describe('Caché breve sin secretos e invalidación ante cambio de credenciales', () => {
    it('debe reutilizar la caché antes del TTL, refrescar al expirar y no almacenar secretos', async () => {
      const { service, getAplicativo, advanceClockMs } = createHarness({
        WOMPI_CAPABILITIES_CACHE_TTL_SECONDS: '300',
      });

      const first = await service.getCapabilities();
      expect(getAplicativo).toHaveBeenCalledTimes(1);

      // t + 299s -> reutiliza caché
      advanceClockMs(299_000);
      const second = await service.getCapabilities();
      expect(getAplicativo).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);

      // Verificar que no haya secretos ni cuenta sin enmascarar en caché ni reporte
      const serializedCache = JSON.stringify(first);
      expect(serializedCache).not.toContain(
        String(baseEnabledTestEnv.WOMPI_CLIENT_SECRET),
      );
      expect(serializedCache).not.toContain('000012345678');

      const report = await service.getSanitizedCapabilitiesReport();
      expect(report.status).toBe('VERIFIED');
      expect(report.verifiedInLive).toBe(true);
      expect(JSON.stringify(report)).not.toContain(
        String(baseEnabledTestEnv.WOMPI_CLIENT_SECRET),
      );

      // t + 300s -> expira y vuelve a consultar GET /Aplicativo
      advanceClockMs(1_000);
      await service.getCapabilities();
      expect(getAplicativo).toHaveBeenCalledTimes(2);
    });

    it('debe invalidar automáticamente la caché cuando cambian credenciales o configuración', async () => {
      const dynamicEnv: Record<string, unknown> = { ...baseEnabledTestEnv };
      const configService = createMockConfigService(dynamicEnv);
      const getAplicativo = jest.fn(async () => ({
        ...WOMPI_APLICATIVO_FIXTURE,
      }));
      const clock: WompiCapabilitiesClock = { now: () => 1_700_000_000_000 };

      // En NestJS ConfigService se lee al construir WompiConfigService; simulamos cambio de configuración
      // verificando cambio de huella cuando cambia WompiConfigService o al limpiar caché.
      const wompiConfig = new WompiConfigService(configService);
      const service = new WompiCapabilitiesService(
        wompiConfig,
        { getAplicativo } as unknown as WompiHttpClient,
        clock,
      );

      await service.getCapabilities();
      expect(getAplicativo).toHaveBeenCalledTimes(1);

      // Simulamos rotación explícita de huella de configuración (como ocurriría al recargar config)
      jest
        .spyOn(wompiConfig, 'getCapabilitiesCacheFingerprint')
        .mockReturnValue('new-rotated-fingerprint-sha256');

      await service.getCapabilities();
      expect(getAplicativo).toHaveBeenCalledTimes(2);
    });
  });
});
