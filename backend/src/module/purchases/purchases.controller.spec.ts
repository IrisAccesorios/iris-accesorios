import { Test, TestingModule } from '@nestjs/testing';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';

describe('PurchasesController', () => {
  let controller: PurchasesController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PurchasesController],
      providers: [
        {
          provide: PurchasesService,
          useValue: {
            uploadInvoice: jest.fn(),
            createNuevoProducto: jest.fn(),
            createReabastecimiento: jest.fn(),
            findAll: jest.fn(),
            getRestockPreview: jest.fn(),
            findByInventory: jest.fn(),
            findOne: jest.fn(),
            updatePurchase: jest.fn(),
            softDelete: jest.fn(),
            reversePurchase: jest.fn().mockResolvedValue({
              purchaseId: 'p-1',
              status: 'REVERSED',
            }),
          },
        },
      ],
    }).compile();

    controller = module.get<PurchasesController>(PurchasesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('POST /purchases/:id/reverse debe invocar purchasesService.reversePurchase', async () => {
    const service = (controller as any).purchasesService;
    const dto: any = { reason: 'Devolución de lote' };
    const user = { id: 'user-1' };
    const res = await controller.reversePurchase('p-1', dto, user);
    expect(res.status).toBe('REVERSED');
    expect(service.reversePurchase).toHaveBeenCalledWith('p-1', dto, 'user-1');
  });
});
