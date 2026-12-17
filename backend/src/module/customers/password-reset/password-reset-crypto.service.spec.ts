import { ConfigService } from '@nestjs/config';
import { PasswordResetCryptoService } from './password-reset-crypto.service';
import { renderCustomerResetOtpEmail } from './customer-reset-otp.template';

describe('Customer OTP cryptography / BE-AUTH/MAIL 07-08,13', () => {
  const make = (key = 'a'.repeat(64)) =>
    new PasswordResetCryptoService({
      get: () => key,
    } as unknown as ConfigService);

  it('generates exactly six numeric ASCII characters', () => {
    const service = make();
    for (let i = 0; i < 500; i++)
      expect(service.generateOtp()).toMatch(/^[0-9]{6}$/);
  });
  it('preserves leading zeros, rejects numbers and malformed OTPs', () => {
    const service = make();
    expect(service.isOtp('000001')).toBe(true);
    expect(service.isOtp(123456)).toBe(false);
    expect(service.isOtp('00001')).toBe(false);
    expect(service.isOtp('000001 ')).toBe(false);
  });
  it('ties HMAC to challenge id and rejects altered codes, MACs and secrets', () => {
    const service = make();
    const mac = service.computeMac('challenge-a', '008900');
    expect(mac).toMatch(/^[0-9a-f]{64}$/);
    expect(service.verifyMac('challenge-a', '008900', mac)).toBe(true);
    expect(service.verifyMac('challenge-b', '008900', mac)).toBe(false);
    expect(service.verifyMac('challenge-a', '008901', mac)).toBe(false);
    expect(service.verifyMac('challenge-a', '008900', 'invalid')).toBe(false);
    expect(make('b'.repeat(64)).computeMac('challenge-a', '008900')).not.toBe(
      mac,
    );
  });
  it('rejects weak/empty HMAC configuration', () => {
    expect(() => make('weak').computeMac('a', '123456')).toThrow();
  });
  it('generates opaque 256-bit grants, with distinct SHA-256 hashes', () => {
    const service = make();
    const grants = new Set(
      Array.from({ length: 100 }, () => service.issueGrant()),
    );
    expect(grants.size).toBe(100);
    for (const g of grants) {
      expect(service.isGrant(g)).toBe(true);
      expect(Buffer.from(g, 'base64url').length).toBe(32);
      expect(service.hashGrant(g)).toMatch(/^[0-9a-f]{64}$/);
    }
  });
  it.each(['000001', '008900', '999999'])(
    'renders matching HTML and plain text, preserving %s',
    (otp) => {
      const rendered = renderCustomerResetOtpEmail(otp);
      expect(rendered.html).toContain(otp);
      expect(rendered.text).toContain(otp);
      expect(rendered.text).toContain('15 minutos');
      expect(rendered.html).not.toContain('resetAuthorization');
      expect(rendered.html).not.toContain('passwordHash');
    },
  );
});
