// ==============================================================================
// Script: reconcile-inventory-reservations.ts
// Propósito: Comando CLI / Mantenimiento bajo demanda para reconciliar y
// sincronizar deterministamente Inventory.reserved con reservas reales (BE-FIX-INV-07)
// ==============================================================================
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { InventoryAvailabilityService } from '../src/module/inventory/services/inventory-availability.service';

interface CliOptions {
  inventoryId?: string;
  branchId?: string;
  dryRun: boolean;
}

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);
  let inventoryId: string | undefined;
  let branchId: string | undefined;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--inventory-id' && args[i + 1]) {
      inventoryId = args[i + 1];
      i++;
    } else if (args[i] === '--branch-id' && args[i + 1]) {
      branchId = args[i + 1];
      i++;
    } else if (args[i] === '--dry-run') {
      dryRun = true;
    }
  }

  return { inventoryId, branchId, dryRun };
}

async function runCli() {
  const { inventoryId, branchId, dryRun } = parseArgs();
  console.log('=================================================================');
  console.log(' CLI DE RECONCILIACIÓN DE CONTADORES DE RESERVA (BE-FIX-INV-07)  ');
  console.log('=================================================================');
  console.log(`Modo: ${dryRun ? 'DRY-RUN (solo detección)' : 'EJECUCIÓN ATÓMICA (corrección en BD)'}`);
  if (inventoryId) console.log(`Filtro inventoryId: ${inventoryId}`);
  if (branchId) console.log(`Filtro branchId:    ${branchId}`);

  process.env.DISABLE_EXPIRATION_SCHEDULER = 'true';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const availabilityService = app.get(InventoryAvailabilityService);
  const now = new Date();

  try {
    if (dryRun) {
      const report = await availabilityService.detectReservedStockDrift({
        inventoryId,
        branchId,
        now,
      });

      console.log('-----------------------------------------------------------------');
      console.log(`Evaluados:              ${report.evaluatedInventories}`);
      console.log(`¿Existe drift?:         ${report.hasDrift ? 'SÍ' : 'NO'}`);
      console.log(`Total drift absoluto:   ${report.totalDrift}`);
      console.log(`Inventarios con drift:  ${report.divergentInventories.length}`);

      if (report.divergentInventories.length > 0) {
        console.log('\nDetalle de divergencias detectadas:');
        for (const item of report.divergentInventories) {
          console.log(
            `  - [${item.inventoryId}] Actual: ${item.actualReserved} | Esperado: ${item.expectedReserved} | Drift: ${item.drift}`,
          );
        }
      }
    } else {
      const result = await availabilityService.reconcileReservedStock({
        inventoryId,
        branchId,
        now,
      });

      console.log('-----------------------------------------------------------------');
      console.log(`Total evaluados:        ${result.totalEvaluated}`);
      console.log(`Total reconciliados:    ${result.totalReconciled}`);
      console.log(`Total drift detectado:  ${result.totalDriftDetected}`);
      console.log(`Duración:               ${result.durationMs}ms`);

      if (result.items.some((i) => i.reconciled)) {
        console.log('\nInventarios reconciliados:');
        for (const item of result.items.filter((i) => i.reconciled)) {
          console.log(
            `  - [${item.inventoryId}] Previo: ${item.previousReserved} -> Nuevo: ${item.expectedReserved} (Drift corregido: ${item.drift})`,
          );
        }
      }
    }

    console.log('=================================================================');
    console.log(' OPERACIÓN FINALIZADA CON ÉXITO                                  ');
    console.log('=================================================================');
  } catch (error: any) {
    console.error('[FALLO CRÍTICO EN CLI DE RECONCILIACIÓN]', error);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

runCli().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
