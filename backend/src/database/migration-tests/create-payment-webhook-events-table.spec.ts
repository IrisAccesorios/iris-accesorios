import { getMetadataArgsStorage, QueryRunner } from 'typeorm';
import { PaymentWebhookEvent } from '../../module/payments/entities/payment-webhook-event.entity';
import { CreatePaymentWebhookEventsTable1795900003000 } from '../migrations/1795900003000-CreatePaymentWebhookEventsTable';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migrationSafety = require('../../../scripts/migration-safety.cjs');

describe('CreatePaymentWebhookEventsTable1795900003000 (BE-WOMPI-09)', () => {
  it('registra metadatos de tabla, índices de auditoría, cola parcial y lease en PaymentWebhookEvent', () => {
    const storage = getMetadataArgsStorage();

    const table = storage.tables.find((t) => t.target === PaymentWebhookEvent);
    expect(table?.name).toBe('payment_webhook_events');

    const indexNames = storage.indices
      .filter((i) => i.target === PaymentWebhookEvent)
      .map((i) => i.name);

    expect(indexNames).toEqual(
      expect.arrayContaining([
        'UQ_payment_webhook_events_provider_dedup_key',
        'IDX_payment_webhook_events_transaction_id',
        'IDX_payment_webhook_events_merchant_reference',
        'IDX_payment_webhook_events_order_id',
        'IDX_payment_webhook_events_payment_id',
        'IDX_payment_webhook_events_correlation_id',
        'IDX_payment_webhook_events_poll_due',
        'IDX_payment_webhook_events_stale_lease',
      ]),
    );
  });

  it('up() crea tabla, enum de estados, deduplicación única e índices de cola sin tocar POS', async () => {
    const executedSql: string[] = [];
    const runner = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new CreatePaymentWebhookEventsTable1795900003000();
    expect(migration.name).toBe('CreatePaymentWebhookEventsTable1795900003000');

    await migration.up(runner);
    const fullSql = executedSql.join('\n');

    expect(fullSql).toContain('public.payment_webhook_events_status_enum');
    expect(fullSql).toContain(
      'CREATE TABLE IF NOT EXISTS "public"."payment_webhook_events"',
    );
    expect(fullSql).toContain('UQ_payment_webhook_events_provider_dedup_key');
    expect(fullSql).toContain('IDX_payment_webhook_events_poll_due');
    expect(fullSql).toContain('IDX_payment_webhook_events_stale_lease');
    expect(fullSql).toContain('IDX_payment_webhook_events_correlation_id');
    expect(fullSql).not.toContain('raw_body');
    expect(fullSql).not.toContain('pos_payment_method_enum');
    expect(fullSql).not.toContain('sale_payments');
  });

  it('down() elimina únicamente los objetos propios de payment_webhook_events', async () => {
    const executedSql: string[] = [];
    const runner = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        return [];
      }),
    } as unknown as QueryRunner;

    const migration = new CreatePaymentWebhookEventsTable1795900003000();
    await migration.down(runner);
    const fullDownSql = executedSql.join('\n');

    expect(fullDownSql).toContain(
      'DROP TABLE IF EXISTS "public"."payment_webhook_events"',
    );
    expect(fullDownSql).toContain(
      'DROP TYPE IF EXISTS "public"."payment_webhook_events_status_enum"',
    );
    expect(fullDownSql).not.toContain('payment_provider_enum');
    expect(fullDownSql).not.toContain('sale_payments');
  });

  it('se ubica en orden estricto después de CreatePaymentReceiptsTable1795900002000 en migration-safety.cjs', () => {
    const expectedList: Array<{ name: string; timestamp: number }> =
      migrationSafety.expected;

    const prevIndex = expectedList.findIndex(
      (m) => m.name === 'CreatePaymentReceiptsTable1795900002000',
    );
    const currentIndex = expectedList.findIndex(
      (m) => m.name === 'CreatePaymentWebhookEventsTable1795900003000',
    );

    expect(prevIndex).toBeGreaterThan(-1);
    expect(currentIndex).toBe(prevIndex + 1);
    expect(expectedList[currentIndex].timestamp).toBe(1795900003000);
  });
});
