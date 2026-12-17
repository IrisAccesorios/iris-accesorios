import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

@Injectable()
export class PasswordResetCryptoService {
  constructor(private readonly config: ConfigService) {}
  private key(): string {
    const key = this.config.get<string>('OTP_HMAC_SECRET') || '';
    if (Buffer.byteLength(key, 'utf8') < 32) {
      throw new ServiceUnavailableException({
        code: 'RESET_NOT_CONFIGURED',
        message: 'Recuperación temporalmente no disponible',
      });
    }
    return key;
  }
  generateOtp(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }
  isOtp(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9]{6}$/.test(value);
  }
  computeMac(challengeId: string, otp: string): string {
    return createHmac('sha256', this.key())
      .update(`otp:v1:${challengeId}:${otp}`)
      .digest('hex');
  }
  verifyMac(challengeId: string, otp: string, knownMac: string): boolean {
    if (!this.isOtp(otp) || !/^[a-f0-9]{64}$/.test(knownMac)) return false;
    return timingSafeEqual(
      Buffer.from(this.computeMac(challengeId, otp), 'hex'),
      Buffer.from(knownMac, 'hex'),
    );
  }
  issueGrant(): string {
    return randomBytes(32).toString('base64url');
  }
  isGrant(value: unknown): value is string {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
  }
  hashGrant(grant: string): string {
    return createHash('sha256').update(grant).digest('hex');
  }
  opaqueKey(purpose: string, value: string): string {
    return createHmac('sha256', this.key())
      .update(`${purpose}:${value}`)
      .digest('hex');
  }
}
