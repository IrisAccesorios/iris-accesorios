import { QueryRunner } from 'typeorm';
import { PaymentMethod } from '../../module/payments/enums/payment-method.enum';
import { PosPaymentMethod } from '../../module/sales/enums/pos-payment-method.enum';
import { AddWompiToPaymentMethodEnum1795900000000 } from '../migrations/1795900000000-AddWompiToPaymentMethodEnum';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migrationSafety = require('../../../scripts/migration-safety.cjs');

describe('AddWompiToPaymentMethodEnum1795900000000 (BE-WOMPI-06)', () => {
  it('mantiene el enum PaymentMethod con CARD, PAY_AT_STORE y WOMPI sin alterar PosPaymentMethod', () => {
    expect(PaymentMethod.CARD).toBe('CARD');
    expect(PaymentMethod.PAY_AT_STORE).toBe('PAY_AT_STORE');
    expect(PaymentMethod.WOMPI).toBe('WOMPI');
    expect(Object.values(PaymentMethod)).toEqual([
      'CARD',
      'PAY_AT_STORE',
      'WOMPI',
    ]);

    expect(Object.values(PosPaymentMethod)).toEqual([
      'CASH',
      'CARD',
      'TRANSFER',
    ]);
  });

  it('ejecuta ALTER TYPE aditivo e idempotente sobre payments_payment_method_enum sin tocar datos ni POS', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    const migration = new AddWompiToPaymentMethodEnum1795900000000();
    expect(migration.name).toBe('AddWompiToPaymentMethodEnum1795900000000');

    await migration.up(runner);

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('ALTER TYPE "public"."payments_payment_method_enum"');
    expect(sql).toContain("ADD VALUE IF NOT EXISTS 'WOMPI'");
    expect(sql).not.toContain('pos_payment_method_enum');
    expect(sql).not.toContain('sale_payments');
    expect(sql).not.toMatch(/\b(UPDATE|DELETE|DROP|TRUNCATE)\b/i);
  });

  it('down() rechaza el rollback destructivo e indica reversión segura vía WOMPI_ENABLED=false', async () => {
    const migration = new AddWompiToPaymentMethodEnum1795900000000();
    await expect(migration.down()).rejects.toThrow(/WOMPI_ENABLED=false/);
  });

  it('se ubica en orden estricto después de 1795800000000-PartialUniqueCustomerEmailDuiActive en migration-safety.cjs', () => {
    const expectedList: Array<{ name: string; timestamp: number }> =
      migrationSafety.expected;

    const prevIndex = expectedList.findIndex(
      (m) => m.name === 'PartialUniqueCustomerEmailDuiActive1795800000000',
    );
    const wompiIndex = expectedList.findIndex(
      (m) => m.name === 'AddWompiToPaymentMethodEnum1795900000000',
    );

    expect(prevIndex).toBeGreaterThan(-1);
    expect(wompiIndex).toBe(prevIndex + 1);
    expect(expectedList[wompiIndex].timestamp).toBe(1795900000000);
  });
});
