// ==============================================================================
// Script: test-backend-bootstrap.ts
// Propósito: Bootstrapping de NestJS conectado a ecom_restore_test_db y verificación de endpoints
// ==============================================================================
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { DataSource } from 'typeorm';
import { LocationsService } from '../src/module/locations/locations.service';

async function testBootstrap() {
  console.log('=================================================================');
  console.log(' TEST DE BOOTSTRAPPING NESTJS SOBRE BASE RESTAURADA             ');
  console.log('=================================================================');
  console.log(`Base de datos objetivo: ${process.env.DB_NAME || 'ecom_restore_test_db'}`);

  // Forzar DB_NAME hacia la base restaurada
  process.env.DB_NAME = process.env.DB_NAME || 'ecom_restore_test_db';

  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn', 'log'] });

  // 1. Verificar DataSource y opciones de TypeORM
  const dataSource = app.get(DataSource);
  console.log(`[PASS] DataSource conectado: ${dataSource.isInitialized}`);
  console.log(`[PASS] Opciones de TypeORM - synchronize: ${(dataSource.options as any).synchronize}`);
  console.log(`[PASS] Base conectada según driver: ${(dataSource.driver as any).database}`);

  if ((dataSource.options as any).synchronize !== false) {
    throw new Error('FALLO CRÍTICO: synchronize DEBE ser false');
  }

  // 2. Verificar llamada de servicio sobre la base restaurada
  const locationsService = app.get(LocationsService);
  const departments = await locationsService.findActiveDepartments();
  console.log(`[PASS] LocationsService.findActiveDepartments() ejecutado exitosamente`);
  console.log(`[PASS] Total de departamentos recuperados: ${departments.length}`);

  if (departments.length !== 14) {
    throw new Error(`Se esperaban 14 departamentos, se obtuvieron ${departments.length}`);
  }

  // Imprimir muestra de departamentos
  console.log('Muestra de departamentos recuperados:');
  departments.slice(0, 5).forEach((d) => console.log(`  - [${d.code}] ${d.name} (ID: ${d.id})`));

  await app.close();
  console.log('=================================================================');
  console.log(' BOOTSTRAPPING Y HEALTHCHECK SUPERADOS CON EXITO (0 EXCEPCIONES) ');
  console.log('=================================================================');
}

testBootstrap().catch((err) => {
  console.error('[FALLO CRÍTICO]', err);
  process.exit(1);
});
