import dataSource from '../src/database/data-source';
import * as fs from 'fs';
import * as path from 'path';

/**
 * ============================================================================
 * CLI Runner: Carga Masiva de Datos Maestros de El Salvador (Departamentos / Distritos)
 * Código: CLI-SEED-GEO-001
 * ============================================================================
 * Reglas de Gobernanza:
 *  1. Bloqueo estricto en NODE_ENV=production salvo bandera explícita --force-production.
 *  2. Pre-flight check: verifica existencia de tablas departments y districts.
 *  3. Ejecución 100% atómica e idempotente.
 * ============================================================================
 */
async function runSeedGeo() {
  const isProduction = process.env.NODE_ENV === 'production';
  const hasForceFlag = process.argv.includes('--force-production');

  console.log('================================================================');
  console.log('  RUNNER DE DATOS MAESTROS: DEPARTAMENTOS Y DISTRITOS DE EL SALVADOR');
  console.log('================================================================');
  console.log(`[INFO] Entorno detectado: ${process.env.NODE_ENV || 'development'}`);

  // 1. Guardián de entorno de producción
  if (isProduction && !hasForceFlag) {
    console.error('\n❌ [BLOQUEO DE SEGURIDAD] Ejecución abortada.');
    console.error('El entorno está configurado como PRODUCTION.');
    console.error('Para ejecutar en producción, debe proporcionar explícitamente el flag: --force-production\n');
    process.exit(1);
  }

  // 2. Localizar archivo SQL de seed
  const candidatePaths = [
    path.resolve(__dirname, '../src/database/seeds/seed-el-salvador-departments-districts.sql'),
    path.resolve(__dirname, '../src/database/seed-el-salvador-departments-districts.sql'),
  ];

  let sqlPath = candidatePaths.find(p => fs.existsSync(p));
  if (!sqlPath) {
    console.error('❌ [ERROR] No se encontró el archivo de seed SQL en las rutas estándar.');
    process.exit(1);
  }

  console.log(`[INFO] Archivo seed localizado: ${sqlPath}`);
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  // 3. Conexión a Base de Datos
  await dataSource.initialize();
  console.log(`[INFO] Conectado a PostgreSQL (${dataSource.options.database}).`);

  // 4. Pre-flight Checks (Validar que las migraciones previas existan)
  const tablesCheck = await dataSource.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' 
      AND table_name IN ('departments', 'districts');
  `);

  const foundTables = tablesCheck.map((t: any) => t.table_name);
  if (!foundTables.includes('departments') || !foundTables.includes('districts')) {
    console.error('❌ [PRE-FLIGHT FALLIDO] Las tablas "departments" y/o "districts" no existen en la base de datos.');
    console.error('Asegúrese de ejecutar las migraciones primero: pnpm migration:run');
    await dataSource.destroy();
    process.exit(1);
  }

  // Asegurar el índice único en districts para ON CONFLICT
  await dataSource.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_districts_department_id_name 
    ON public.districts (department_id, name);
  `);

  // 5. Ejecución atómica
  console.log('[PROCESANDO] Ejecutando inserciones masivas idempotentes...');
  const startTime = Date.now();
  await dataSource.query(sqlContent);
  const duration = Date.now() - startTime;

  // 6. Resumen de resultados
  const deptsCount = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const distsCount = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);

  console.log('\n----------------------------------------------------------------');
  console.log('✅ CARGA DE DATOS MAESTROS COMPLETADA EXITOSAMENTE');
  console.log('----------------------------------------------------------------');
  console.log(`  ⏱️  Tiempo de ejecución:  ${duration} ms`);
  console.log(`  📍 Departamentos en BD:   ${deptsCount[0].count} / 14`);
  console.log(`  🏘️  Distritos en BD:       ${distsCount[0].count} / 262`);
  console.log('================================================================\n');

  await dataSource.destroy();
}

runSeedGeo().catch(err => {
  console.error('\n❌ [ERROR FATAL DURANTE LA CARGA]:', err);
  process.exit(1);
});
