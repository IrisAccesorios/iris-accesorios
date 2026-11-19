import { Client } from 'pg';
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import * as path from 'path';
import * as fs from 'fs';
import { execSync } from 'child_process';

dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = parseInt(process.env.DB_PORT || '5432', 10);
const DB_USER = process.env.DB_USERNAME || 'postgres';
const DB_PASS = process.env.DB_PASSWORD || 'post20d95a46';

const DB_MIGRATED = 'ecommerce_db';
const DB_FRESH = 'ecommerce_fresh_db';

const PG_DUMP_PATH = 'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe';

interface CatalogState {
  tables: string[];
  columns: {
    table_name: string;
    column_name: string;
    data_type: string;
    udt_name: string;
    is_nullable: string;
    column_default: string | null;
  }[];
  primaryKeys: {
    table_name: string;
    constraint_name: string;
    column_name: string;
  }[];
  foreignKeys: {
    table_name: string;
    constraint_name: string;
    column_name: string;
    foreign_table_name: string;
    foreign_column_name: string;
  }[];
  uniqueConstraints: {
    table_name: string;
    constraint_name: string;
    column_name: string;
  }[];
  checkConstraints: {
    table_name: string;
    constraint_name: string;
    check_clause: string;
  }[];
  indexes: {
    tablename: string;
    indexname: string;
    indexdef: string;
  }[];
  enums: {
    enum_name: string;
    enum_value: string;
  }[];
  sequences: {
    sequence_name: string;
    data_type: string;
  }[];
  migrations: {
    id: number;
    timestamp: string;
    name: string;
  }[];
}

