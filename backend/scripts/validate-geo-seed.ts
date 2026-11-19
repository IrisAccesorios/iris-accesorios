import dataSource from '../src/database/data-source';

interface ValidationResult {
  check: string;
  status: 'OK' | 'FAIL';
  detail: string;
  countExpected?: number;
  countActual?: number;
}

async function validateGeoSeed() {
  await dataSource.initialize();
  console.log('================================================================');
  console.log('  SUITE DE VALIDACIÓN AUTOMATIZADA POST-CARGA DE SEED GEOGRÁFICO');
  console.log('================================================================\n');

  const results: ValidationResult[] = [];
  let allPassed = true;

  // --------------------------------------------------------------------------
  // VALIDACIÓN A.1: Conteo Exacto de Departamentos (Esperado: 14)
  // --------------------------------------------------------------------------
  const deptsRes = await dataSource.query(`SELECT COUNT(*)::int AS count FROM departments;`);
  const deptsCount = deptsRes[0]?.count || 0;
  const isDeptsOk = deptsCount === 14;
  if (!isDeptsOk) allPassed = false;
  results.push({
    check: 'A.1 Conteo Exacto de Departamentos',
    status: isDeptsOk ? 'OK' : 'FAIL',
    detail: isDeptsOk 
      ? '14 departamentos presentes' 
      : `Discrepancia detectada (esperado 14, encontrado ${deptsCount})`,
    countExpected: 14,
    countActual: deptsCount,
  });

  // --------------------------------------------------------------------------
  // VALIDACIÓN A.2: Conteo Exacto de Distritos (Esperado: 262)
  // --------------------------------------------------------------------------
  const distsRes = await dataSource.query(`SELECT COUNT(*)::int AS count FROM districts;`);
  const distsCount = distsRes[0]?.count || 0;
  const isDistsOk = distsCount === 262;
  if (!isDistsOk) allPassed = false;
  results.push({
    check: 'A.2 Conteo Exacto de Distritos',
    status: isDistsOk ? 'OK' : 'FAIL',
    detail: isDistsOk 
      ? '262 distritos presentes' 
      : `Discrepancia detectada (esperado 262, encontrado ${distsCount})`,
    countExpected: 262,
    countActual: distsCount,
  });

  // --------------------------------------------------------------------------
  // VALIDACIÓN B: Registros Huérfanos en Distritos
  // --------------------------------------------------------------------------
  const orphansQuery = await dataSource.query(`
    SELECT COUNT(*)::int AS count
    FROM districts
    WHERE department_id NOT IN (SELECT id FROM departments);
  `);
  const orphansCount = orphansQuery[0]?.count || 0;
  const isOrphansOk = orphansCount === 0;
  if (!isOrphansOk) allPassed = false;
  results.push({
    check: 'B. Cero Registros Huérfanos en Distritos',
    status: isOrphansOk ? 'OK' : 'FAIL',
    detail: isOrphansOk 
      ? '0 distritos huérfanos. Integridad referencial 100%' 
      : `Se detectaron ${orphansCount} distritos con department_id inexistente`,
    countExpected: 0,
    countActual: orphansCount,
  });

  // --------------------------------------------------------------------------
  // VALIDACIÓN C.1: Unicidad de Códigos de Departamento
  // --------------------------------------------------------------------------
  const dupDeptCodes = await dataSource.query(`
    SELECT code, COUNT(*) AS dup_count
    FROM departments
    GROUP BY code
    HAVING COUNT(*) > 1;
  `);
  const isDeptCodesUnique = dupDeptCodes.length === 0;
  if (!isDeptCodesUnique) allPassed = false;
  results.push({
    check: 'C.1 Unicidad Lógica en departments(code)',
    status: isDeptCodesUnique ? 'OK' : 'FAIL',
    detail: isDeptCodesUnique 
      ? '0 códigos de departamento duplicados' 
      : `Códigos duplicados detectados: ${dupDeptCodes.map((d: any) => d.code).join(', ')}`,
    countExpected: 0,
    countActual: dupDeptCodes.length,
  });

  // --------------------------------------------------------------------------
  // VALIDACIÓN C.2: Unicidad de Distritos por Departamento
  // --------------------------------------------------------------------------
  const dupDistricts = await dataSource.query(`
    SELECT department_id, LOWER(TRIM(name)) AS normalized_name, COUNT(*) AS dup_count
    FROM districts
    GROUP BY department_id, LOWER(TRIM(name))
    HAVING COUNT(*) > 1;
  `);
  const isDistrictsUnique = dupDistricts.length === 0;
  if (!isDistrictsUnique) allPassed = false;
  results.push({
    check: 'C.2 Unicidad Lógica en districts(department_id, name)',
    status: isDistrictsUnique ? 'OK' : 'FAIL',
    detail: isDistrictsUnique 
      ? '0 distritos duplicados por departamento' 
      : `Distritos duplicados detectados: ${dupDistricts.length}`,
    countExpected: 0,
    countActual: dupDistricts.length,
  });

  // --------------------------------------------------------------------------
  // VALIDACIÓN C.3: Existencia de Constraints Físicas en Catálogo de PostgreSQL
  // --------------------------------------------------------------------------
  const constraintsCheck = await dataSource.query(`
    SELECT conname, contype 
    FROM pg_constraint 
    WHERE conrelid IN ('departments'::regclass, 'districts'::regclass)
      AND conname IN ('UQ_departments_code', 'FK_c9efcfefbe4be35cf65c15aa313');
  `);
  const foundConstraints = constraintsCheck.map((c: any) => c.conname);
  const hasFk = foundConstraints.includes('FK_c9efcfefbe4be35cf65c15aa313');
  const hasDeptUq = foundConstraints.includes('UQ_departments_code');
  const isPhysicalConstraintsOk = hasFk && hasDeptUq;
  if (!isPhysicalConstraintsOk) allPassed = false;
  results.push({
    check: 'C.3 Constraints Físicas (FK e Índice Único en BD)',
    status: isPhysicalConstraintsOk ? 'OK' : 'FAIL',
    detail: isPhysicalConstraintsOk
      ? 'Constraints FK_c9efcfefbe4be35cf65c15aa313 y UQ_departments_code verificadas'
      : `Constraints faltantes: ${!hasFk ? 'FK districts->departments' : ''} ${!hasDeptUq ? 'UQ departments(code)' : ''}`.trim(),
  });

  // Imprimir reporte formateado
  console.log('--- REPORTE DE RESULTADOS ---');
  console.table(results.map(r => ({
    'Verificación': r.check,
    'Estado': r.status === 'OK' ? '🟢 OK' : '🔴 FAIL',
    'Esperado': r.countExpected !== undefined ? r.countExpected : 'N/A',
    'Actual': r.countActual !== undefined ? r.countActual : 'N/A',
    'Detalle': r.detail,
  })));

  await dataSource.destroy();

  if (allPassed) {
    console.log('\n================================================================');
    console.log('✅ TODAS LAS COMPROBACIONES PASARON SATISFACTORIAMENTE (6/6)');
    console.log('================================================================\n');
    process.exit(0);
  } else {
    console.error('\n================================================================');
    console.error('❌ SE DETECTARON FALLOS EN LA VALIDACIÓN DEL SEED GEOGRÁFICO');
    console.error('================================================================\n');
    process.exit(1);
  }
}

validateGeoSeed().catch(err => {
  console.error('\n❌ ERROR AL EJECUTAR VALIDACIÓN:', err);
  process.exit(1);
});
