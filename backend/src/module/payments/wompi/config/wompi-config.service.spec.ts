import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeliveryType } from '../../../orders/enums/delivery-type.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { EcommercePaymentMethodPolicy } from '../policies/ecommerce-payment-method.policy';
import { TargetEcommercePaymentMethod } from '../policies/ecommerce-payment-method.policy';
import { WompiConfigService } from './wompi-config.service';
import { WompiEnvironment } from './wompi-env.validators';

function createMockConfigService(
  values: Record<string, unknown>,
): ConfigService {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('WompiConfigService & Fail-Safe Policy (BE-WOMPI-02)', () => {
  describe('Inicialización por defecto con WOMPI_ENABLED=false', () => {
    it('debe inicializar sin credenciales ni URLs externas cuando WOMPI_ENABLED=false', () => {
      const configService = createMockConfigService({
        WOMPI_ENABLED: 'false',
      });
      const wompiConfig = new WompiConfigService(configService);

      expect(wompiConfig.isEnabled()).toBe(false);
      expect(wompiConfig.getEnvironment()).toBe(WompiEnvironment.TEST);
      expect(wompiConfig.isProductionEnvironment()).toBe(false);
      expect(wompiConfig.getExpectedEstaProductivo()).toBe(false);
      expect(wompiConfig.isPayAtStoreEnabled()).toBe(false);
      expect(wompiConfig.getEndpoints()).toEqual({
        apiUrl: 'https://api.wompi.sv',
        tokenUrl: 'https://id.wompi.sv/connect/token',
      });
      expect(wompiConfig.getTimings()).toEqual({
        reservationTtlMinutes: 15,
        reconciliationMarginMinutes: 5,
        httpTimeoutMs: 10000,
      });
      expect(wompiConfig.getCommercialPaymentForms()).toEqual({
        allowCard: true,
        allowPuntosAgricola: false,
        allowCuotasAgricola: false,
        allowBitcoin: false,
        allowQuickpay: false,
      });
      expect(wompiConfig.getAllowedFormasPago()).toEqual(['Tarjeta']);
      expect(wompiConfig.getCredentialsPresence()).toEqual({
        hasClientId: false,
        hasClientSecret: false,
        hasWebhookSecret: false,
      });
      expect(() => wompiConfig.getOAuthClientCredentials()).toThrow(
        /WOMPI_ENABLED=false/,
      );
    });
  });

  describe('Inmutabilidad y protección contra sobrescritura externa', () => {
    it('debe exponer objetos congelados de solo lectura que impiden mutaciones desde DTOs o peticiones', () => {
      const configService = createMockConfigService({
        NODE_ENV: 'production',
        APP_BASE_URL: 'https://api.iris.sv',
        CORS_ORIGINS: 'https://iris.sv',
        WOMPI_ENABLED: 'true',
        WOMPI_ENV: 'production',
        WOMPI_CLIENT_ID: 'iris_prod_client_id_abc',
        WOMPI_CLIENT_SECRET: 'iris_prod_secret_xyz_123456',
        WOMPI_WEBHOOK_URL: 'https://api.iris.sv/api/v1/payments/wompi/webhook',
        WOMPI_REDIRECT_URL: 'https://iris.sv/checkout/resultado',
        WOMPI_RETURN_URL: 'https://iris.sv/checkout',
      });

      const wompiConfig = new WompiConfigService(configService);
      const endpoints = wompiConfig.getEndpoints();
      const irisUrls = wompiConfig.getIrisUrls();
      const timings = wompiConfig.getTimings();

      expect(wompiConfig.isProductionEnvironment()).toBe(true);
      expect(wompiConfig.getExpectedEstaProductivo()).toBe(true);
      expect(Object.isFrozen(endpoints)).toBe(true);
      expect(Object.isFrozen(irisUrls)).toBe(true);
      expect(Object.isFrozen(timings)).toBe(true);

      expect(() => {
        (endpoints as any).apiUrl = 'https://evil-override.com';
      }).toThrow(TypeError);

      expect(() => {
        (irisUrls as any).webhookUrl = 'https://evil-webhook.com/hook';
      }).toThrow(TypeError);

      expect(wompiConfig.getEndpoints().apiUrl).toBe('https://api.wompi.sv');

      const serialized = JSON.stringify(wompiConfig);
      expect(serialized).not.toContain('iris_prod_secret_xyz_123456');
      expect(serialized).not.toContain('iris_prod_client_id_abc');
    });
  });

  describe('Validación fail-fast y protección de secretos en WompiConfigService', () => {
    it('debe fallar sin exponer el secreto cuando WOMPI_ENABLED=true con configuración inválida', () => {
      const secretValue = 'placeholder_secret_no_debe_aparecer';
      const configService = createMockConfigService({
        WOMPI_ENABLED: 'true',
        WOMPI_ENV: 'production',
        WOMPI_CLIENT_ID: 'prod_client_ok',
        WOMPI_CLIENT_SECRET: `test_${secretValue}`,
        WOMPI_WEBHOOK_URL: 'https://iris.sv/api/v1/payments/wompi/webhook',
        WOMPI_REDIRECT_URL: 'https://iris.sv/result',
        WOMPI_RETURN_URL: 'https://iris.sv/checkout',
      });

      let errMsg = '';
      try {
        new WompiConfigService(configService);
      } catch (err) {
        errMsg = (err as Error).message;
      }

      expect(errMsg).toContain('WOMPI_CLIENT_SECRET');
      expect(errMsg).not.toContain(secretValue);
    });
  });

  describe('Política de fallo seguro (WOMPI_ENABLED=false nunca reactiva CARD)', () => {
    it('debe rechazar tanto WOMPI como CARD cuando WOMPI_ENABLED=false', () => {
      const configService = createMockConfigService({
        WOMPI_ENABLED: 'false',
        ECOMMERCE_PAY_AT_STORE_ENABLED: 'false',
      });
      const wompiConfig = new WompiConfigService(configService);
      const policy = new EcommercePaymentMethodPolicy(
        configService,
        wompiConfig,
      );

      expect(policy.isWompiEnabled()).toBe(false);

      // WOMPI deshabilitado de forma segura
      expect(() =>
        policy.assertAllowedForNewCheckout(
          TargetEcommercePaymentMethod.WOMPI,
          DeliveryType.HOME_DELIVERY,
        ),
      ).toThrow(BadRequestException);

      try {
        policy.assertAllowedForNewCheckout(
          TargetEcommercePaymentMethod.WOMPI,
          DeliveryType.HOME_DELIVERY,
        );
      } catch (err) {
        expect((err as BadRequestException).getResponse()).toMatchObject({
          code: 'WOMPI_PAYMENT_DISABLED',
        });
      }

      // CARD NUNCA se reactiva ni se aprueba aunque WOMPI esté apagado
      try {
        policy.assertAllowedForNewCheckout(
          PaymentMethod.CARD,
          DeliveryType.HOME_DELIVERY,
        );
        fail('Se esperaba rechazo permanente de PaymentMethod.CARD');
      } catch (err) {
        expect(err).toBeInstanceOf(BadRequestException);
        expect((err as BadRequestException).getResponse()).toMatchObject({
          code: 'HISTORICAL_PAYMENT_METHOD_DEPRECATED',
        });
      }
    });

    it('debe habilitar WOMPI cuando WOMPI_ENABLED=true manteniendo bloqueado CARD', () => {
      const configService = createMockConfigService({
        NODE_ENV: 'development',
        WOMPI_ENABLED: 'true',
        WOMPI_ENV: 'test',
        WOMPI_CLIENT_ID: 'staging_wompi_client',
        WOMPI_CLIENT_SECRET: 'staging_wompi_secret_12345',
        WOMPI_WEBHOOK_URL:
          'http://localhost:3000/api/v1/payments/wompi/webhook',
        WOMPI_REDIRECT_URL: 'http://localhost:5173/checkout/resultado',
        WOMPI_RETURN_URL: 'http://localhost:5173/checkout',
      });
      const wompiConfig = new WompiConfigService(configService);
      const policy = new EcommercePaymentMethodPolicy(
        configService,
        wompiConfig,
      );

      expect(
        policy.assertAllowedForNewCheckout(
          TargetEcommercePaymentMethod.WOMPI,
          DeliveryType.HOME_DELIVERY,
        ),
      ).toBe(TargetEcommercePaymentMethod.WOMPI);

      expect(() =>
        policy.assertAllowedForNewCheckout(
          PaymentMethod.CARD,
          DeliveryType.HOME_DELIVERY,
        ),
      ).toThrow(BadRequestException);
    });
  });
});
