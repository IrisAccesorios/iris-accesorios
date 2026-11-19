import { Client } from 'pg';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '../.env') });

async function inspect() {
  const c = new Client({
    host: 'localhost',
    port: 5432,
    user: 'postgres',
    password: process.env.DB_PASSWORD || 'post20d95a46',
    database: process.env.DB_NAME || 'ecommerce_db',
  });
  await c.connect();

  for (const table of ['orders', 'categories', 'products', 'inventories', 'departments', 'districts', 'users']) {
    const res = await c.query(
      `SELECT column_name, data_type, udt_name, is_nullable, column_default 
       FROM information_schema.columns 
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position;`,
      [table]
    );
    console.log(`\nTable [${table}]:`);
    console.log(res.rows.map(r => `${r.column_name} (${r.udt_name}, nullable=${r.is_nullable}, default=${r.column_default})`).join('\n'));
  }

  // Also check all CHECK constraints in DB
  const checks = await c.query(`
    SELECT
      tc.table_name,
      tc.constraint_name,
      pg_get_constraintdef(c.oid) AS definition
    FROM information_schema.table_constraints tc
    JOIN pg_constraint c ON c.conname = tc.constraint_name
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cl.relnamespace
    WHERE tc.constraint_type = 'CHECK' AND tc.table_schema = 'public' AND ns.nspname = 'public'
      AND c.contype = 'c' AND pg_get_constraintdef(c.oid) NOT LIKE '%NOT NULL%'
    ORDER BY tc.table_name;
  `);
  // Query columns with uppercase/camelCase
  const camelCols = await c.query(`
    SELECT table_name, column_name 
    FROM information_schema.columns 
    WHERE table_schema = 'public' AND column_name ~ '[A-Z]'
    ORDER BY table_name, column_name;
  `);
  console.log('\n--- CamelCase / Quoted columns in PostgreSQL ---');
  console.log(camelCols.rows);

  await c.end();
}

inspect().catch(console.error);
