/**
 * ============================================================================
 * QA Test Suite Runner: Validación de Baseline en 4 Escenarios
 * ============================================================================
 */

import { Client } from 'pg';
import { execSync } from 'child_process';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = parseInt(process.env.DB_PORT || '5432', 10);
const DB_USER = process.env.DB_USERNAME || 'postgres';
const DB_PASSWORD = process.env.DB_PASSWORD || 'post20d95a46';

async function getAdminClient(): Promise<Client> {
  const client = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: 'postgres',
  });
  await client.connect();
  return client;
}

async function recreateDatabase(adminClient: Client, dbName: string): Promise<void> {
  await adminClient.query(`
    SELECT pg_terminate_backend(pid) 
    FROM pg_stat_activity 
    WHERE datname = '${dbName}' AND pid <> pg_backend_pid();
  `);
  await adminClient.query(`DROP DATABASE IF EXISTS "${dbName}";`);
  await adminClient.query(`CREATE DATABASE "${dbName}";`);
}

async function getDbClient(dbName: string): Promise<Client> {
  const client = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASSWORD,
    database: dbName,
  });
  await client.connect();
  return client;
}

// DDL canónico para tablas core
async function applyCanonicalCoreSchema(client: Client): Promise<void> {
  await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

  await client.query(`
    -- Departments
    CREATE TABLE IF NOT EXISTS public.departments (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      code VARCHAR(10) NOT NULL,
      name VARCHAR(100) NOT NULL,
      CONSTRAINT "UQ_departments_code" UNIQUE (code)
    );

    -- Districts
    CREATE TABLE IF NOT EXISTS public.districts (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      code VARCHAR(10) NOT NULL,
      name VARCHAR(100) NOT NULL,
      department_id UUID NOT NULL,
      CONSTRAINT "FK_c9efcfefbe4be35cf65c15aa313" 
        FOREIGN KEY (department_id) REFERENCES public.departments(id) ON DELETE CASCADE
    );

    -- Users
    CREATE TABLE IF NOT EXISTS public.users (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      email VARCHAR(150) NOT NULL UNIQUE,
      name VARCHAR(100) NOT NULL,
      total_spent NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    -- Customers
    CREATE TABLE IF NOT EXISTS public.customers (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      email VARCHAR(150) NOT NULL UNIQUE,
      name VARCHAR(100) NOT NULL
    );

    -- Guest Customers
    CREATE TABLE IF NOT EXISTS public.guest_customers (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      email VARCHAR(150) NOT NULL,
      session_id VARCHAR(100) NOT NULL
    );

    -- Products
    CREATE TABLE IF NOT EXISTS public.products (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(150) NOT NULL,
      price NUMERIC(12,2) NOT NULL DEFAULT 0.00
    );

    -- Inventory
    CREATE TABLE IF NOT EXISTS public.inventory (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      product_id UUID NOT NULL,
      stock INT NOT NULL DEFAULT 0
    );

    -- Inventory Details
    CREATE TABLE IF NOT EXISTS public.inventory_details (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      inventory_id UUID NOT NULL,
      purchase_item_id UUID UNIQUE,
      quantity INT NOT NULL DEFAULT 0
    );

    -- Suppliers
    CREATE TABLE IF NOT EXISTS public.suppliers (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      name VARCHAR(150) NOT NULL
    );

    -- Supplier Purchases
    CREATE TABLE IF NOT EXISTS public.supplier_purchases (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      supplier_id UUID NOT NULL,
      created_by UUID NOT NULL,
      purchase_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      total_quantity INT NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
      type VARCHAR(20) NOT NULL DEFAULT 'DIRECT',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deleted_at TIMESTAMPTZ NULL,
      CONSTRAINT "FK_839283a834244be65640b1e65e3" 
        FOREIGN KEY (supplier_id) REFERENCES public.suppliers(id) ON DELETE RESTRICT,
      CONSTRAINT "FK_e6b43e8b9b8a6ecf77f34bf86a4" 
        FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE RESTRICT
    );

    -- Orders
    CREATE TABLE IF NOT EXISTS public.orders (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      customer_id UUID NULL,
      guest_customer_id UUID NULL,
      subtotal NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      discount_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      delivery_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "FK_772d0ce0473ac2ccfa26060dbe9" 
        FOREIGN KEY (customer_id) REFERENCES public.customers(id) ON DELETE SET NULL,
      CONSTRAINT "FK_2f916ebd21611fb8a6911ade4d6" 
        FOREIGN KEY (guest_customer_id) REFERENCES public.guest_customers(id) ON DELETE SET NULL
    );

    -- Order Items
    CREATE TABLE IF NOT EXISTS public.order_items (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      order_id UUID NOT NULL,
      product_id UUID NOT NULL,
      quantity INT NOT NULL DEFAULT 1,
      unit_price NUMERIC(12,2) NOT NULL DEFAULT 0.00
    );

    -- Order Deliveries
    CREATE TABLE IF NOT EXISTS public.order_deliveries (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      order_id UUID NOT NULL,
      shipping_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      CONSTRAINT "UQ_order_deliveries_order_id" UNIQUE (order_id)
    );

    -- Payments
    CREATE TABLE IF NOT EXISTS public.payments (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      order_id UUID NOT NULL,
      amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
      CONSTRAINT "UQ_payments_order_id" UNIQUE (order_id)
    );
  `);
}

