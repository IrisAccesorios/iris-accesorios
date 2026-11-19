import dataSource from '../src/database/data-source';
import * as fs from 'fs';
import * as path from 'path';

interface IdSnapshot {
  id: number;
  name: string;
  code?: string;
  department_id?: number;
}

async function runQaResilience() {
  await dataSource.initialize();
  console.log('================================================================');
  console.log('SUITE DE PRUEBAS DE RESILIENCIA Y CARGA DE SEED (QA-RES-SEED-01)');
  console.log('Motor: PostgreSQL | Base de Datos: ecommerce_db');
  console.log('================================================================\n');

  const seedSqlPath = path.resolve(__dirname, '../src/database/seed-el-salvador-departments-districts.sql');
  const seedSql = fs.readFileSync(seedSqlPath, 'utf8');

  // Asegurar el índice único en districts para ON CONFLICT
  await dataSource.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_districts_department_id_name 
    ON public.districts (department_id, name);
  `);

  // ==========================================================================
  // ESCENARIO 1: CARGA INICIAL SOBRE TABLAS LIMPIAS
  // ==========================================================================
  console.log('--- ESCENARIO 1: Carga Inicial en Estado Limpio ---');
  // Limpiar districts y departments de forma segura
  await dataSource.query(`TRUNCATE TABLE public.districts, public.departments RESTART IDENTITY CASCADE;`);
  console.log('[SETUP] Tablas districts y departments truncadas con RESTART IDENTITY.');

  const preDepts = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const preDists = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);
  console.log(`[VERIFICACIÓN PREVIA] Departamentos: ${preDepts[0].count} | Distritos: ${preDists[0].count}`);

  const startT1 = Date.now();
  await dataSource.query(seedSql);
  const durT1 = Date.now() - startT1;

  const post1Depts = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const post1Dists = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);
  console.log(`[EJECUCIÓN 1] Completada en ${durT1}ms.`);
  console.log(`  -> Conteo Departamentos: ${post1Depts[0].count} (Esperado: 14)`);
  console.log(`  -> Conteo Distritos:     ${post1Dists[0].count} (Esperado: 262)`);

  if (post1Depts[0].count !== 14 || post1Dists[0].count !== 262) {
    throw new Error('FALLO ESCENARIO 1: Los conteos iniciales no coinciden.');
  }
  console.log('✅ ESCENARIO 1 PASADO CON ÉXITO.\n');

  // Capturar snapshot de IDs tras la 1ª ejecución
  const deptsSnapshot1: IdSnapshot[] = await dataSource.query(`SELECT id, code, name FROM departments ORDER BY id;`);
  const distsSnapshot1: IdSnapshot[] = await dataSource.query(`SELECT id, department_id, name FROM districts ORDER BY id;`);

  // ==========================================================================
  // ESCENARIO 2: RE-EJECUCIÓN E IDEMPOTENCIA (2ª y 3ª EJECUCIÓN)
  // ==========================================================================
  console.log('--- ESCENARIO 2: Re-ejecución e Idempotencia Consecutiva ---');

  // Segunda ejecución
  const startT2 = Date.now();
  await dataSource.query(seedSql);
  const durT2 = Date.now() - startT2;
  const post2Depts = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const post2Dists = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);
  console.log(`[EJECUCIÓN 2] Completada en ${durT2}ms.`);
  console.log(`  -> Conteo Departamentos: ${post2Depts[0].count} (Esperado: 14)`);
  console.log(`  -> Conteo Distritos:     ${post2Dists[0].count} (Esperado: 262)`);

  // Tercera ejecución
  const startT3 = Date.now();
  await dataSource.query(seedSql);
  const durT3 = Date.now() - startT3;
  const post3Depts = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const post3Dists = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);
  console.log(`[EJECUCIÓN 3] Completada en ${durT3}ms.`);
  console.log(`  -> Conteo Departamentos: ${post3Depts[0].count} (Esperado: 14)`);
  console.log(`  -> Conteo Distritos:     ${post3Dists[0].count} (Esperado: 262)`);

  // Comparación estricta de Inmutabilidad de IDs
  const deptsSnapshot3: IdSnapshot[] = await dataSource.query(`SELECT id, code, name FROM departments ORDER BY id;`);
  const distsSnapshot3: IdSnapshot[] = await dataSource.query(`SELECT id, department_id, name FROM districts ORDER BY id;`);

  let idMutations = 0;
  for (let i = 0; i < deptsSnapshot1.length; i++) {
    if (deptsSnapshot1[i].id !== deptsSnapshot3[i].id || deptsSnapshot1[i].code !== deptsSnapshot3[i].code) {
      idMutations++;
    }
  }

  for (let i = 0; i < distsSnapshot1.length; i++) {
    if (distsSnapshot1[i].id !== distsSnapshot3[i].id || distsSnapshot1[i].name !== distsSnapshot3[i].name) {
      idMutations++;
    }
  }

  console.log(`[AUDITORÍA DE INMUTABILIDAD] Mutaciones de IDs detectadas: ${idMutations}`);
  if (idMutations > 0 || post3Depts[0].count !== 14 || post3Dists[0].count !== 262) {
    throw new Error('FALLO ESCENARIO 2: Mutación de IDs o conteos inestables.');
  }
  console.log('✅ ESCENARIO 2 PASADO CON ÉXITO: 100% Idempotente, 0 IDs alterados.\n');

  // ==========================================================================
  // ESCENARIO 3: FALLO CONTROLADO Y ROLLBACK TRANSACCIONAL ATÓMICO
  // ==========================================================================
  console.log('--- ESCENARIO 3: Prueba de Fallo Controlado y Rollback Atómico ---');
  // Truncar para probar la garantía de "0 registros insertados" tras falla
  await dataSource.query(`TRUNCATE TABLE public.districts, public.departments RESTART IDENTITY CASCADE;`);
  console.log('[SETUP] Tablas truncadas para evaluar atomicidad.');

  // Inyectar un error intencional: Distrito con department_code inválido 'INVALID_XX' que forzará NOT NULL o fallo
  // O violar un constraint de tipo en un distrito intermedio (fila 150)
  const faultySeedSql = seedSql.replace(
    "('SS', 'San Salvador'),",
    "('XX_CORRUPT_CODE', 'San Salvador'),"
  );

  // En el script original con CTE, si un código no existe, o si forzamos un valor NULL en columna NOT NULL:
  // Forcemos un error que PostgreSQL rechace tajantemente: insertar un valor NULL en name (NOT NULL)
  const corruptSql = seedSql.replace(
    "('SS', 'San Salvador'),",
    "('SS', NULL),"
  );

  console.log('[TEST] Inyectando error fatal en distrito 150: name = NULL (viola restricción NOT NULL en districts.name)...');

  let errorCaught = false;
  try {
    await dataSource.query(corruptSql);
  } catch (err: any) {
    errorCaught = true;
    console.log(`[ROLLBACK ACTIVADO] PostgreSQL rechazó la transacción: "${err.message.split('\n')[0]}"`);
    // Limpiar estado de transacción abortada en la conexión
    await dataSource.query(`ROLLBACK;`).catch(() => {});
  }

  if (!errorCaught) {
    throw new Error('FALLO ESCENARIO 3: El script corrupto no generó error.');
  }

  // Verificar que la base de datos esté en CERO registros (Rollback total)
  const rollbackDepts = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const rollbackDists = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);

  console.log(`[VERIFICACIÓN DE ATOMICIDAD TRAS FALLO]`);
  console.log(`  -> Departamentos en BD: ${rollbackDepts[0].count} (Esperado: 0)`);
  console.log(`  -> Distritos en BD:     ${rollbackDists[0].count} (Esperado: 0)`);

  if (rollbackDepts[0].count !== 0 || rollbackDists[0].count !== 0) {
    throw new Error('FALLO ESCENARIO 3: Se detectaron escrituras parciales. La atomicidad falló.');
  }
  console.log('✅ ESCENARIO 3 PASADO CON ÉXITO: Rollback 100% confirmado, 0 registros residuales.\n');

  // ==========================================================================
  // RESTAURACIÓN FINAL: Dejar la base en estado 100% seeded
  // ==========================================================================
  console.log('[RESTAURACIÓN FINAL] Re-ejecutando seed oficial para dejar la base lista...');
  await dataSource.query(seedSql);
  const finalDepts = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const finalDists = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);
  console.log(`[ESTADO FINAL] Departamentos: ${finalDepts[0].count} | Distritos: ${finalDists[0].count}`);

  await dataSource.destroy();
  console.log('\n================================================================');
  console.log('TODAS LAS PRUEBAS DE RESILIENCIA Y QA FINALIZARON CON ÉXITO (3/3)');
  console.log('================================================================');
}

runQaResilience().catch(err => {
  console.error('ERROR EN SUITE QA:', err);
  process.exit(1);
});
