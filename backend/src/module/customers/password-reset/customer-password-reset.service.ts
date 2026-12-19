import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Customer } from '../entities/customer.entity';
import { EcommerceAuthSession } from '../entities/ecommerce-auth-session.entity';
import { CustomerPasswordResetChallenge } from '../entities/customer-password-reset-challenge.entity';
import { HashService } from '../../auth/services/hash.service';
import { PasswordResetCryptoService } from './password-reset-crypto.service';
import { PasswordResetMailService } from './password-reset-mail.service';
import { PasswordResetLimiterService } from './password-reset-limiter.service';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';

const PUBLIC_MESSAGE =
  'Si el correo corresponde a una cuenta activa, recibirás las instrucciones para recuperar tu contraseña.';
const INVALID_CODE = {
  code: 'INVALID_RESET_CODE',
  message: 'El código no es válido o ha expirado.',
};
const INVALID_GRANT = {
  code: 'INVALID_RESET_AUTHORIZATION',
  message: 'La autorización no es válida o ha expirado.',
};

@Injectable()
export class CustomerPasswordResetService {
  private readonly logger = new Logger(CustomerPasswordResetService.name);
  constructor(
    private readonly db: DataSource,
    @InjectRepository(CustomerPasswordResetChallenge)
    private readonly challenges: Repository<CustomerPasswordResetChallenge>,
    private readonly crypto: PasswordResetCryptoService,
    private readonly mail: PasswordResetMailService,
    private readonly limiter: PasswordResetLimiterService,
    private readonly hash: HashService,
    private readonly config: ConfigService,
  ) {}

  /** 01-11: neutral public response, 15-min OTP, 60-sec durable resend cooldown. */
  async forgotPassword(
    email: string,
    ip: string,
  ): Promise<{ message: string }> {
    const normalizedEmail = email.trim().toLowerCase();
    if (
      this.config.get<string>('ECOMMERCE_RESET_MAIL_MODE', 'disabled') ===
      'disabled'
    ) {
      return { message: PUBLIC_MESSAGE };
    }
    await this.limiter.check('forgot', ip, normalizedEmail);
    const issued = await this.db.transaction(async (manager) => {
      // All operations on one buyer lock Customer first, consistent with reset and refresh.
      const customer = await manager.getRepository(Customer).findOne({
        where: { email: normalizedEmail },
        lock: { mode: 'pessimistic_write' },
      });
      if (!customer || !customer.isActive || customer.deletedAt) return null;
      const repo = manager.getRepository(CustomerPasswordResetChallenge);
      const previous = await repo.findOne({
        where: { customerId: customer.id },
        order: { lastSentAt: 'DESC' },
      });
      const now = new Date();
      if (
        previous &&
        previous.deliveryStatus !== 'failed' &&
        now.getTime() - previous.lastSentAt.getTime() < 60_000
      ) {
        return null;
      }
      // Revokes every previous OTP/grant including verified-but-not-consumed grants.
      await repo
        .createQueryBuilder()
        .update(CustomerPasswordResetChallenge)
        .set({ revokedAt: now })
        .where(
          'customer_id = :id AND revoked_at IS NULL AND consumed_at IS NULL',
          { id: customer.id },
        )
        .execute();
      const id = randomUUID();
      const otp = this.crypto.generateOtp();
      await repo.insert({
        id,
        customerId: customer.id,
        otpMac: this.crypto.computeMac(id, otp),
        expiresAt: new Date(now.getTime() + 15 * 60_000),
        lastSentAt: now,
        attemptCount: 0,
        maxAttempts: 5,
        verifiedAt: null,
        revokedAt: null,
        consumedAt: null,
        resetGrantHash: null,
        grantExpiresAt: null,
        grantUsedAt: null,
        deliveryStatus: 'pending',
        providerMessageId: null,
      });
      return { id, email: customer.email, otp };
    });
    if (!issued) {
      this.logger.log('customer_reset_request_skipped');
      return { message: PUBLIC_MESSAGE };
    }
    // External HTTP call deliberately occurs AFTER transaction commit.
    const delivery = await this.mail.sendOtp(issued.email, issued.otp);
    if (delivery.accepted) {
      await this.challenges
        .createQueryBuilder()
        .update()
        .set({
          deliveryStatus: 'accepted',
          providerMessageId: delivery.providerMessageId || null,
        })
        .where('id = :id AND delivery_status = :status', {
          id: issued.id,
          status: 'pending',
        })
        .execute();
      this.logger.log('customer_reset_provider_accepted');
    } else if (delivery.certainFailure) {
      await this.challenges
        .createQueryBuilder()
        .update()
        .set({ deliveryStatus: 'failed', revokedAt: new Date() })
        .where(
          'id = :id AND delivery_status = :status AND revoked_at IS NULL',
          { id: issued.id, status: 'pending' },
        )
        .execute();
      this.logger.warn('customer_reset_provider_failed');
    } else {
      await this.challenges
        .createQueryBuilder()
        .update()
        .set({ deliveryStatus: 'unknown' })
        .where('id = :id AND delivery_status = :status', {
          id: issued.id,
          status: 'pending',
        })
        .execute();
      this.logger.warn('customer_reset_provider_unconfirmed');
    }
    return { message: PUBLIC_MESSAGE };
  }