function runCli(dbName: string, extraArgs: string): { output: string; exitCode: number } {
  try {
    const cmd = `npx ts-node -r tsconfig-paths/register scripts/db-baseline.ts ${extraArgs}`;
    const output = execSync(cmd, {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, DB_NAME: dbName },
      encoding: 'utf-8',
    });
    return { output, exitCode: 0 };
  } catch (err: any) {
    return {
      output: (err.stdout || '') + (err.stderr || '') + (err.message || ''),
      exitCode: err.status || 1,
    };
  }
}

async function runTestSuite() {
  console.log('='.repeat(70));
  console.log('🚀 INICIANDO SUITE DE PRUEBAS DE INFRAESTRUCTURA DB BASELINE');
  console.log('='.repeat(70));

  const adminClient = await getAdminClient();

  try {
    // ------------------------------------------------------------------------
    // ESCENARIO 1: Base existente correcta sin schema_version
    // ------------------------------------------------------------------------
    console.log('\n[TEST 1/4] Configurando Escenario 1: Base correcta sin schema_version...');
    const db1 = 'qa_baseline_scen1_noreg';
    await recreateDatabase(adminClient, db1);
    const client1 = await getDbClient(db1);
    await applyCanonicalCoreSchema(client1);
    await client1.end();

    console.log('  -> Ejecutando dry-run...');
    const res1Dry = runCli(db1, '--dry-run --target-version v1.0.0');
    console.log('     Dry-run exitCode:', res1Dry.exitCode);

    console.log('  -> Ejecutando apply...');
    const res1Apply = runCli(db1, '--apply --target-version v1.0.0');
    console.log('     Apply exitCode:', res1Apply.exitCode);

    // ------------------------------------------------------------------------
    // ESCENARIO 2: Base existente con schema_version correcto
    // ------------------------------------------------------------------------
    console.log('\n[TEST 2/4] Configurando Escenario 2: Base con schema_version coincidente...');
    const db2 = 'qa_baseline_scen2_synced';
    await recreateDatabase(adminClient, db2);
    const client2 = await getDbClient(db2);
    await applyCanonicalCoreSchema(client2);
    await client2.end();

    // Primero registramos v1.0.0
    runCli(db2, '--apply --target-version v1.0.0');

    // Ahora ejecutamos apply nuevamente para verificar que no hay cambios redundantes
    console.log('  -> Ejecutando apply sobre base ya sincronizada...');
    const res2Apply = runCli(db2, '--apply --target-version v1.0.0');
    console.log('     Synced apply exitCode:', res2Apply.exitCode);

    // ------------------------------------------------------------------------
    // ESCENARIO 3: Base con schema_version incorrecto (desalineado / degradado)
    // ------------------------------------------------------------------------
    console.log('\n[TEST 3/4] Configurando Escenario 3: Base con schema_version incorrecto/drift...');
    const db3 = 'qa_baseline_scen3_drift';
    await recreateDatabase(adminClient, db3);
    const client3 = await getDbClient(db3);
    await applyCanonicalCoreSchema(client3);

    // Insertar registro ficticio en schema_version indicando v1.2.0 con hash falso
    await client3.query(`
      CREATE TABLE IF NOT EXISTS public.schema_version (
        id SERIAL PRIMARY KEY,
        version VARCHAR(32) NOT NULL,
        status VARCHAR(20) NOT NULL,
        checksum CHAR(64) NOT NULL,
        applied_by VARCHAR(120) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        execution_mode VARCHAR(30) NOT NULL,
        audit_summary JSONB NOT NULL
      );
      INSERT INTO public.schema_version 
        (version, status, checksum, applied_by, execution_mode, audit_summary)
      VALUES 
        ('v1.2.0', 'ACCEPTED', 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'ci@runner', 'BASELINE_STANDALONE', '{}');
    `);
    // Además, degradamos una tabla eliminando una columna core para simular esquema anterior
    await client3.query(`ALTER TABLE public.orders DROP COLUMN total_amount;`);
    await client3.end();

    console.log('  -> Ejecutando dry-run evaluando v1.2.0...');
    const res3Dry = runCli(db3, '--dry-run --target-version v1.2.0');
    console.log('     Drift dry-run exitCode:', res3Dry.exitCode);

    // ------------------------------------------------------------------------
    // ESCENARIO 4: Base con migrations presentes y estructura física divergente
    // ------------------------------------------------------------------------
    console.log('\n[TEST 4/4] Configurando Escenario 4: Base con migrations y FK rota/faltante...');
    const db4 = 'qa_baseline_scen4_divergent';
    await recreateDatabase(adminClient, db4);
    const client4 = await getDbClient(db4);
    await applyCanonicalCoreSchema(client4);

    // Simular que TypeORM dice que ejecutó AlignSchemaAndRelations
    await client4.query(`
      CREATE TABLE IF NOT EXISTS public.migrations (
        id SERIAL PRIMARY KEY,
        timestamp BIGINT NOT NULL,
        name VARCHAR NOT NULL
      );
      INSERT INTO public.migrations (timestamp, name) VALUES 
        (1790873923138, 'InitialSchema1790873923138'),
        (1790900000000, 'AlignSchemaAndRelations1790900000000');
    `);

    // PERO rompemos la estructura física: eliminamos la FK Department -> District
    await client4.query(`
      ALTER TABLE public.districts DROP CONSTRAINT IF EXISTS "FK_c9efcfefbe4be35cf65c15aa313";
    `);
    await client4.end();

    console.log('  -> Ejecutando apply en base divergente...');
    const res4Apply = runCli(db4, '--apply --target-version v1.0.0');
    console.log('     Divergent apply exitCode:', res4Apply.exitCode);

    // ------------------------------------------------------------------------
    // LIMPIEZA
    // ------------------------------------------------------------------------
    console.log('\n🧹 Limpiando bases de datos de prueba...');
    for (const d of [db1, db2, db3, db4]) {
      await adminClient.query(`
        SELECT pg_terminate_backend(pid) 
        FROM pg_stat_activity 
        WHERE datname = '${d}' AND pid <> pg_backend_pid();
      `);
      await adminClient.query(`DROP DATABASE IF EXISTS "${d}";`);
    }

    console.log('\n' + '='.repeat(70));
    console.log('📊 RESULTADOS COMPLETOS DE LA EJECUCIÓN:');
    console.log('='.repeat(70));
    console.log('\n--- ESCENARIO 1 (DRY-RUN) ---');
    console.log(res1Dry.output);
    console.log('\n--- ESCENARIO 1 (APPLY) ---');
    console.log(res1Apply.output);
    console.log('\n--- ESCENARIO 2 (SYNCED COHERENCE) ---');
    console.log(res2Apply.output);
    console.log('\n--- ESCENARIO 3 (MISMATCH & DRIFT) ---');
    console.log(res3Dry.output);
    console.log('\n--- ESCENARIO 4 (MIGRATIONS OK PERO ESTRUCTURA DIVERGENTE) ---');
    console.log(res4Apply.output);

  } finally {
    await adminClient.end();
  }
}

runTestSuite().catch((e) => {
  console.error('Falla en la suite de pruebas:', e);
  process.exit(1);
});
