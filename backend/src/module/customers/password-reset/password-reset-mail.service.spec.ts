import { PasswordResetMailService } from './password-reset-mail.service';
import { ConfigService } from '@nestjs/config';

function makeService(mode: string, overrides: Record<string, unknown> = {}) {
  const config = {
    ECOMMERCE_RESET_MAIL_MODE: mode,
    RESEND_API_KEY: 'test-not-real',
    MAIL_FROM: 'Iris Accesorios <notificaciones@example.com>',
    RESET_MAIL_TIMEOUT_MS: 1000,
    ...overrides,
  };
  return new PasswordResetMailService({
    get: (key: string, fallback?: unknown) => (config as any)[key] ?? fallback,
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
});
