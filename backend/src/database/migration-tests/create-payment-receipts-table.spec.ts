import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { PaymentReceipt } from '../../module/payments/entities/payment-receipt.entity';
import { CreatePaymentReceiptsTable1795900002000 } from '../migrations/1795900002000-CreatePaymentReceiptsTable';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migrationSafety = require('../../../scripts/migration-safety.cjs');

describe('CreatePaymentReceiptsTable1795900002000 (BE-WOMPI-08)', () => {
  it('configura ON DELETE RESTRICT en todas las FKs de PaymentReceipt y metadatos de tabla e índices', () => {
    const storage = getMetadataArgsStorage();

    const table = storage.tables.find((t) => t.target === PaymentReceipt);
    expect(table?.name).toBe('payment_receipts');

    const relations = storage.relations.filter(
      (r) => r.target === PaymentReceipt,
    );
    expect(relations).toHaveLength(3);
    for (const rel of relations) {
      expect(rel.options?.onDelete).toBe('RESTRICT');
    }

    const indexNames = storage.indices
      .filter((i) => i.target === PaymentReceipt)
      .map((i) => i.name);
    expect(indexNames).toEqual(
      expect.arrayContaining([
        'UQ_payment_receipts_provider_transaction',
        'IDX_payment_receipts_payment_id',
        'IDX_payment_receipts_order_id',
        'IDX_payment_receipts_pending_recovery',
      ]),
    );
  });

  it('up() crea tabla, enum, ON DELETE RESTRICT, CHECK de READY y unicidad sin tocar POS', async () => {
    const executedSql: string[] = [];
    const runner = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new CreatePaymentReceiptsTable1795900002000();
    expect(migration.name).toBe('CreatePaymentReceiptsTable1795900002000');

    await migration.up(runner);
    const fullSql = executedSql.join('\n');

    expect(fullSql).toContain('public.payment_receipts_status_enum');
    expect(fullSql).toContain('CREATE TABLE IF NOT EXISTS "public"."payment_receipts"');
    expect(fullSql).toContain(
      'REFERENCES "public"."payments"("id") ON DELETE RESTRICT',
    );
    expect(fullSql).toContain(
      'REFERENCES "public"."orders"("id") ON DELETE RESTRICT',
    );
    expect(fullSql).toContain(
      'REFERENCES "public"."payment_attempts"("id") ON DELETE RESTRICT',
    );
    expect(fullSql).not.toMatch(/ON DELETE (CASCADE|SET NULL)/i);
    expect(fullSql).toContain('CHK_payment_receipts_ready_requires_file');
    expect(fullSql).toContain('UQ_payment_receipts_provider_transaction');
    expect(fullSql).toContain('IDX_payment_receipts_pending_recovery');
    expect(fullSql).not.toContain('pos_payment_method_enum');
    expect(fullSql).not.toContain('sale_payments');
  });

  it('down() elimina únicamente objetos propios de payment_receipts sin tocar payment_provider_enum ni POS', async () => {
    const executedSql: string[] = [];
    const runner = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new CreatePaymentReceiptsTable1795900002000();
    await migration.down(runner);
    const fullDownSql = executedSql.join('\n');

    expect(fullDownSql).toContain('DROP TABLE IF EXISTS "public"."payment_receipts"');
    expect(fullDownSql).toContain('DROP TYPE IF EXISTS "public"."payment_receipts_status_enum"');
    expect(fullDownSql).not.toContain('payment_provider_enum');
    expect(fullDownSql).not.toContain('sale_payments');
  });

  it('se ubica inmediatamente después de CreatePaymentAttemptsTable1795900001000 en migration-safety.cjs', () => {
    const expectedList: Array<{ name: string; timestamp: number }> =
      migrationSafety.expected;

    const prevIndex = expectedList.findIndex(
      (m) => m.name === 'CreatePaymentAttemptsTable1795900001000',
    );
    const currentIndex = expectedList.findIndex(
      (m) => m.name === 'CreatePaymentReceiptsTable1795900002000',
    );

    expect(prevIndex).toBeGreaterThan(-1);
    expect(currentIndex).toBe(prevIndex + 1);
    expect(expectedList[currentIndex].timestamp).toBe(1795900002000);
  });
});
