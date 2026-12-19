import { Test, TestingModule } from '@nestjs/testing';
import { InventoryExpirationSchedulerService } from './inventory-expiration-scheduler.service';
import { InventoryAvailabilityService } from './inventory-availability.service';
import { RESERVATION_CONFIG } from '../config/reservation.config';

describe('InventoryExpirationSchedulerService', () => {
  let scheduler: InventoryExpirationSchedulerService;
  let mockAvailabilityService: any;

  beforeEach(async () => {
    mockAvailabilityService = {
      expireAbandonedReservations: jest.fn().mockResolvedValue({
        evaluatedCount: 2,
        expiredCount: 2,
        skippedCount: 0,
        releasedReservedTotal: 4,
        durationMs: 12,
        batchCount: 1,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InventoryExpirationSchedulerService,
        {
          provide: InventoryAvailabilityService,
          useValue: mockAvailabilityService,
        },
      ],
    }).compile();

    scheduler = module.get<InventoryExpirationSchedulerService>(
      InventoryExpirationSchedulerService,
    );
  });

  afterEach(() => {
    scheduler.onModuleDestroy();
  });

  it('debe ejecutar el ciclo de expiración delegando en availabilityService', async () => {
    const result = await scheduler.runScheduledExpiration(50);

    expect(
      mockAvailabilityService.expireAbandonedReservations,
    ).toHaveBeenCalledWith({
      batchSize: 50,
    });
    expect(result).toBeDefined();
    expect(result?.expiredCount).toBe(2);
  });

  it('debe prevenir ejecuciones concurrentes simultáneas dentro de la misma instancia', async () => {
    let resolveFirst: any;
    mockAvailabilityService.expireAbandonedReservations.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const firstRunPromise = scheduler.runScheduledExpiration();
    const secondRunResult = await scheduler.runScheduledExpiration();

    expect(secondRunResult).toBeNull();

    resolveFirst({
      evaluatedCount: 0,
      expiredCount: 0,
      skippedCount: 0,
      releasedReservedTotal: 0,
      durationMs: 1,
      batchCount: 0,
    });

    const firstRunResult = await firstRunPromise;
    expect(firstRunResult).toBeDefined();
  });

  it('debe limpiar el timer en onModuleDestroy', () => {
    (scheduler as any).timer = setInterval(() => {}, 10000);
    scheduler.onModuleDestroy();
    expect((scheduler as any).timer).toBeNull();
  });
});
