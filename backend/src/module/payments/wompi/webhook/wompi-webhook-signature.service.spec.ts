import { Logger, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import { WompiEnvironment } from '../config/wompi-env.validators';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiWebhookSignatureService } from './wompi-webhook-signature.service';

describe('WompiWebhookSignatureService (BE-WOMPI-22)', () => {
  const prodSecret = 'prod-webhook-secret-998877665544332211';
  const sandboxSecret = 'sandbox-webhook-secret-112233445566778899';

  const makeService = (env: WompiEnvironment, secret: string) => {
    const mockConfig = {
      getWebhookVerificationSecret: jest.fn().mockReturnValue(secret),
      getEnvironment: jest.fn().mockReturnValue(env),
    } as unknown as WompiConfigService;
    return new WompiWebhookSignatureService(mockConfig);
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('acepta firma HMAC-SHA256 válida sobre bytes exactos de rawBody (incluyendo espacios y \\r\\n)', () => {
    const service = makeService(WompiEnvironment.TEST, sandboxSecret);
    const rawBody = Buffer.from(
      '{\r\n  "IdTransaccion": "TX-100",\r\n  "Monto": 44.00\r\n}\n',
      'utf8',
    );
    const validHash = crypto
      .createHmac('sha256', sandboxSecret)
      .update(rawBody)
      .digest('hex')
      .toUpperCase();

    expect(() =>
      service.verifySignatureOrThrow(rawBody, validHash),
    ).not.toThrow();
  });

  it('rechaza si el rawBody fue alterado por un solo espacio o salto de línea usando la firma original', () => {
    const service = makeService(WompiEnvironment.TEST, sandboxSecret);
    const originalBody = Buffer.from(
      '{"IdTransaccion":"TX-100","Monto":44.00}',
      'utf8',
    );
    const alteredBody = Buffer.from(
      '{"IdTransaccion": "TX-100","Monto":44.00}',
      'utf8',
    );
    const validHash = crypto
      .createHmac('sha256', sandboxSecret)
      .update(originalBody)
      .digest('hex');

    expect(() =>
      service.verifySignatureOrThrow(alteredBody, validHash),
    ).toThrow(UnauthorizedException);
  });

  it('rechaza firma ausente, truncada, no hexadecimal o de longitud distinta antes de leer secreto o invocar timingSafeEqual', () => {
    const mockConfig = {
      getWebhookVerificationSecret: jest.fn().mockReturnValue(sandboxSecret),
      getEnvironment: jest.fn().mockReturnValue(WompiEnvironment.TEST),
    } as unknown as WompiConfigService;
    const service = new WompiWebhookSignatureService(mockConfig);
    const rawBody = Buffer.from('{"IdTransaccion":"TX-100"}', 'utf8');

    for (const invalidHeader of [
      undefined,
      null,
      '',
      'abc123',
      'z'.repeat(64),
      'a'.repeat(62),
      'a'.repeat(66),
    ]) {
      expect(() =>
        service.verifySignatureOrThrow(rawBody, invalidHeader),
      ).toThrow(UnauthorizedException);
    }

    expect(mockConfig.getWebhookVerificationSecret).not.toHaveBeenCalled();
  });

  it('rechaza firma generada con secreto de sandbox cuando el ambiente configurado es production', () => {
    const prodService = makeService(WompiEnvironment.PRODUCTION, prodSecret);
    const rawBody = Buffer.from(
      '{"IdTransaccion":"TX-PROD-1","Correo":"cliente@example.com"}',
      'utf8',
    );
    const sandboxSignedHash = crypto
      .createHmac('sha256', sandboxSecret)
      .update(rawBody)
      .digest('hex');

    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    expect(() =>
      prodService.verifySignatureOrThrow(rawBody, sandboxSignedHash),
    ).toThrow(UnauthorizedException);

    const logged = warnSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(logged).not.toContain(prodSecret);
    expect(logged).not.toContain(sandboxSecret);
    expect(logged).not.toContain(sandboxSignedHash);
    expect(logged).not.toContain('cliente@example.com');
  });
});
