import { Test, TestingModule } from '@nestjs/testing';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { InventoryReconciliationService } from './services/inventory-reconciliation.service';
import { InventoryQueryDto } from './dto/inventory-query.dto';

describe('InventoryController', () => {
  let controller: InventoryController;
  let service: Partial<Record<keyof InventoryService, jest.Mock>>;
  let reconciliationService: Partial<
    Record<keyof InventoryReconciliationService, jest.Mock>
  >;

  beforeEach(async () => {
    service = {
      findAll: jest.fn().mockResolvedValue({
        data: [],
        meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
      }),
      findLowStock: jest.fn().mockResolvedValue({
        data: [],
        meta: { total: 0, page: 1, limit: 20, totalPages: 0 },
      }),
      findOne: jest.fn().mockResolvedValue({
        id: 'inv-uuid-1',
        productName: 'Prod 1',
        details: [],
      }),
      findDetails: jest.fn().mockResolvedValue([]),
    };

    reconciliationService = {
      diagnoseDiscrepancies: jest.fn().mockResolvedValue({
        totalEvaluated: 1,
        discrepanciesCount: 0,
        items: [],
      }),
      repairDiscrepancies: jest.fn().mockResolvedValue({
        repairedCount: 1,
        movements: [],
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [InventoryController],
      providers: [
        {
          provide: InventoryService,
          useValue: service,
        },
        {
          provide: InventoryReconciliationService,
          useValue: reconciliationService,
        },
      ],
    }).compile();

    controller = module.get<InventoryController>(InventoryController);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  it('GET / debe invocar inventoryService.findAll', async () => {
    const query: InventoryQueryDto = { page: 1, limit: 10 };
    await controller.findAll(query);
    expect(service.findAll).toHaveBeenCalledWith(query);
  });

  it('GET /low-stock debe invocar inventoryService.findLowStock', async () => {
    await controller.findLowStock(1, 20);
    expect(service.findLowStock).toHaveBeenCalledWith(1, 20);
  });

  it('GET /:id debe invocar inventoryService.findOne', async () => {
    await controller.findOne('inv-uuid-1');
    expect(service.findOne).toHaveBeenCalledWith('inv-uuid-1');
  });

  it('GET /:id/details debe invocar inventoryService.findDetails', async () => {
    await controller.findDetails('inv-uuid-1');
    expect(service.findDetails).toHaveBeenCalledWith('inv-uuid-1');
  });
  it('POST /adjust debe invocar inventoryService.adjustInventory con DTO y usuario autenticado', async () => {
    service.adjustInventory = jest.fn().mockResolvedValue({
      status: 'APPLIED',
      movement: { id: 'mov-1', type: 'Ajuste' },
    });

    const dto: any = {
      inventoryDetailId: 'det-1',
      quantity: 5,
      reason: 'COUNT_CORRECTION',
      notes: 'Conteo periódico físico',
    };
    const mockUser = { userId: 'u-1', branchId: 'b-1' };

    const res = await controller.adjustStock(dto, mockUser);
    expect(res.status).toBe('APPLIED');
    expect(service.adjustInventory).toHaveBeenCalledWith(dto, mockUser);
  });

  it('GET /reconciliation debe invocar reconciliationService.diagnoseDiscrepancies', async () => {
    const query: any = { branchId: 'b-1', dryRun: true };
    const res: any = { setHeader: jest.fn() };
    await controller.reconcileInventory(query, res);
    expect(reconciliationService.diagnoseDiscrepancies).toHaveBeenCalledWith(
      query,
    );
  });

  it('POST /reconciliation/repair debe invocar reconciliationService.repairDiscrepancies', async () => {
    const dto: any = { dryRun: false, approved: true };
    const mockUser = { userId: 'u-1', roles: ['ADMIN'] };
    await controller.repairDiscrepancies(dto, mockUser);
    expect(reconciliationService.repairDiscrepancies).toHaveBeenCalledWith(
      dto,
      mockUser,
    );
  });
});
