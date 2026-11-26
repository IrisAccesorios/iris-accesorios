import * as dotenv from 'dotenv';
import * as path from 'path';

export interface E2EIsolationCheckResult {
  allowed: boolean;
  host: string;
  database: string;
  reason?: string;
}

const SHARED_DB_NAMES = new Set([
  'neondb',
  'production',
  'prod',
  'main',
  'alpha',
  'staging',
]);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres', 'db']);

export function evaluateE2EDatabaseIsolation(
  env: Record<string, string | undefined>,
): E2EIsolationCheckResult {
  const host = (env.DB_HOST || 'localhost').trim().toLowerCase();
  const database = (
    env.DB_NAME ||
    env.DB_DATABASE ||
    ''
  )
    .trim()
    .toLowerCase();

  if (!database) {
    return {
      allowed: false,
      host,
      database,
      reason:
        'DB_NAME no está definido para pruebas E2E. Configura una base aislada de pruebas (ej. iris_e2e_test) con E2E_DB_ISOLATED=true.',
    };
  }

  if (SHARED_DB_NAMES.has(database)) {
    return {
      allowed: false,
      host,
      database,
      reason: `Base de datos compartida/protegida "${database}" bloqueada para pruebas E2E.`,
    };
  }

  const isLocalHost = LOCAL_HOSTS.has(host);
  const allowRemote = env.E2E_ALLOW_REMOTE_TEST_DB === 'true';
  const isExplicitlyIsolated = env.E2E_DB_ISOLATED === 'true';
  const hasTestDbNaming = /(test|e2e|isolated|sandbox)/i.test(database);

  if (!isLocalHost && !(allowRemote && isExplicitlyIsolated)) {
    return {
      allowed: false,
      host,
      database,
      reason: `Host remoto "${host}" bloqueado para pruebas E2E. Usa una BD local o habilita E2E_ALLOW_REMOTE_TEST_DB=true y E2E_DB_ISOLATED=true sobre una rama aislada.`,
    };
  }

  if (!isExplicitlyIsolated && !hasTestDbNaming) {
    return {
      allowed: false,
      host,
      database,
      reason: `La base de datos "${database}" no parece aislada para E2E. Usa un nombre con test/e2e o define E2E_DB_ISOLATED=true.`,
    };
  }

  return { allowed: true, host, database };
}

export function assertIsolatedE2EDatabase(
  env: Record<string, string | undefined> = process.env,
  options?: { loadDotenv?: boolean },
): E2EIsolationCheckResult {
  if (options?.loadDotenv) {
    dotenv.config({ path: path.resolve(__dirname, '../.env.test') });
    dotenv.config({ path: path.resolve(__dirname, '../.env') });
  }

  const result = evaluateE2EDatabaseIsolation(env);
  if (!result.allowed) {
    throw new Error(`[E2E ISOLATION GUARD] ${result.reason}`);
  }
  return result;
}
