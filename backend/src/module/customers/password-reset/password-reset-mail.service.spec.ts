import { Logger } from '@nestjs/common';
import { PasswordResetMailService } from './password-reset-mail.service';
import { ConfigService } from '@nestjs/config';

function makeService(mode: string, overrides: Record<string, unknown> = {}) {
  const config: Record<string, unknown> = {
    ECOMMERCE_RESET_MAIL_MODE: mode,
    RESEND_API_KEY: 'test-not-real',
    MAILGUN_API_KEY: 'key-test-not-real',
    MAILGUN_DOMAIN: 'mg.irisaccesorios.test',
    MAILGUN_REGION: 'US',
    MAIL_FROM: 'Iris Accesorios <notificaciones@example.com>',
    RESET_MAIL_TIMEOUT_MS: 1000,
    ...overrides,
  };
  return new PasswordResetMailService({
    get: (key: string, fallback?: unknown) => config[key] ?? fallback,
  } as unknown as ConfigService);
}
describe('Customer OTP mail transport / BE-AUTH/MAIL 05-07,11', () => {
  const original = global.fetch;
  afterEach(() => {
    global.fetch = original;
    jest.restoreAllMocks();
  });
  it('mock and disabled mode never call network', async () => {
    const network = jest.fn();
    global.fetch = network as any;
    expect(
      (await makeService('mock').sendOtp('a@example.com', '000001')).accepted,
    ).toBe(true);
    expect(
      (await makeService('disabled').sendOtp('a@example.com', '000001'))
        .accepted,
    ).toBe(false);
    expect(network).not.toHaveBeenCalled();
  });
  it('handles provider accepted with provider id', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'id_123' }),
    }) as any;
    const result = await makeService('resend').sendOtp(
      'buyer@example.com',
      '000001',
    );
    expect(result).toEqual({
      accepted: true,
      certainFailure: false,
      providerMessageId: 'id_123',
    });
    const opts = (global.fetch as jest.Mock).mock.calls[0][1];
    expect(opts.body).toContain('000001');
    expect(opts.body).toContain('Iris Accesorios');
    expect(opts.body).not.toMatch(/woden/i);
    expect(opts.method).toBe('POST');
  });
  it('classifies permanent 400 vs ambiguous 429 and 500', async () => {
    for (const [status, certainFailure] of [
      [400, true],
      [429, false],
      [500, false],
    ] as const) {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status }) as any;
      expect(
        await makeService('resend').sendOtp('buyer@example.com', '123456'),
      ).toEqual({ accepted: false, certainFailure });
    }
  });
  it('fails closed without configuration and does not call network', async () => {
    global.fetch = jest.fn() as any;
    const result = await makeService('resend', { RESEND_API_KEY: '' }).sendOtp(
      'buyer@example.com',
      '123456',
    );
    expect(result).toEqual({ accepted: false, certainFailure: true });
    expect(global.fetch).not.toHaveBeenCalled();
  });
  it('treats timeouts/network exceptions as unknown delivery', async () => {
    global.fetch = jest
      .fn()
      .mockRejectedValue(new Error('network offline')) as any;
    expect(
      await makeService('resend').sendOtp('buyer@example.com', '123456'),
    ).toEqual({ accepted: false, certainFailure: false });
  });

  describe('BE-IN/MAIL-01: Adaptador Mailgun con fetch y FormData nativos', () => {
    it('construye URL regional (US, EU, AU), Authorization Basic, redirect=error y FormData sin tracking conservando ceros iniciales del OTP', async () => {
      const regions: Array<[string, string]> = [
        ['US', 'https://api.mailgun.net/v3/mg.irisaccesorios.test/messages'],
        ['EU', 'https://api.eu.mailgun.net/v3/mg.irisaccesorios.test/messages'],
        ['AU', 'https://api.au.mailgun.net/v3/mg.irisaccesorios.test/messages'],
      ];

      for (const [region, expectedUrl] of regions) {
        const fetchMock = jest.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            id: '<20261129.mailgun-msg@mg.irisaccesorios.test>',
            message: 'Queued. Thank you.',
          }),
        });
        global.fetch = fetchMock as typeof fetch;

        const result = await makeService('mailgun', {
          MAILGUN_REGION: region,
          MAILGUN_API_KEY: 'secret-mg-key-123',
        }).sendOtp('buyer@example.com', '004219');

        expect(result).toEqual({
          accepted: true,
          certainFailure: false,
          providerMessageId: '<20261129.mailgun-msg@mg.irisaccesorios.test>',
        });

        const [calledUrl, init] = fetchMock.mock.calls[0] as [
          string,
          RequestInit,
        ];
        expect(calledUrl).toBe(expectedUrl);
        expect(init.method).toBe('POST');
        expect(init.redirect).toBe('error');

        const headers = init.headers as Record<string, string>;
        const expectedAuth = `Basic ${Buffer.from('api:secret-mg-key-123').toString('base64')}`;
        expect(headers.Authorization).toBe(expectedAuth);
        expect(headers['Content-Type']).toBeUndefined();

        expect(init.body).toBeInstanceOf(FormData);
        const fd = init.body as FormData;
        expect(fd.get('from')).toBe(
          'Iris Accesorios <notificaciones@example.com>',
        );
        expect(fd.get('to')).toBe('buyer@example.com');
        expect(fd.get('subject')).toContain('Iris Accesorios');
        expect(fd.get('text')).toContain('004219');
        expect(fd.get('text')).toContain('15 minutos');
        expect(fd.get('html')).toContain('004219');
        expect(fd.get('o:tracking')).toBe('no');
        expect(fd.get('o:tracking-clicks')).toBe('no');
        expect(fd.get('o:tracking-opens')).toBe('no');
      }
    });

    it('normaliza respuestas 2xx (límite 120 chars en id, 2xx sin id válido y JSON inválido)', async () => {
      const longId = `<${'a'.repeat(150)}>`;
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: longId }),
      }) as typeof fetch;

      const longIdResult = await makeService('mailgun').sendOtp(
        'buyer@example.com',
        '004219',
      );
      expect(longIdResult.accepted).toBe(true);
      expect(longIdResult.certainFailure).toBe(false);
      expect(longIdResult.providerMessageId).toHaveLength(120);

      for (const responseMock of [
        { ok: true, status: 200, json: async () => ({ message: 'Queued' }) },
        { ok: true, status: 200, json: async () => ({ id: '   ' }) },
        {
          ok: true,
          status: 202,
          json: async () => {
            throw new SyntaxError('Unexpected token');
          },
        },
      ]) {
        global.fetch = jest
          .fn()
          .mockResolvedValue(responseMock) as typeof fetch;
        expect(
          await makeService('mailgun').sendOtp('buyer@example.com', '004219'),
        ).toEqual({ accepted: false, certainFailure: false });
      }
    });

    it('clasifica 400/401/403/404 como certainFailure=true y 408/429/5xx/timeout/red como unknown sin exponer secretos en logs', async () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

      for (const status of [400, 401, 403, 404]) {
        global.fetch = jest.fn().mockResolvedValue({
          ok: false,
          status,
        }) as typeof fetch;

        expect(
          await makeService('mailgun', {
            MAILGUN_API_KEY: 'super-secret-mg-api-key',
          }).sendOtp('buyer@example.com', '004219'),
        ).toEqual({ accepted: false, certainFailure: true });
      }

      for (const status of [408, 429, 500, 502, 503, 418]) {
        global.fetch = jest.fn().mockResolvedValue({
          ok: false,
          status,
        }) as typeof fetch;

        expect(
          await makeService('mailgun', {
            MAILGUN_API_KEY: 'super-secret-mg-api-key',
          }).sendOtp('buyer@example.com', '004219'),
        ).toEqual({ accepted: false, certainFailure: false });
      }

      const clearTimeoutSpy = jest.spyOn(global, 'clearTimeout');
      global.fetch = jest.fn().mockRejectedValue(
        Object.assign(new Error('The operation was aborted'), {
          name: 'AbortError',
        }),
      ) as typeof fetch;

      expect(
        await makeService('mailgun', {
          MAILGUN_API_KEY: 'super-secret-mg-api-key',
          RESET_MAIL_TIMEOUT_MS: 2500,
        }).sendOtp('buyer@example.com', '004219'),
      ).toEqual({ accepted: false, certainFailure: false });
      expect(clearTimeoutSpy).toHaveBeenCalled();

      global.fetch = jest
        .fn()
        .mockRejectedValue(
          new Error('ECONNRESET buyer@example.com 004219'),
        ) as typeof fetch;

      expect(
        await makeService('mailgun', {
          MAILGUN_API_KEY: 'super-secret-mg-api-key',
        }).sendOtp('buyer@example.com', '004219'),
      ).toEqual({ accepted: false, certainFailure: false });

      const allWarnLogs = warnSpy.mock.calls
        .map((call) => call.join(' '))
        .join('\n');
      expect(allWarnLogs).not.toContain('super-secret-mg-api-key');
      expect(allWarnLogs).not.toContain('buyer@example.com');
      expect(allWarnLogs).not.toContain('004219');
    });

    it('rechaza sin llamar fetch ante región/dominio/API key/remitente/destinatario inválido (incluyendo CR/LF)', async () => {
      const fetchMock = jest.fn();
      global.fetch = fetchMock as typeof fetch;
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

      const invalidCases: Array<[Record<string, unknown>, string]> = [
        [{ MAILGUN_REGION: 'CA' }, 'buyer@example.com'],
        [{ MAILGUN_DOMAIN: 'mg.example.com/v3/hack' }, 'buyer@example.com'],
        [{ MAILGUN_DOMAIN: 'invalid domain' }, 'buyer@example.com'],
        [{ MAILGUN_API_KEY: '   ' }, 'buyer@example.com'],
        [{ MAIL_FROM: 'not-an-email' }, 'buyer@example.com'],
        [{ MAIL_FROM: 'Bad\r\n <a@example.com>' }, 'buyer@example.com'],
        [{}, 'buyer@example.com\r\nBcc: evil@example.com'],
        [{}, 'buyer@example.com\n'],
      ];

      for (const [overrides, recipient] of invalidCases) {
        const result = await makeService('mailgun', {
          MAILGUN_API_KEY: 'secret-never-logged',
          ...overrides,
        }).sendOtp(recipient, '004219');
        expect(result).toEqual({ accepted: false, certainFailure: true });
      }

      expect(
        await makeService('unknown-provider').sendOtp(
          'buyer@example.com',
          '004219',
        ),
      ).toEqual({ accepted: false, certainFailure: true });

      expect(fetchMock).not.toHaveBeenCalled();

      const logsText = warnSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logsText).not.toContain('secret-never-logged');
      expect(logsText).not.toContain('buyer@example.com');
      expect(logsText).not.toContain('004219');
    });
  });
});
