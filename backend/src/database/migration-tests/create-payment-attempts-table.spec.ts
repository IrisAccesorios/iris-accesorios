import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { PaymentAttempt } from '../../module/payments/entities/payment-attempt.entity';
import { Payment } from '../../module/payments/entities/payment.entity';
import { CreatePaymentAttemptsTable1795900001000 } from '../migrations/1795900001000-CreatePaymentAttemptsTable';

const migrationSafety = require('../../../scripts/migration-safety.cjs');

describe('CreatePaymentAttemptsTable1795900001000 (BE-WOMPI-07)', () => {
  it('mantiene Payment 1:1 con Order y registra índices parciales y checks en PaymentAttempt', () => {
    const storage = getMetadataArgsStorage();

    const paymentUniques = storage.uniques.filter((u) => u.target === Payment);
    expect(
      paymentUniques.some(
        (u) => Array.isArray(u.columns) && u.columns.includes('orderId'),
      ),
    ).toBe(true);

    const attemptTable = storage.tables.find(
      (t) => t.target === PaymentAttempt,
    );
    expect(attemptTable?.name).toBe('payment_attempts');

    const indexNames = storage.indices
      .filter((i) => i.target === PaymentAttempt)
      .map((i) => i.name);

    expect(indexNames).toEqual(
      expect.arrayContaining([
        'UQ_payment_attempts_merchant_reference',
        'UQ_payment_attempts_payment_attempt_number',
        'UQ_payment_attempts_provider_env_external_link',
        'UQ_payment_attempts_provider_transaction',
        'UQ_payment_attempts_single_chargeable_per_payment',
        'IDX_payment_attempts_status_expires_at',
        'IDX_payment_attempts_status_next_reconcile',
      ]),
    );
  });

  it('up() crea tabla, enums, FK RESTRICT, CHECKs e índices parciales sin tocar POS', async () => {
    const executedSql: string[] = [];
    const runner = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new CreatePaymentAttemptsTable1795900001000();
    expect(migration.name).toBe('CreatePaymentAttemptsTable1795900001000');

    await migration.up(runner);
    const fullUpSql = executedSql.join('\n');

    expect(fullUpSql).toContain('public.payment_provider_enum');
    expect(fullUpSql).toContain('public.payment_attempt_environment_enum');
    expect(fullUpSql).toContain('public.payment_attempt_status_enum');
    expect(fullUpSql).toContain(
      'CREATE TABLE IF NOT EXISTS "public"."payment_attempts"',
    );
    expect(fullUpSql).toContain(
      'REFERENCES "public"."payments"("id") ON DELETE RESTRICT',
    );
    expect(fullUpSql).toContain('UQ_payment_attempts_merchant_reference');
    expect(fullUpSql).toContain('UQ_payment_attempts_payment_attempt_number');
    expect(fullUpSql).toContain(
      'UQ_payment_attempts_provider_env_external_link',
    );
    expect(fullUpSql).toContain('UQ_payment_attempts_provider_transaction');
    expect(fullUpSql).toContain(
      'UQ_payment_attempts_single_chargeable_per_payment',
    );
    expect(fullUpSql).toContain('IDX_payment_attempts_status_expires_at');
    expect(fullUpSql).toContain('IDX_payment_attempts_status_next_reconcile');
    expect(fullUpSql).not.toContain('pos_payment_method_enum');
    expect(fullUpSql).not.toContain('sale_payments');
  });

  it('down() revierte únicamente los índices, tabla y enums propios de payment_attempts', async () => {
    const executedSql: string[] = [];
    const runner = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new CreatePaymentAttemptsTable1795900001000();
    await migration.down(runner);
    const fullDownSql = executedSql.join('\n');

    expect(fullDownSql).toContain(
      'DROP TABLE IF EXISTS "public"."payment_attempts"',
    );
    expect(fullDownSql).toContain(
      'DROP TYPE IF EXISTS "public"."payment_attempt_status_enum"',
    );
    expect(fullDownSql).toContain(
      'DROP TYPE IF EXISTS "public"."payment_attempt_environment_enum"',
    );
    expect(fullDownSql).toContain(
      'DROP TYPE IF EXISTS "public"."payment_provider_enum"',
    );
    expect(fullDownSql).not.toContain(
      'DROP TABLE IF EXISTS "public"."payments"',
    );
    expect(fullDownSql).not.toContain('sale_payments');
  });

  it('se ubica en orden estricto después de AddWompiToPaymentMethodEnum1795900000000', () => {
    const expectedList: Array<{ name: string; timestamp: number }> =
      migrationSafety.expected;

    const prevIndex = expectedList.findIndex(
      (m) => m.name === 'AddWompiToPaymentMethodEnum1795900000000',
    );
    const currentIndex = expectedList.findIndex(
      (m) => m.name === 'CreatePaymentAttemptsTable1795900001000',
    );

    expect(prevIndex).toBeGreaterThan(-1);
    expect(currentIndex).toBe(prevIndex + 1);
    expect(expectedList[currentIndex].timestamp).toBe(1795900001000);
  });
});