  /** 12-13: five persisted errors max; successful verification issues exactly one 256-bit opaque grant. */
  async verifyResetCode(
    email: string,
    code: string,
    ip: string,
  ): Promise<{ resetAuthorization: string; expiresIn: number }> {
    const normalizedEmail = email.trim().toLowerCase();
    await this.limiter.check('verify', ip, normalizedEmail);
    if (!this.crypto.isOtp(code)) throw new UnauthorizedException(INVALID_CODE);
    const result = await this.db.transaction(async (manager) => {
      const customer = await manager.getRepository(Customer).findOne({
        where: { email: normalizedEmail },
        lock: { mode: 'pessimistic_write' },
      });
      if (!customer || !customer.isActive || customer.deletedAt) return null;
      const repo = manager.getRepository(CustomerPasswordResetChallenge);
      const challenge = await repo.findOne({
        where: {
          customerId: customer.id,
          revokedAt: IsNull(),
          consumedAt: IsNull(),
          verifiedAt: IsNull(),
        },
        order: { createdAt: 'DESC' },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !challenge ||
        challenge.attemptCount >= challenge.maxAttempts ||
        challenge.expiresAt.getTime() <= Date.now()
      ) {
        return null;
      }
      if (!this.crypto.verifyMac(challenge.id, code, challenge.otpMac)) {
        challenge.attemptCount += 1;
        if (challenge.attemptCount >= challenge.maxAttempts)
          challenge.revokedAt = new Date();
        await repo.save(challenge); // Commit invalid attempts instead of rolling them back.
        return null;
      }
      const grant = this.crypto.issueGrant();
      const now = new Date();
      challenge.verifiedAt = now;
      challenge.resetGrantHash = this.crypto.hashGrant(grant);
      challenge.grantExpiresAt = new Date(now.getTime() + 10 * 60_000);
      await repo.save(challenge);
      return grant;
    });
    if (!result) throw new UnauthorizedException(INVALID_CODE);
    this.logger.log('customer_reset_otp_verified');
    return { resetAuthorization: result, expiresIn: 600 };
  }

  /** 14-16: grant consumption, password hash update, credential version and all refresh sessions in one transaction. */
  async resetPassword(
    grant: string,
    newPassword: string,
    confirmPassword: string,
    ip: string,
  ): Promise<{ message: string }> {
    await this.limiter.check('reset', ip);
    if (newPassword !== confirmPassword)
      throw new BadRequestException({
        code: 'PASSWORD_CONFIRMATION_MISMATCH',
        message: 'La confirmación no coincide con la nueva contraseña',
      });
    if (!this.crypto.isGrant(grant))
      throw new UnauthorizedException(INVALID_GRANT);
    const grantHash = this.crypto.hashGrant(grant);
    // Lookup outside transaction to discover customerId; no secret or Customer returned to HTTP.
    const located = await this.challenges.findOne({
      where: { resetGrantHash: grantHash },
    });
    if (!located) throw new UnauthorizedException(INVALID_GRANT);
    const success = await this.db.transaction(async (manager) => {
      const customers = manager.getRepository(Customer);
      const customer = await customers.findOne({
        where: { id: located.customerId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!customer || !customer.isActive || customer.deletedAt) return false;
      const repo = manager.getRepository(CustomerPasswordResetChallenge);
      const challenge = await repo.findOne({
        where: { id: located.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (
        !challenge ||
        challenge.customerId !== customer.id ||
        challenge.resetGrantHash !== grantHash ||
        !challenge.verifiedAt ||
        challenge.revokedAt ||
        challenge.consumedAt ||
        challenge.grantUsedAt ||
        !challenge.grantExpiresAt ||
        challenge.grantExpiresAt.getTime() <= Date.now()
      )
        return false;
      // Existing Customer password policy is enforced by the DTO before arriving here.
      const passwordHash = await this.hash.hashPassword(newPassword);
      const now = new Date();
      await customers.update(customer.id, {
        passwordHash,
        credentialVersion: (customer.credentialVersion || 0) + 1,
      });
      challenge.grantUsedAt = now;
      challenge.consumedAt = now;
      await repo.save(challenge);
      await repo
        .createQueryBuilder()
        .update(CustomerPasswordResetChallenge)
        .set({ revokedAt: now })
        .where(
          'customer_id = :id AND id <> :challenge AND revoked_at IS NULL AND consumed_at IS NULL',
          { id: customer.id, challenge: challenge.id },
        )
        .execute();
      await manager
        .getRepository(EcommerceAuthSession)
        .createQueryBuilder()
        .update(EcommerceAuthSession)
        .set({ revokedAt: now })
        .where('customer_id = :id AND revoked_at IS NULL', { id: customer.id })
        .execute();
      return true;
    });
    if (!success) throw new UnauthorizedException(INVALID_GRANT);
    this.logger.log('customer_reset_completed');
    return { message: 'Contraseña actualizada. Inicia sesión nuevamente.' };
  }
}
