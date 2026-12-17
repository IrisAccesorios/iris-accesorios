import { validate } from './env.validation';
import { WompiEnvironment } from './module/payments/wompi/config/wompi-env.validators';

describe('env.validation (BE-WOMPI-02)', () => {
  const baseRequiredEnv: Record<string, unknown> = {
    PORT: '3000',
    DB_HOST: 'localhost',
    DB_PORT: '5432',
    DB_USERNAME: 'postgres',
    DB_PASSWORD: 'local_dev_db_password',
    DB_NAME: 'iris_db',
    JWT_SECRET: 'local_dev_jwt_secret_at_least_32_chars',
    JWT_EXPIRES_IN: '15m',
    JWT_REFRESH_SECRET: 'local_dev_refresh_secret_at_least_32_chars',
    JWT_REFRESH_EXPIRES_IN: '7d',
  };

  const validEnabledTestEnv: Record<string, unknown> = {
    ...baseRequiredEnv,
    NODE_ENV: 'development',
    APP_BASE_URL: 'https://api-staging.iris.sv',
    CORS_ORIGINS: 'https://tienda-staging.iris.sv',
    WOMPI_ENABLED: 'true',
    WOMPI_ENV: 'test',
    WOMPI_CLIENT_ID: 'iris_wompi_app_id_valido',
    WOMPI_CLIENT_SECRET: 'iris_wompi_secret_super_valido_987654',
    WOMPI_API_URL: 'https://api.wompi.sv',
    WOMPI_TOKEN_URL: 'https://id.wompi.sv/connect/token',
    WOMPI_WEBHOOK_URL:
      'https://api-staging.iris.sv/api/v1/payments/wompi/webhook',
    WOMPI_REDIRECT_URL: 'https://tienda-staging.iris.sv/checkout/resultado',
    WOMPI_RETURN_URL: 'https://tienda-staging.iris.sv/checkout',
  };

  describe('Feature flag WOMPI_ENABLED y arranque sin credenciales', () => {
    it('debe validar exitosamente cuando WOMPI_ENABLED no está definido (default false) sin credenciales de Wompi', () => {
      const result = validate({ ...baseRequiredEnv });

      expect(result.WOMPI_ENABLED).toBe(false);
      expect(result.WOMPI_ENV).toBe(WompiEnvironment.TEST);
      expect(result.WOMPI_API_URL).toBe('https://api.wompi.sv');
      expect(result.WOMPI_TOKEN_URL).toBe('https://id.wompi.sv/connect/token');
      expect(result.WOMPI_RESERVATION_TTL_MINUTES).toBe(15);
      expect(result.WOMPI_LINK_GRACE_MINUTES).toBe(5);
      expect(result.WOMPI_HTTP_TIMEOUT_MS).toBe(10000);
      expect(result.ECOMMERCE_PAY_AT_STORE_ENABLED).toBe(false);
      expect(result.WOMPI_ALLOW_CARD).toBe(true);
      expect(result.WOMPI_ALLOW_PUNTOS_AGRICOLA).toBe(false);
      expect(result.WOMPI_ALLOW_CUOTAS_AGRICOLA).toBe(false);
      expect(result.WOMPI_ALLOW_BITCOIN).toBe(false);
      expect(result.WOMPI_ALLOW_QUICKPAY).toBe(false);
    });

    it('debe interpretar estrictamente el string "false" como booleano false sin caer en coerción implícita a true', () => {
      const result = validate({
        ...baseRequiredEnv,
        WOMPI_ENABLED: 'false',
        ECOMMERCE_PAY_AT_STORE_ENABLED: 'false',
        WOMPI_ALLOW_CARD: 'false',
      });

      expect(result.WOMPI_ENABLED).toBe(false);
      expect(result.ECOMMERCE_PAY_AT_STORE_ENABLED).toBe(false);
      expect(result.WOMPI_ALLOW_CARD).toBe(false);
    });

    it('debe rechazar valores ambiguos en WOMPI_ENABLED como "1" o "yes"', () => {
      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_ENABLED: '1' }),
      ).toThrow(/WOMPI_ENABLED/);

      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_ENABLED: 'yes' }),
      ).toThrow(/WOMPI_ENABLED/);
    });
  });

  describe('Credenciales requeridas cuando WOMPI_ENABLED=true y sanitización de secretos', () => {
    it('debe aceptar configuración válida cuando WOMPI_ENABLED=true', () => {
      const result = validate(validEnabledTestEnv);
      expect(result.WOMPI_ENABLED).toBe(true);
      expect(result.WOMPI_ENV).toBe(WompiEnvironment.TEST);
    });

    it('debe rechazar el arranque si falta WOMPI_CLIENT_ID o WOMPI_CLIENT_SECRET cuando WOMPI_ENABLED=true', () => {
      const withoutClientId = { ...validEnabledTestEnv };
      delete withoutClientId.WOMPI_CLIENT_ID;
      expect(() => validate(withoutClientId)).toThrow(/WOMPI_CLIENT_ID/);

      const withoutSecret = { ...validEnabledTestEnv };
      delete withoutSecret.WOMPI_CLIENT_SECRET;
      expect(() => validate(withoutSecret)).toThrow(/WOMPI_CLIENT_SECRET/);
    });

    it('debe rechazar secretos vacíos o placeholders y NUNCA exponer su valor en el mensaje de error', () => {
      const secretPlaceholder = 'tu_client_secret_placeholder_no_exponer';
      let capturedError = '';
      try {
        validate({
          ...validEnabledTestEnv,
          WOMPI_CLIENT_SECRET: secretPlaceholder,
        });
      } catch (err) {
        capturedError = (err as Error).message;
      }

      expect(capturedError).toContain('WOMPI_CLIENT_SECRET');
      expect(capturedError).not.toContain(secretPlaceholder);

      const testPrefixedSecret = 'sk_test_never_leak_this_secret_999';
      let prodError = '';
      try {
        validate({
          ...validEnabledTestEnv,
          NODE_ENV: 'production',
          WOMPI_ENV: 'production',
          WOMPI_CLIENT_ID: 'prod_client_id_ok',
          WOMPI_CLIENT_SECRET: testPrefixedSecret,
        });
      } catch (err) {
        prodError = (err as Error).message;
      }

      expect(prodError).toContain('WOMPI_CLIENT_SECRET');
      expect(prodError).not.toContain(testPrefixedSecret);
    });
  });

  describe('Endpoints oficiales de Wompi (HTTPS y allowlist de hosts)', () => {
    it('debe rechazar http://, credenciales embebidas, IPs y hosts no autorizados en WOMPI_API_URL y WOMPI_TOKEN_URL', () => {
      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_API_URL: 'http://api.wompi.sv',
        }),
      ).toThrow(/WOMPI_API_URL/);

      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_API_URL: 'https://evil-gateway.com',
        }),
      ).toThrow(/WOMPI_API_URL/);

      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_API_URL: 'https://user:pass@api.wompi.sv',
        }),
      ).toThrow(/WOMPI_API_URL/);

      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_API_URL: 'https://192.168.1.50',
        }),
      ).toThrow(/WOMPI_API_URL/);

      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_TOKEN_URL: 'http://id.wompi.sv/connect/token',
        }),
      ).toThrow(/WOMPI_TOKEN_URL/);

      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_TOKEN_URL: 'https://auth.attacker.sv/connect/token',
        }),
      ).toThrow(/WOMPI_TOKEN_URL/);
    });
  });

  describe('URLs propias de Iris (webhook, redirect y retorno)', () => {
    it('debe rechazar URLs faltantes, esquemas peligrosos, rutas de webhook inválidas u orígenes ajenos a Iris', () => {
      expect(() =>
        validate({
          ...validEnabledTestEnv,
          WOMPI_REDIRECT_URL: 'javascript:alert(1)',
        }),
      ).toThrow(/WOMPI_REDIRECT_URL/);

      expect(() =>
        validate({
          ...validEnabledTestEnv,
          WOMPI_RETURN_URL: 'https://phishing-externo.com/checkout',
        }),
      ).toThrow(/WOMPI_RETURN_URL/);

      expect(() =>
        validate({
          ...validEnabledTestEnv,
          WOMPI_WEBHOOK_URL:
            'https://otro-dominio.com/api/v1/payments/wompi/webhook',
        }),
      ).toThrow(/WOMPI_WEBHOOK_URL/);

      expect(() =>
        validate({
          ...validEnabledTestEnv,
          WOMPI_WEBHOOK_URL: 'https://api-staging.iris.sv/ruta-equivocada',
        }),
      ).toThrow(/WOMPI_WEBHOOK_URL/);
    });

    it('debe permitir http://localhost solo en desarrollo local no productivo y rechazarlo en producción', () => {
      const localResult = validate({
        ...validEnabledTestEnv,
        NODE_ENV: 'development',
        WOMPI_ENV: 'test',
        WOMPI_WEBHOOK_URL:
          'http://localhost:3000/api/v1/payments/wompi/webhook',
        WOMPI_REDIRECT_URL: 'http://localhost:5173/checkout/resultado',
        WOMPI_RETURN_URL: 'http://localhost:5173/checkout',
      });
      expect(localResult.WOMPI_ENABLED).toBe(true);

      expect(() =>
        validate({
          ...validEnabledTestEnv,
          NODE_ENV: 'production',
          WOMPI_ENV: 'production',
          WOMPI_WEBHOOK_URL:
            'http://localhost:3000/api/v1/payments/wompi/webhook',
        }),
      ).toThrow(/WOMPI_WEBHOOK_URL/);
    });
  });

  describe('Separación de ambientes test vs production', () => {
    it('debe rechazar NODE_ENV=production con WOMPI_ENV=test por defecto', () => {
      expect(() =>
        validate({
          ...validEnabledTestEnv,
          NODE_ENV: 'production',
          WOMPI_ENV: 'test',
        }),
      ).toThrow(/WOMPI_ENV/);
    });

    it('debe permitir NODE_ENV=production con WOMPI_ENV=test únicamente si WOMPI_ALLOW_SANDBOX_IN_PROD=true y URLs HTTPS propias', () => {
      const staging = validate({
        ...validEnabledTestEnv,
        NODE_ENV: 'production',
        WOMPI_ENV: 'test',
        WOMPI_ALLOW_SANDBOX_IN_PROD: 'true',
      });
      expect(staging.WOMPI_ENV).toBe(WompiEnvironment.TEST);
      expect(staging.WOMPI_ALLOW_SANDBOX_IN_PROD).toBe(true);
    });

    it('debe rechazar prefijos de prueba y endpoint sandbox cuando WOMPI_ENV=production', () => {
      expect(() =>
        validate({
          ...validEnabledTestEnv,
          NODE_ENV: 'production',
          WOMPI_ENV: 'production',
          WOMPI_CLIENT_ID: 'test_client_999',
        }),
      ).toThrow(/WOMPI_CLIENT_ID/);

      expect(() =>
        validate({
          ...validEnabledTestEnv,
          NODE_ENV: 'production',
          WOMPI_ENV: 'production',
          WOMPI_API_URL: 'https://sandbox.api.wompi.sv',
        }),
      ).toThrow(/WOMPI_API_URL/);
    });
  });

  describe('Tiempos operativos de reserva, margen y timeout', () => {
    it('debe rechazar valores negativos, cero, decimales, NaN o márgenes contradictorios', () => {
      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_RESERVATION_TTL_MINUTES: '0' }),
      ).toThrow(/WOMPI_RESERVATION_TTL_MINUTES/);

      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_RESERVATION_TTL_MINUTES: '-5' }),
      ).toThrow(/WOMPI_RESERVATION_TTL_MINUTES/);

      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_RESERVATION_TTL_MINUTES: '15.5' }),
      ).toThrow(/WOMPI_RESERVATION_TTL_MINUTES/);

      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_LINK_GRACE_MINUTES: '0' }),
      ).toThrow(/WOMPI_LINK_GRACE_MINUTES/);

      expect(() =>
        validate({ ...baseRequiredEnv, WOMPI_HTTP_TIMEOUT_MS: 'abc' }),
      ).toThrow(/WOMPI_HTTP_TIMEOUT_MS/);

      // Contradicción: margen >= reserva
      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_RESERVATION_TTL_MINUTES: '10',
          WOMPI_LINK_GRACE_MINUTES: '10',
        }),
      ).toThrow(/WOMPI_LINK_GRACE_MINUTES/);

      expect(() =>
        validate({
          ...baseRequiredEnv,
          WOMPI_RESERVATION_TTL_MINUTES: '10',
          WOMPI_LINK_GRACE_MINUTES: '15',
        }),
      ).toThrow(/WOMPI_LINK_GRACE_MINUTES/);
    });
  });
});
