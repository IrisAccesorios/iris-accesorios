import { QueryRunner } from 'typeorm';
import { AddOrderStatusHistoryCorrelationId1795100000000 } from '../migrations/1795100000000-AddOrderStatusHistoryCorrelationId';

describe('AddOrderStatusHistoryCorrelationId1795100000000', () => {
  it('agrega una columna nullable sin modificar registros históricos', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await new AddOrderStatusHistoryCorrelationId1795100000000().up(runner);

    expect(query).toHaveBeenCalledTimes(1);
    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain('ALTER TABLE "public"."order_status_history"');
    expect(sql).toContain(
      'ADD COLUMN IF NOT EXISTS "correlation_id" character varying(100)',
    );
    expect(sql).not.toMatch(/\bUPDATE\b|\bDELETE\b|\bNOT NULL\b/i);
  });

  it('protege datos de correlación antes de eliminar la columna en un rollback', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const runner = { query } as unknown as QueryRunner;

    await new AddOrderStatusHistoryCorrelationId1795100000000().down(runner);

    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][0]).toContain('RAISE EXCEPTION');
    expect(query.mock.calls[1][0]).toContain(
      'DROP COLUMN IF EXISTS "correlation_id"',
    );
  });
});
