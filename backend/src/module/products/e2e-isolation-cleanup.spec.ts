import {
  assertIsolatedE2EDatabase,
  evaluateE2EDatabaseIsolation,
} from '../../../test/e2e-isolation.guard';
import {
  E2E_RECORD_CONDITIONS,
  parseCleanupArgs,
  runE2ECleanup,
} from '../../../scripts/cleanup-e2e-records';

describe('Aislamiento E2E y script de limpieza controlada', () => {
  describe('E2E Isolation Guard', () => {
    it('aborta si apunta a la BD compartida neondb o a un host remoto sin aislamiento explícito', () => {
      const prodCheck = evaluateE2EDatabaseIsolation({
        DB_HOST: 'ep-example.us-east-1.aws.neon.tech',
        DB_NAME: 'neondb',
      });
      expect(prodCheck.allowed).toBe(false);
      expect(() =>
        assertIsolatedE2EDatabase({
          DB_HOST: 'ep-example.us-east-1.aws.neon.tech',
          DB_NAME: 'neondb',
        }),
      ).toThrow('[E2E ISOLATION GUARD]');

      const remoteWithoutFlag = evaluateE2EDatabaseIsolation({
        DB_HOST: 'ep-example.aws.neon.tech',
        DB_NAME: 'iris_e2e_test',
        E2E_DB_ISOLATED: 'true',
      });
      expect(remoteWithoutFlag.allowed).toBe(false);
    });

    it('permite ejecutar E2E contra una BD local/aislada de pruebas', () => {
      const ok = assertIsolatedE2EDatabase({
        DB_HOST: 'localhost',
        DB_NAME: 'iris_e2e_test',
        E2E_DB_ISOLATED: 'true',
      });
      expect(ok.allowed).toBe(true);
      expect(ok.database).toBe('iris_e2e_test');
    });
  });

  describe('Cleanup E2E Script (--dry-run)', () => {
    it('usa dry-run por defecto y solo ejecuta consultas SELECT sin borrar registros', async () => {
      expect(parseCleanupArgs([])).toEqual({ dryRun: true, execute: false });
      expect(parseCleanupArgs(['--dry-run'])).toEqual({
        dryRun: true,
        execute: false,
      });
      expect(parseCleanupArgs(['--execute', '--dry-run'])).toEqual({
        dryRun: true,
        execute: false,
      });

      const queries: string[] = [];
      const mockDb = {
        query: jest.fn(async (sql: string) => {
          queries.push(sql);
          return { rows: [{ total: 2 }] };
        }),
      };

      const summary = await runE2ECleanup(
        mockDb,
        parseCleanupArgs([]),
      );

      expect(summary.mode).toBe('dry-run');
      expect(summary.counts.products).toBe(2);
      expect(queries.every((q) => q.trim().startsWith('SELECT COUNT'))).toBe(
        true,
      );
      expect(queries.some((q) => /DELETE|UPDATE|BEGIN|COMMIT/i.test(q))).toBe(
        false,
      );
      expect(E2E_RECORD_CONDITIONS.users).toContain('admin_e2e_');
      expect(E2E_RECORD_CONDITIONS.inventoryDetails).toContain('SKU-E2E-');
    });
  });
});
