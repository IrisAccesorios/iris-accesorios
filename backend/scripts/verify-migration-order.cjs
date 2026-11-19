'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'src', 'database', 'migrations');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'migration-map.json'), 'utf8'));
const files = fs.readdirSync(dir).filter((name) => name.endsWith('.ts')).sort();
const expected = manifest.migrations.map((entry) => entry.corrected_filename);
const errors = [];

if (files.length !== 29 || expected.length !== 29) {
  errors.push(`Se esperaban 29 migraciones; archivos=${files.length}, manifest=${expected.length}`);
}
if (JSON.stringify(files) !== JSON.stringify(expected)) {
  errors.push('La secuencia de archivos no coincide con migration-map.json');
}

for (const entry of manifest.migrations) {
  const filename = entry.corrected_filename;
  const timestamp = filename.split('-', 1)[0];
  if (!/^\d{13}$/.test(timestamp)) {
    errors.push(`Timestamp inválido en ${filename}`);
    continue;
  }
  const source = fs.readFileSync(path.join(dir, filename), 'utf8');
  if (!source.includes(`class ${entry.corrected_class}`)) {
    errors.push(`Clase distinta al manifest en ${filename}`);
  }
  if (!source.includes(`name = '${entry.corrected_class}'`)) {
    errors.push(`Propiedad name distinta al manifest en ${filename}`);
  }
}

const names = expected.join('\n');
const initial = expected.findIndex((x) => x.includes('-InitialSchema.ts'));
const isolate = expected.findIndex((x) => x.includes('-IsolateInventoryReservationsByVariant.ts'));
const enumAdd = expected.findIndex((x) => x.includes('-AddAmbiguousHistoricalReservationStatus.ts'));
const backfill = expected.findIndex((x) => x.includes('-EnforceProductVariantInReservations.ts'));
if (initial !== 0 || !(isolate < enumAdd && enumAdd + 1 === backfill)) {
  errors.push('Orden incorrecto de InitialSchema / Isolate / ENUM / backfill');
}
const enumText = fs.readFileSync(path.join(dir, expected[enumAdd]), 'utf8');
const backfillText = fs.readFileSync(path.join(dir, expected[backfill]), 'utf8');
if (!enumText.includes("ADD VALUE IF NOT EXISTS 'AMBIGUOUS_HISTORICAL'")) {
  errors.push('La migración separada no agrega el valor del ENUM');
}
if (backfillText.includes('ADD VALUE')) {
  errors.push('El backfill aún altera el ENUM en la misma transacción');
}
if (new Set(expected).size !== expected.length) {
  errors.push('Hay nombres de migración duplicados');
}

if (errors.length) {
  console.error('VERIFICACIÓN FALLIDA:\n' + errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`OK: ${files.length} migraciones, 13 dígitos, InitialSchema primero, ENUM separado del UPDATE.`);
  console.log(`Primer archivo: ${expected[0]}`);
  console.log(`Último archivo: ${expected[expected.length - 1]}`);
}
