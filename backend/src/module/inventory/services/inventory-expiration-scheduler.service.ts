import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InventoryAvailabilityService } from './inventory-availability.service';
import { RESERVATION_CONFIG } from '../config/reservation.config';
import { ReservationExpirationResult } from '../interfaces/inventory-availability.interface';

@Injectable()
export class InventoryExpirationSchedulerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(
    InventoryExpirationSchedulerService.name,
  );
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;

  constructor(
    private readonly availabilityService: InventoryAvailabilityService,
  ) {}

  onApplicationBootstrap(): void {
    // Evita ejecución en ambiente de pruebas automatizadas a menos que sea explícito
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_EXPIRATION_SCHEDULER === 'true'
    ) {
      return;
    }

    const intervalMs =
      Number(process.env.EXPIRATION_CRON_INTERVAL_MS) ||
      RESERVATION_CONFIG.CRON_INTERVAL_MS;

    this.logger.log(
      `[BE-FIX-INV-06] Inicializando scheduler de expiración de reservas cada ${intervalMs}ms`,
    );

    this.timer = setInterval(() => {
      this.runScheduledExpiration().catch((err) => {
        this.logger.error(
          `[BE-FIX-INV-06] Error no capturado en ciclo del scheduler: ${err.message}`,
          err.stack,
        );
      });
    }, intervalMs);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger.log(
        '[BE-FIX-INV-06] Scheduler de expiración de reservas detenido',
      );
    }
  }

  /**
   * Ejecuta una iteración de expiración de reservas por lotes con FOR UPDATE SKIP LOCKED.
   */
  async runScheduledExpiration(
    batchSize?: number,
  ): Promise<ReservationExpirationResult | null> {
    if (this.isProcessing) {
      this.logger.warn(
        '[BE-FIX-INV-06] Omitiendo ciclo: una ejecución previa aún se encuentra en proceso',
      );
      return null;
    }

    this.isProcessing = true;
    try {
      const result = await this.availabilityService.expireAbandonedReservations(
        {
          batchSize: batchSize ?? RESERVATION_CONFIG.DEFAULT_BATCH_SIZE,
        },
      );

      if (result.expiredCount > 0 || result.evaluatedCount > 0) {
        this.logger.log(
          `[BE-FIX-INV-06] Ciclo scheduler finalizado: evaluadas=${result.evaluatedCount}, expiradas=${result.expiredCount}, omitidas=${result.skippedCount}, liberadas=${result.releasedReservedTotal}, duración=${result.durationMs}ms`,
        );
      }

      return result;
    } catch (error: any) {
      this.logger.error(
        `[BE-FIX-INV-06] Fallo al ejecutar expiración programada de reservas: ${error.message}`,
        error.stack,
      );
      throw error;
    } finally {
      this.isProcessing = false;
    }
  }
}