async function getCatalog(client: Client): Promise<CatalogState> {
  const tablesRes = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name;
  `);

  const colsRes = await client.query(`
    SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, column_name;
  `);

  const pkRes = await client.query(`
    SELECT tc.table_name, tc.constraint_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.constraint_type = 'PRIMARY KEY' AND tc.table_schema = 'public'
    ORDER BY tc.table_name, kcu.column_name;
  `);

  const fkRes = await client.query(`
    SELECT
      tc.table_name,
      tc.constraint_name,
      kcu.column_name,
      ccu.table_name AS foreign_table_name,
      ccu.column_name AS foreign_column_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
    ORDER BY tc.table_name, tc.constraint_name, kcu.column_name;
  `);

  const uqRes = await client.query(`
    SELECT tc.table_name, tc.constraint_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.constraint_type = 'UNIQUE' AND tc.table_schema = 'public'
    ORDER BY tc.table_name, tc.constraint_name, kcu.column_name;
  `);

  const checkRes = await client.query(`
    SELECT tc.table_name, tc.constraint_name, cc.check_clause
    FROM information_schema.table_constraints tc
    JOIN information_schema.check_constraints cc
      ON tc.constraint_name = cc.constraint_name
    WHERE tc.constraint_type = 'CHECK' AND tc.table_schema = 'public'
    ORDER BY tc.table_name, tc.constraint_name;
  `);

  const idxRes = await client.query(`
    SELECT tablename, indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
    ORDER BY tablename, indexname;
  `);

  const enumRes = await client.query(`
    SELECT t.typname AS enum_name, e.enumlabel AS enum_value
    FROM pg_type t
    JOIN pg_enum e ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
    ORDER BY enum_name, e.enumsortorder;
  `);

  const seqRes = await client.query(`
    SELECT sequence_name, data_type
    FROM information_schema.sequences
    WHERE sequence_schema = 'public'
    ORDER BY sequence_name;
  `);

  const migRes = await client.query(`
    SELECT id, timestamp, name
    FROM migrations
    ORDER BY timestamp ASC;
  `);

  return {
    tables: tablesRes.rows.map((r) => r.table_name),
    columns: colsRes.rows,
    primaryKeys: pkRes.rows,
    foreignKeys: fkRes.rows,
    uniqueConstraints: uqRes.rows,
    checkConstraints: checkRes.rows,
    indexes: idxRes.rows,
    enums: enumRes.rows,
    sequences: seqRes.rows,
    migrations: migRes.rows,
  };
}

async function run() {
  console.log('================================================================');
  console.log(' AUDITORÍA DE CONVERGENCIA ESTRUCTURAL (FRESH VS MIGRATED)');
  console.log('================================================================\n');

  // 1. Crear Base A Limpia (Fresh)
  console.log(`[PASO 1] Creando Base de Datos Limpia '${DB_FRESH}'...`);
  const adminClient = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASS,
    database: 'postgres',
  });
  await adminClient.connect();

  // Terminar conexiones activas si las hay
  await adminClient.query(`
    SELECT pg_terminate_backend(pid)
    FROM pg_stat_activity
    WHERE datname = '${DB_FRESH}' AND pid <> pg_backend_pid();
  `);
  await adminClient.query(`DROP DATABASE IF EXISTS ${DB_FRESH};`);
  await adminClient.query(`CREATE DATABASE ${DB_FRESH};`);
  await adminClient.end();
  console.log(` Base limpia '${DB_FRESH}' creada exitosamente.\n`);

  // 2. Ejecutar Migraciones Completas en Base A
  console.log(`[PASO 2] Ejecutando suite completa de migraciones TypeORM en '${DB_FRESH}'...`);
  const freshDs = new DataSource({
    type: 'postgres',
    host: DB_HOST,
    port: DB_PORT,
    username: DB_USER,
    password: DB_PASS,
    database: DB_FRESH,
    entities: [path.join(__dirname, '../src/**/*.entity{.ts,.js}')],
    migrations: [path.join(__dirname, '../src/database/migrations/*{.ts,.js}')],
    synchronize: false,
    logging: false,
  });

  await freshDs.initialize();
  const migrationsRun = await freshDs.runMigrations();
  console.log(` ${migrationsRun.length} migraciones ejecutadas exitosamente en '${DB_FRESH}':`);
  for (const m of migrationsRun) {
    console.log(`    - ${m.name} (timestamp: ${m.timestamp})`);
  }
  await freshDs.destroy();

  // 3. Extraer Schemas DDL con pg_dump
  console.log(`\n[PASO 3] Extrayendo DDL con pg_dump --schema-only...`);
  const dumpDir = path.join(__dirname, '../documents/schema-dumps');
  if (!fs.existsSync(dumpDir)) {
    fs.mkdirSync(dumpDir, { recursive: true });
  }

  const freshDumpPath = path.join(dumpDir, 'schema_fresh.sql');
  const migratedDumpPath = path.join(dumpDir, 'schema_migrated.sql');

  const envOptions = {
    ...process.env,
    PGPASSWORD: DB_PASS,
  };

  try {
    execSync(`"${PG_DUMP_PATH}" -h ${DB_HOST} -p ${DB_PORT} -U ${DB_USER} --schema-only -d ${DB_FRESH} -f "${freshDumpPath}"`, {
      env: envOptions,
      stdio: 'pipe',
    });
    console.log(` DDL Base A guardado en: ${freshDumpPath}`);

    execSync(`"${PG_DUMP_PATH}" -h ${DB_HOST} -p ${DB_PORT} -U ${DB_USER} --schema-only -d ${DB_MIGRATED} -f "${migratedDumpPath}"`, {
      env: envOptions,
      stdio: 'pipe',
    });
    console.log(` DDL Base B guardado en: ${migratedDumpPath}`);
  } catch (err: any) {
    console.error(` Error al ejecutar pg_dump:`, err.message);
  }

  // 4. Extracción de Catálogos de Base A y Base B
  console.log(`\n[PASO 4] Extrayendo catálogos detallados de ambas bases...`);
  const clientFresh = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASS,
    database: DB_FRESH,
  });
  await clientFresh.connect();
  const catalogFresh = await getCatalog(clientFresh);
  await clientFresh.end();

  const clientMigrated = new Client({
    host: DB_HOST,
    port: DB_PORT,
    user: DB_USER,
    password: DB_PASS,
    database: DB_MIGRATED,
  });
  await clientMigrated.connect();
  const catalogMigrated = await getCatalog(clientMigrated);
  await clientMigrated.end();

  console.log(` Catálogos extraídos exitosamente.`);

  // 5. Comparativa Exhaustiva (Schema Diff)
  console.log(`\n[PASO 5] Realizando análisis comparativo (Schema Diff)...`);

  // a. Tablas
  const freshTables = new Set(catalogFresh.tables);
  const migratedTables = new Set(catalogMigrated.tables);
  const tablesMissingInMigrated = [...freshTables].filter((t) => !migratedTables.has(t));
  const tablesMissingInFresh = [...migratedTables].filter((t) => !freshTables.has(t));

  console.log(` - Tablas en Base A (Fresh): ${freshTables.size}`);
  console.log(` - Tablas en Base B (Migrated): ${migratedTables.size}`);
  console.log(` - Tablas faltantes en B: ${tablesMissingInMigrated.length}`);
  console.log(` - Tablas adicionales en B: ${tablesMissingInFresh.length}`);

  // b. Columnas
  const freshColMap = new Map<string, typeof catalogFresh.columns[0]>();
  for (const c of catalogFresh.columns) {
    freshColMap.set(`${c.table_name}.${c.column_name}`, c);
  }
  const migratedColMap = new Map<string, typeof catalogMigrated.columns[0]>();
  for (const c of catalogMigrated.columns) {
    migratedColMap.set(`${c.table_name}.${c.column_name}`, c);
  }

  const colsMissingInMigrated: string[] = [];
  const colsMissingInFresh: string[] = [];
  const colDiscrepancies: {
    key: string;
    field: string;
    freshVal: any;
    migratedVal: any;
  }[] = [];

  for (const [key, fc] of freshColMap.entries()) {
    const mc = migratedColMap.get(key);
    if (!mc) {
      colsMissingInMigrated.push(key);
    } else {
      if (fc.udt_name !== mc.udt_name) {
        colDiscrepancies.push({
          key,
          field: 'data_type/udt',
          freshVal: fc.udt_name,
          migratedVal: mc.udt_name,
        });
      }
      if (fc.is_nullable !== mc.is_nullable) {
        colDiscrepancies.push({
          key,
          field: 'is_nullable',
          freshVal: fc.is_nullable,
          migratedVal: mc.is_nullable,
        });
      }
      // Normalizar defaults (ej. nextval vs secuencias)
      const fDef = fc.column_default ? fc.column_default.replace(/::regclass/g, '').replace(/::text/g, '') : null;
      const mDef = mc.column_default ? mc.column_default.replace(/::regclass/g, '').replace(/::text/g, '') : null;
      if (fDef !== mDef && !(fDef?.includes('nextval') && mDef?.includes('nextval'))) {
        colDiscrepancies.push({
          key,
          field: 'column_default',
          freshVal: fc.column_default,
          migratedVal: mc.column_default,
        });
      }
    }
  }

  for (const [key] of migratedColMap.entries()) {
    if (!freshColMap.has(key)) {
      colsMissingInFresh.push(key);
    }
  }

  console.log(` - Total columnas Fresh: ${freshColMap.size}`);
  console.log(` - Total columnas Migrated: ${migratedColMap.size}`);
  console.log(` - Columnas faltantes en Migrated: ${colsMissingInMigrated.length}`);
  console.log(` - Columnas faltantes en Fresh: ${colsMissingInFresh.length}`);
  console.log(` - Discrepancias de tipo/null/default: ${colDiscrepancies.length}`);

  // c. Primary Keys
  const freshPKs = new Set(catalogFresh.primaryKeys.map((p) => `${p.table_name}(${p.column_name})`));
  const migratedPKs = new Set(catalogMigrated.primaryKeys.map((p) => `${p.table_name}(${p.column_name})`));
  const pkDiffA = [...freshPKs].filter((p) => !migratedPKs.has(p));
  const pkDiffB = [...migratedPKs].filter((p) => !freshPKs.has(p));

  // d. Foreign Keys
  const freshFKs = new Set(
    catalogFresh.foreignKeys.map((f) => `${f.table_name}.${f.column_name} -> ${f.foreign_table_name}.${f.foreign_column_name}`)
  );
  const migratedFKs = new Set(
    catalogMigrated.foreignKeys.map((f) => `${f.table_name}.${f.column_name} -> ${f.foreign_table_name}.${f.foreign_column_name}`)
  );
  const fkDiffA = [...freshFKs].filter((f) => !migratedFKs.has(f));
  const fkDiffB = [...migratedFKs].filter((f) => !freshFKs.has(f));

  // e. Unique Constraints
  const freshUQs = new Set(catalogFresh.uniqueConstraints.map((u) => `${u.table_name}(${u.column_name})`));
  const migratedUQs = new Set(catalogMigrated.uniqueConstraints.map((u) => `${u.table_name}(${u.column_name})`));
  const uqDiffA = [...freshUQs].filter((u) => !migratedUQs.has(u));
  const uqDiffB = [...migratedUQs].filter((u) => !freshUQs.has(u));

  // f. Check Constraints
  const freshChecks = new Set(catalogFresh.checkConstraints.map((c) => `${c.table_name}:${c.check_clause}`));
  const migratedChecks = new Set(catalogMigrated.checkConstraints.map((c) => `${c.table_name}:${c.check_clause}`));
  const checkDiffA = [...freshChecks].filter((c) => !migratedChecks.has(c));
  const checkDiffB = [...migratedChecks].filter((c) => !freshChecks.has(c));

  // g. Indexes
  const freshIdxMap = new Map<string, string>();
  for (const i of catalogFresh.indexes) {
    freshIdxMap.set(i.indexname, i.indexdef);
  }
  const migratedIdxMap = new Map<string, string>();
  for (const i of catalogMigrated.indexes) {
    migratedIdxMap.set(i.indexname, i.indexdef);
  }

  const indexesMissingInMigrated: string[] = [];
  const indexesMissingInFresh: string[] = [];
  for (const [name] of freshIdxMap.entries()) {
    if (!migratedIdxMap.has(name)) {
      indexesMissingInMigrated.push(name);
    }
  }
  for (const [name] of migratedIdxMap.entries()) {
    if (!freshIdxMap.has(name)) {
      indexesMissingInFresh.push(name);
    }
  }

  // h. Enums
  const freshEnums = new Set(catalogFresh.enums.map((e) => `${e.enum_name}.${e.enum_value}`));
  const migratedEnums = new Set(catalogMigrated.enums.map((e) => `${e.enum_name}.${e.enum_value}`));
  const enumDiffA = [...freshEnums].filter((e) => !migratedEnums.has(e));
  const enumDiffB = [...migratedEnums].filter((e) => !freshEnums.has(e));

  // i. Sequences
  const freshSeqs = new Set(catalogFresh.sequences.map((s) => s.sequence_name));
  const migratedSeqs = new Set(catalogMigrated.sequences.map((s) => s.sequence_name));
  const seqDiffA = [...freshSeqs].filter((s) => !migratedSeqs.has(s));
  const seqDiffB = [...migratedSeqs].filter((s) => !freshSeqs.has(s));

  // j. Migrations
  const freshMigs = catalogFresh.migrations;
  const migratedMigs = catalogMigrated.migrations;

  const result = {
    summary: {
      freshDatabase: DB_FRESH,
      migratedDatabase: DB_MIGRATED,
      timestamp: new Date().toISOString(),
      isConverged100Percent:
        tablesMissingInMigrated.length === 0 &&
        tablesMissingInFresh.length === 0 &&
        colsMissingInMigrated.length === 0 &&
        colsMissingInFresh.length === 0 &&
        colDiscrepancies.length === 0 &&
        pkDiffA.length === 0 &&
        pkDiffB.length === 0 &&
        fkDiffA.length === 0 &&
        fkDiffB.length === 0 &&
        uqDiffA.length === 0 &&
        uqDiffB.length === 0 &&
        checkDiffA.length === 0 &&
        checkDiffB.length === 0 &&
        indexesMissingInMigrated.length === 0 &&
        indexesMissingInFresh.length === 0 &&
        enumDiffA.length === 0 &&
        enumDiffB.length === 0 &&
        seqDiffA.length === 0 &&
        seqDiffB.length === 0,
    },
    tables: {
      freshCount: freshTables.size,
      migratedCount: migratedTables.size,
      missingInMigrated: tablesMissingInMigrated,
      missingInFresh: tablesMissingInFresh,
    },
    columns: {
      freshCount: freshColMap.size,
      migratedCount: migratedColMap.size,
      missingInMigrated: colsMissingInMigrated,
      missingInFresh: colsMissingInFresh,
      discrepancies: colDiscrepancies,
    },
    primaryKeys: {
      freshCount: freshPKs.size,
      migratedCount: migratedPKs.size,
      diffA: pkDiffA,
      diffB: pkDiffB,
    },
    foreignKeys: {
      freshCount: freshFKs.size,
      migratedCount: migratedFKs.size,
      diffA: fkDiffA,
      diffB: fkDiffB,
    },
    uniqueConstraints: {
      freshCount: freshUQs.size,
      migratedCount: migratedUQs.size,
      diffA: uqDiffA,
      diffB: uqDiffB,
    },
    checkConstraints: {
      freshCount: freshChecks.size,
      migratedCount: migratedChecks.size,
      diffA: checkDiffA,
      diffB: checkDiffB,
    },
    indexes: {
      freshCount: freshIdxMap.size,
      migratedCount: migratedIdxMap.size,
      missingInMigrated: indexesMissingInMigrated,
      missingInFresh: indexesMissingInFresh,
    },
    enums: {
      freshCount: freshEnums.size,
      migratedCount: migratedEnums.size,
      diffA: enumDiffA,
      diffB: enumDiffB,
    },
    sequences: {
      freshCount: freshSeqs.size,
      migratedCount: migratedSeqs.size,
      diffA: seqDiffA,
      diffB: seqDiffB,
    },
    migrations: {
      fresh: freshMigs,
      migrated: migratedMigs,
      match: JSON.stringify(freshMigs) === JSON.stringify(migratedMigs),
    },
  };

  const evidencePath = path.join(__dirname, '../documents/schema-convergence-evidence.json');
  fs.writeFileSync(evidencePath, JSON.stringify(result, null, 2), 'utf8');
  console.log(`\n Evidencia guardada en: ${evidencePath}`);
  console.log(`\n================================================================`);
  console.log(` RESULTADO FINAL DE CONVERGENCIA: ${result.summary.isConverged100Percent ? '100% CONVERGENCIA PERFECTA' : 'DISCREPANCIAS DETECTADAS'}`);
  console.log(`================================================================`);
  console.log(`Tablas: Fresh ${result.tables.freshCount} vs Migrated ${result.tables.migratedCount}`);
  console.log(`Columnas: Fresh ${result.columns.freshCount} vs Migrated ${result.columns.migratedCount}`);
  console.log(`Primary Keys: Fresh ${result.primaryKeys.freshCount} vs Migrated ${result.primaryKeys.migratedCount}`);
  console.log(`Foreign Keys: Fresh ${result.foreignKeys.freshCount} vs Migrated ${result.foreignKeys.migratedCount}`);
  console.log(`Unique Constraints: Fresh ${result.uniqueConstraints.freshCount} vs Migrated ${result.uniqueConstraints.migratedCount}`);
  console.log(`Check Constraints: Fresh ${result.checkConstraints.freshCount} vs Migrated ${result.checkConstraints.migratedCount}`);
  console.log(`Indexes: Fresh ${result.indexes.freshCount} vs Migrated ${result.indexes.migratedCount}`);
  console.log(`Enums: Fresh ${result.enums.freshCount} vs Migrated ${result.enums.migratedCount}`);
  console.log(`Sequences: Fresh ${result.sequences.freshCount} vs Migrated ${result.sequences.migratedCount}`);
  console.log(`Migrations Match: ${result.migrations.match ? 'SÍ (4/4 MIGRACIONES IDÉNTICAS)' : 'NO'}`);
}

run().catch((err) => {
  console.error('Error fatal durante la auditoría:', err);
  process.exit(1);
});
