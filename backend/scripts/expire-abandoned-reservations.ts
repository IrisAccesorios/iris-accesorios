// ==============================================================================
// Script: expire-abandoned-reservations.ts
// Propósito: Comando CLI / Mantenimiento bajo demanda para la expiración
// masiva e idempotente de reservas de inventario vencidas (BE-FIX-INV-06)
// ==============================================================================
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { InventoryAvailabilityService } from '../src/module/inventory/services/inventory-availability.service';
import { RESERVATION_CONFIG } from '../src/module/inventory/config/reservation.config';

interface CliOptions {
  batchSize: number;
  maxBatches: number;
}

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);
  let batchSize = RESERVATION_CONFIG.DEFAULT_BATCH_SIZE;
  let maxBatches = 100;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--batch-size' && args[i + 1]) {
      batchSize = parseInt(args[i + 1], 10);
      i++;
    } else if (args[i] === '--max-batches' && args[i + 1]) {
      maxBatches = parseInt(args[i + 1], 10);
      i++;
    }
  }

  return { batchSize, maxBatches };
}

async function runCli() {
  const { batchSize, maxBatches } = parseArgs();
  console.log('=================================================================');
  console.log(' CLI DE RECUPERACIÓN / EXPIRACIÓN DE RESERVAS DE INVENTARIO      ');
  console.log('=================================================================');
  console.log(`Configuración: batchSize=${batchSize}, maxBatches=${maxBatches}`);

  // Deshabilitar scheduler periódico durante ejecución de CLI de mantenimiento
  process.env.DISABLE_EXPIRATION_SCHEDULER = 'true';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const availabilityService = app.get(InventoryAvailabilityService);

  const overallStart = Date.now();
  let totalEvaluated = 0;
  let totalExpired = 0;
  let totalSkipped = 0;
  let totalReleasedUnits = 0;
  let batchesProcessed = 0;

  try {
    for (let batchNum = 1; batchNum <= maxBatches; batchNum++) {
      const now = new Date();
      const result = await availabilityService.expireAbandonedReservations({
        batchSize,
        now,
      });

      if (result.evaluatedCount === 0) {
        break;
      }

      batchesProcessed++;
      totalEvaluated += result.evaluatedCount;
      totalExpired += result.expiredCount;
      totalSkipped += result.skippedCount;
      totalReleasedUnits += result.releasedReservedTotal;

      console.log(
        `[Lote ${batchNum}] Evaluadas: ${result.evaluatedCount} | Expiradas: ${result.expiredCount} | Omitidas: ${result.skippedCount} | Unidades liberadas: ${result.releasedReservedTotal} (${result.durationMs}ms)`,
      );

      // Si el lote retornó menos registros que el tamaño solicitado, no hay más pendientes
      if (result.evaluatedCount < batchSize) {
        break;
      }
    }

    const totalDurationMs = Date.now() - overallStart;

    console.log('=================================================================');
    console.log(' RESUMEN DE EJECUCIÓN - BE-FIX-INV-06                            ');
    console.log('=================================================================');
    console.log(`Lotes procesados:        ${batchesProcessed}`);
    console.log(`Reservas evaluadas:      ${totalEvaluated}`);
    console.log(`Reservas expiradas:      ${totalExpired}`);
    console.log(`Reservas omitidas/guard: ${totalSkipped}`);
    console.log(`Stock reservado liberado:${totalReleasedUnits}`);
    console.log(`Tiempo total:            ${totalDurationMs}ms`);
    console.log('=================================================================');
  } catch (error: any) {
    console.error('[FALLO CRÍTICO EN CLI DE MANTENIMIENTO]', error);
    process.exitCode = 1;
  } finally {
    await app.close();
  }
}

runCli().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
