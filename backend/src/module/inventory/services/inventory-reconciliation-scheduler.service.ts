import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InventoryReconciliationService } from './inventory-reconciliation.service';
import { ReconciliationReport } from '../interfaces/inventory-reconciliation.interface';

export interface ReconciliationCheckResult {
  alertTriggered: boolean;
  thresholds: {
    maxDiscrepanciesCount: number;
    maxNetDiscrepancyUnits: number;
  };
  report: ReconciliationReport;
}

@Injectable()
export class InventoryReconciliationSchedulerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(
    InventoryReconciliationSchedulerService.name,
  );
  private timer: NodeJS.Timeout | null = null;
  private isProcessing = false;

  constructor(
    private readonly reconciliationService: InventoryReconciliationService,
  ) {}

  onApplicationBootstrap(): void {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_RECONCILIATION_SCHEDULER === 'true'
    ) {
      return;
    }

    const intervalMs =
      Number(process.env.RECONCILIATION_CRON_INTERVAL_MS) ||
      24 * 60 * 60 * 1000; // 24 horas por defecto

    this.logger.log(
      `[BE-FIX-INV-12] Inicializando scheduler de reconciliación diaria de inventario cada ${intervalMs}ms`,
    );

    this.timer = setInterval(() => {
      this.runDailyReconciliationCheck().catch((err) => {
        this.logger.error(
          `[BE-FIX-INV-12] Error no capturado en ciclo de reconciliación programada: ${err.message}`,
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
        '[BE-FIX-INV-12] Scheduler de reconciliación diaria de inventario detenido',
      );
    }
  }

  /**
   * Ejecuta la evaluación diagnóstica en modo dry-run y dispara alertas estructuradas ante divergencias.
   */
  async runDailyReconciliationCheck(): Promise<ReconciliationCheckResult> {
    if (this.isProcessing) {
      this.logger.warn(
        '[BE-FIX-INV-12] Ciclo de reconciliación omitido: ya existe una ejecución en curso',
      );
      throw new Error('Ejecución de reconciliación en progreso');
    }

    this.isProcessing = true;
    try {
      const maxCount = Number(process.env.RECONCILIATION_THRESHOLD_COUNT) || 5;
      const maxMagnitude =
        Number(process.env.RECONCILIATION_THRESHOLD_MAGNITUDE) || 50;

      const report = await this.reconciliationService.diagnoseDiscrepancies({
        dryRun: true,
        discrepanciesOnly: true,
      });

      const exceedsCount = report.discrepanciesCount >= maxCount;
      const exceedsMagnitude =
        Math.abs(report.netDiscrepancyUnits) >= maxMagnitude;
      const alertTriggered = exceedsCount || exceedsMagnitude;

      if (alertTriggered) {
        this.logger.warn(
          `[BE-FIX-INV-12] ALERTA DE RECONCILIACIÓN DE INVENTARIO: Se detectaron ${report.discrepanciesCount} variantes con discrepancias contables (Pre: ${report.preMigrationCount}, Post: ${report.postMigrationCount}) y un desfase neto de ${report.netDiscrepancyUnits} unidades. Supera umbrales permitidos (máxCount: ${maxCount}, máxMagnitud: ${maxMagnitude}).`,
        );
      } else {
        this.logger.log(
          `[BE-FIX-INV-12] Verificación de reconciliación completada: ${report.discrepanciesCount} discrepancias dentro de los límites operativos.`,
        );
      }

      return {
        alertTriggered,
        thresholds: {
          maxDiscrepanciesCount: maxCount,
          maxNetDiscrepancyUnits: maxMagnitude,
        },
        report,
      };
    } finally {
      this.isProcessing = false;
    }
  }
}
