import { assertIsolatedE2EDatabase } from './e2e-isolation.guard';

assertIsolatedE2EDatabase(process.env, { loadDotenv: true });
