import { Client } from 'pg';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.join(__dirname, '../.env') });

async function checkAll() {
  const dbs = [
    'db_test_scen_01',
    'db_test_scen_02',
    'db_test_scen_03',
    'db_test_scen_04',
    'db_test_scen_05',
    'db_test_scen_06',
    'db_test_scen_08',
    'db_test_scen_09',
  ];

  for (const db of dbs) {
    const c = new Client({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: process.env.DB_PASSWORD || 'post20d95a46',
      database: db,
    });
    await c.connect();
    console.log(`\n================ DATABASE: ${db} ================`);
    
    // Total base tables
    const tblsRes = await c.query(
      `SELECT COUNT(*)::int as count FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';`
    );
    console.log(`Tablas Base (Public): ${tblsRes.rows[0].count}`);

    // Migrations
    try {
      const migsRes = await c.query(`SELECT id, "timestamp", name FROM "migrations" ORDER BY id ASC;`);
      console.log(`Migraciones Registradas: ${migsRes.rows.length}`);
      migsRes.rows.forEach(r => console.log(`   - [ID ${r.id}] ${r.name} (${r.timestamp})`));
    } catch (e: any) {
      console.log(`Migraciones: Tabla no existe (${e.message})`);
    }

    // Schema Version
    try {
      const svRes = await c.query(`SELECT id, version, status, is_current, checksum, applied_at FROM "schema_version" ORDER BY id ASC;`);
      console.log(`Registros schema_version: ${svRes.rows.length}`);
      svRes.rows.forEach(r => console.log(`   - [ID ${r.id}] Version: ${r.version} | Status: ${r.status} | is_current: ${r.is_current} | Checksum: ${r.checksum.substring(0, 16)}...`));
    } catch (e: any) {
      console.log(`schema_version: Tabla no existe`);
    }

    // Geo Master Data
    try {
      const deptsRes = await c.query(`SELECT COUNT(*)::int as count FROM departments;`);
      const distsRes = await c.query(`SELECT COUNT(*)::int as count FROM districts;`);
      console.log(`Datos Geográficos: ${deptsRes.rows[0].count} Departamentos | ${distsRes.rows[0].count} Distritos`);
    } catch (e: any) {
      console.log(`Datos Geográficos: Tablas no disponibles`);
    }

    await c.end();
  }
}

checkAll().catch(console.error);
