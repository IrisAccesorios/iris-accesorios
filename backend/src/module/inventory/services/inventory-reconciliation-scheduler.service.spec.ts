import { Test, TestingModule } from '@nestjs/testing';
import { InventoryReconciliationSchedulerService } from './inventory-reconciliation-scheduler.service';
import { InventoryReconciliationService } from './inventory-reconciliation.service';

describe('InventoryReconciliationSchedulerService (BE-FIX-INV-12)', () => {
  let scheduler: InventoryReconciliationSchedulerService;
  let reconciliationService: any;

  beforeEach(async () => {
    reconciliationService = {
      diagnoseDiscrepancies: jest.fn().mockResolvedValue({
        totalEvaluated: 10,
        discrepanciesCount: 1,
        preMigrationCount: 0,
        postMigrationCount: 1,
        netDiscrepancyUnits: 5,
        dryRun: true,
        items: [],
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryReconciliationSchedulerService,
        {
          provide: InventoryReconciliationService,
          useValue: reconciliationService,
        },
      ],
    }).compile();

    scheduler = module.get<InventoryReconciliationSchedulerService>(
      InventoryReconciliationSchedulerService,
    );
  });

  afterEach(() => {
    scheduler.onModuleDestroy();
  });

  it('debe ejecutar la verificación en modo dry-run y retornar reporte sin disparar alerta si está bajo umbral', async () => {
    const result = await scheduler.runDailyReconciliationCheck();

    expect(reconciliationService.diagnoseDiscrepancies).toHaveBeenCalledWith({
      dryRun: true,
      discrepanciesOnly: true,
    });
    expect(result.alertTriggered).toBe(false);
    expect(result.report.discrepanciesCount).toBe(1);
  });

  it('debe disparar alerta estructurada cuando el número de variantes desfasadas supera el umbral configurable', async () => {
    reconciliationService.diagnoseDiscrepancies.mockResolvedValue({
      totalEvaluated: 20,
      discrepanciesCount: 12, // supera umbral por defecto (5)
      preMigrationCount: 4,
      postMigrationCount: 8,
      netDiscrepancyUnits: 25,
      dryRun: true,
      items: [],
    });

    const result = await scheduler.runDailyReconciliationCheck();

    expect(result.alertTriggered).toBe(true);
    expect(result.thresholds.maxDiscrepanciesCount).toBe(5);
  });

  it('debe disparar alerta estructurada cuando la magnitud del desfase neto en unidades supera el umbral', async () => {
    reconciliationService.diagnoseDiscrepancies.mockResolvedValue({
      totalEvaluated: 10,
      discrepanciesCount: 2,
      preMigrationCount: 1,
      postMigrationCount: 1,
      netDiscrepancyUnits: -150, // supera umbral absoluto (50)
      dryRun: true,
      items: [],
    });

    const result = await scheduler.runDailyReconciliationCheck();

    expect(result.alertTriggered).toBe(true);
  });
});

