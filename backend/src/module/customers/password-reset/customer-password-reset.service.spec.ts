import {
  BadRequestException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { CustomerPasswordResetService } from './customer-password-reset.service';
import { Customer } from '../entities/customer.entity';
import { CustomerPasswordResetChallenge } from '../entities/customer-password-reset-challenge.entity';
import { EcommerceAuthSession } from '../entities/ecommerce-auth-session.entity';

describe('CustomerPasswordResetService domain / BE-AUTH/MAIL 09-16', () => {
  let domain: CustomerPasswordResetService;
  let tx: jest.Mock;
  let challengeRepo: any;
  let customers: any;
  let challenges: any;
  let sessions: any;
  let query: any;
  let otpCrypto: any;
  let mail: any;
  let hash: any;
  let limiter: any;
  const customer = {
    id: 'c1',
    email: 'buyer@example.org',
    isActive: true,
    deletedAt: null,
    credentialVersion: 2,
  };
  const queryBuilder = () => ({
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  });
  beforeEach(() => {
    customers = {
      findOne: jest.fn().mockResolvedValue(customer),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    challenges = {
      findOne: jest.fn(),
      insert: jest.fn(),
      save: jest.fn(),
      createQueryBuilder: jest.fn().mockImplementation(queryBuilder),
    };
    sessions = {
      createQueryBuilder: jest.fn().mockImplementation(queryBuilder),
    };
    query = {
      getRepository: (entity: any) =>
        entity === Customer
          ? customers
          : entity === EcommerceAuthSession
            ? sessions
            : challenges,
    };
    tx = jest.fn(async (callback) => callback(query));
    challengeRepo = {
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockImplementation(queryBuilder),
    };
    otpCrypto = {
      generateOtp: jest.fn().mockReturnValue('000001'),
      computeMac: jest.fn().mockReturnValue('a'.repeat(64)),
      isOtp: jest.fn(
        (otp: unknown) => typeof otp === 'string' && /^[0-9]{6}$/.test(otp),
      ),
      verifyMac: jest.fn().mockReturnValue(false),
      issueGrant: jest.fn().mockReturnValue('x'.repeat(43)),
      hashGrant: jest.fn().mockReturnValue('b'.repeat(64)),
      isGrant: jest.fn().mockReturnValue(true),
    };
    mail = {
      sendOtp: jest.fn().mockResolvedValue({
        accepted: true,
        certainFailure: false,
        providerMessageId: 'mock-id',
      }),
    };
    limiter = { check: jest.fn().mockResolvedValue(undefined) };
    hash = { hashPassword: jest.fn().mockResolvedValue('hashed-password') };
    domain = new CustomerPasswordResetService(
      { transaction: tx } as any,
      challengeRepo,
      otpCrypto,
      mail,
      limiter,
      hash,
      { get: () => 'mock' } as any,
    );
  });
  it('does not reveal whether customer exists and never mails unknown addresses', async () => {
    customers.findOne.mockResolvedValueOnce(null);
    const output = await domain.forgotPassword(
      'unknown@example.org',
      '127.0.0.1',
    );
    expect(output.message).toMatch(/Si el correo/);
    expect(mail.sendOtp).not.toHaveBeenCalled();
  });
  it('does not send another OTP while the 60-second cooldown is active', async () => {
    challenges.findOne.mockResolvedValueOnce({
      lastSentAt: new Date(),
      deliveryStatus: 'accepted',
    });
    await domain.forgotPassword(customer.email, '127.0.0.1');
    expect(challenges.insert).not.toHaveBeenCalled();
    expect(mail.sendOtp).not.toHaveBeenCalled();
  });
  it('persists only the OTP MAC and sends raw OTP after transaction has committed', async () => {
    challenges.findOne.mockResolvedValueOnce(null);
    await domain.forgotPassword(customer.email, '127.0.0.1');
    expect(challenges.insert).toHaveBeenCalledTimes(1);
    const persisted = challenges.insert.mock.calls[0][0];
    expect(persisted.otpMac).toBe('a'.repeat(64));
    expect(JSON.stringify(persisted)).not.toContain('000001');
    expect(mail.sendOtp).toHaveBeenCalledWith(customer.email, '000001');
    expect(tx).toHaveBeenCalledTimes(1);
  });
  it('commits the fifth bad attempt and permanently revokes challenge', async () => {
    const challenge = {
      id: 'p1',
      customerId: customer.id,
      attemptCount: 4,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 60000),
      otpMac: 'a'.repeat(64),
      revokedAt: null,
    };
    challenges.findOne.mockResolvedValueOnce(challenge);
    await expect(
      domain.verifyResetCode(customer.email, '999999', 'ip'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(challenges.save).toHaveBeenCalledTimes(1);
    expect(challenge.attemptCount).toBe(5);
    expect(challenge.revokedAt).toBeInstanceOf(Date);
  });
  it('issues one 10-minute opaque grant only after correct OTP', async () => {
    const challenge = {
      id: 'p1',
      customerId: customer.id,
      attemptCount: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 60000),
      otpMac: 'a'.repeat(64),
      verifiedAt: null,
    };
    challenges.findOne.mockResolvedValueOnce(challenge);
    otpCrypto.verifyMac.mockReturnValueOnce(true);
    const result = await domain.verifyResetCode(customer.email, '000001', 'ip');
    expect(result).toEqual({
      resetAuthorization: 'x'.repeat(43),
      expiresIn: 600,
    });
    expect(challenge.verifiedAt).toBeInstanceOf(Date);
    expect(
      (challenge as any).grantExpiresAt.getTime() -
        (challenge as any).verifiedAt.getTime(),
    ).toBe(600000);
    expect(challenges.save).toHaveBeenCalledTimes(1);
  });
  it('rejects invalid grant without hashing new password or opening transaction', async () => {
    challengeRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      domain.resetPassword('x'.repeat(43), 'Example123!', 'Example123!', 'ip'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(hash.hashPassword).not.toHaveBeenCalled();
    expect(tx).not.toHaveBeenCalled();
  });
  it('consumes grant, updates only Customer credential fields and revokes only e-commerce sessions atomically', async () => {
    const now = new Date();
    challengeRepo.findOne.mockResolvedValueOnce({
      id: 'p1',
      customerId: customer.id,
    });
    challenges.findOne.mockResolvedValueOnce({
      id: 'p1',
      customerId: customer.id,
      resetGrantHash: 'b'.repeat(64),
      verifiedAt: now,
      revokedAt: null,
      consumedAt: null,
      grantUsedAt: null,
      grantExpiresAt: new Date(now.getTime() + 60000),
    });
    const output = await domain.resetPassword(
      'x'.repeat(43),
      'Example123!',
      'Example123!',
      'ip',
    );
    expect(output.message).toMatch(/Inicia sesión/);
    expect(customers.update).toHaveBeenCalledWith(customer.id, {
      passwordHash: 'hashed-password',
      credentialVersion: 3,
    });
    expect(sessions.createQueryBuilder).toHaveBeenCalled();
    expect(challenges.save).toHaveBeenCalledTimes(1);
  });

  describe('BE-IN/MAIL-01: Estados post-commit, cuotas, expiración y concurrencia', () => {
    it('registra deliveryStatus accepted/failed/unknown condicionado a pending', async () => {
      const qbAccepted = queryBuilder();
      challengeRepo.createQueryBuilder.mockReturnValueOnce(qbAccepted);
      challenges.findOne.mockResolvedValueOnce(null);
      mail.sendOtp.mockResolvedValueOnce({
        accepted: true,
        certainFailure: false,
        providerMessageId: 'mg-msg-1',
      });
      await domain.forgotPassword(customer.email, '127.0.0.1');
      expect(qbAccepted.set).toHaveBeenCalledWith({
        deliveryStatus: 'accepted',
        providerMessageId: 'mg-msg-1',
      });
      expect(qbAccepted.where).toHaveBeenCalledWith(
        'id = :id AND delivery_status = :status',
        expect.objectContaining({ status: 'pending' }),
      );

      const qbFailed = queryBuilder();
      challengeRepo.createQueryBuilder.mockReturnValueOnce(qbFailed);
      challenges.findOne.mockResolvedValueOnce(null);
      mail.sendOtp.mockResolvedValueOnce({
        accepted: false,
        certainFailure: true,
      });
      await domain.forgotPassword(customer.email, '127.0.0.1');
      expect(qbFailed.set).toHaveBeenCalledWith(
        expect.objectContaining({
          deliveryStatus: 'failed',
          revokedAt: expect.any(Date),
        }),
      );
      expect(qbFailed.where).toHaveBeenCalledWith(
        'id = :id AND delivery_status = :status AND revoked_at IS NULL',
        expect.objectContaining({ status: 'pending' }),
      );

      const qbUnknown = queryBuilder();
      challengeRepo.createQueryBuilder.mockReturnValueOnce(qbUnknown);
      challenges.findOne.mockResolvedValueOnce(null);
      mail.sendOtp.mockResolvedValueOnce({
        accepted: false,
        certainFailure: false,
      });
      await domain.forgotPassword(customer.email, '127.0.0.1');
      expect(qbUnknown.set).toHaveBeenCalledWith({
        deliveryStatus: 'unknown',
      });
    });

    it('devuelve respuesta neutra para cuenta inactiva o soft-deleted y propaga 429 de cuota', async () => {
      customers.findOne.mockResolvedValueOnce({ ...customer, isActive: false });
      expect(await domain.forgotPassword(customer.email, '127.0.0.1')).toEqual({
        message: expect.stringMatching(/Si el correo/),
      });
      expect(mail.sendOtp).not.toHaveBeenCalled();

      customers.findOne.mockResolvedValueOnce({
        ...customer,
        deletedAt: new Date(),
      });
      expect(await domain.forgotPassword(customer.email, '127.0.0.1')).toEqual({
        message: expect.stringMatching(/Si el correo/),
      });
      expect(mail.sendOtp).not.toHaveBeenCalled();

      limiter.check.mockRejectedValueOnce(
        new HttpException('Too Many Requests', HttpStatus.TOO_MANY_REQUESTS),
      );
      await expect(
        domain.forgotPassword(customer.email, '127.0.0.1'),
      ).rejects.toMatchObject({ status: 429 });
    });

    it('rechaza OTP expirado, confirma discrepancia de contraseña y rechaza grant expirado o reutilizado en carrera concurrente', async () => {
      challenges.findOne.mockResolvedValueOnce({
        id: 'p-expired',
        customerId: customer.id,
        attemptCount: 0,
        maxAttempts: 5,
        expiresAt: new Date(Date.now() - 1000),
      });
      await expect(
        domain.verifyResetCode(customer.email, '000001', 'ip'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      await expect(
        domain.resetPassword(
          'x'.repeat(43),
          'StrongPass1!',
          'DifferentPass1!',
          'ip',
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      const expiredGrantChallenge = {
        id: 'p-exp-grant',
        customerId: customer.id,
        resetGrantHash: 'b'.repeat(64),
        verifiedAt: new Date(Date.now() - 700_000),
        revokedAt: null,
        consumedAt: null,
        grantUsedAt: null,
        grantExpiresAt: new Date(Date.now() - 1000),
      };
      challengeRepo.findOne.mockResolvedValueOnce({
        id: 'p-exp-grant',
        customerId: customer.id,
      });
      challenges.findOne.mockResolvedValueOnce(expiredGrantChallenge);
      await expect(
        domain.resetPassword(
          'x'.repeat(43),
          'StrongPass1!',
          'StrongPass1!',
          'ip',
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      const sharedChallenge: Record<string, any> = {
        id: 'p-race',
        customerId: customer.id,
        resetGrantHash: 'b'.repeat(64),
        verifiedAt: new Date(),
        revokedAt: null,
        consumedAt: null,
        grantUsedAt: null,
        grantExpiresAt: new Date(Date.now() + 60_000),
      };
      challengeRepo.findOne.mockResolvedValue({
        id: 'p-race',
        customerId: customer.id,
      });

      let lockChain: Promise<void> = Promise.resolve();
      tx.mockImplementation(async (callback) => {
        const prev = lockChain;
        let release!: () => void;
        lockChain = prev.then(
          () =>
            new Promise<void>((resolve) => {
              release = resolve;
            }),
        );
        await prev;
        try {
          challenges.findOne.mockResolvedValueOnce(sharedChallenge);
          return await callback(query);
        } finally {
          release();
        }
      });

      const outcomes = await Promise.allSettled([
        domain.resetPassword(
          'x'.repeat(43),
          'StrongPass1!',
          'StrongPass1!',
          'ip',
        ),
        domain.resetPassword(
          'x'.repeat(43),
          'StrongPass1!',
          'StrongPass1!',
          'ip',
        ),
      ]);

      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      expect(outcomes.filter((o) => o.status === 'rejected')).toHaveLength(1);
      expect(customers.update).toHaveBeenCalledTimes(1);
    });
  });
});
