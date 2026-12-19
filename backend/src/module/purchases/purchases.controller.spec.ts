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
            findOneDto: jest.fn(),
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

  it('POST /purchases/new-product debe invocar purchasesService.createNuevoProducto', async () => {
    const service = (controller as any).purchasesService;
    service.createNuevoProducto.mockResolvedValue({
      id: 'purchase-1',
      totalAmount: 100,
    });
    const dto: any = {
      supplierId: 'sup-1',
      purchaseDate: '2026-08-16',
      productName: 'Camisa',
      categoryId: 1,
      brand: 'Zara',
      catalogContext: 'a',
      variants: [{ size: 'M', color: '#000000', quantity: 5, unitCost: 20 }],
    };
    const user = { id: 'user-1' };
    const res = await controller.createNuevoProducto(dto, user);
    expect(res.id).toBe('purchase-1');
    expect(service.createNuevoProducto).toHaveBeenCalledWith(dto, 'user-1');
  });

  it('GET /purchases/:id debe invocar purchasesService.findOneDto', async () => {
    const service = (controller as any).purchasesService;
    service.findOneDto.mockResolvedValue({
      id: 'purchase-1',
      reference: 'CP-0001',
    });
    const res = await controller.findOne('purchase-1');
    expect(res.id).toBe('purchase-1');
    expect(service.findOneDto).toHaveBeenCalledWith('purchase-1');
  });

  it('PATCH /purchases/:id debe invocar purchasesService.updatePurchase', async () => {
    const service = (controller as any).purchasesService;
    service.updatePurchase.mockResolvedValue({
      id: 'purchase-1',
      totalAmount: 150,
    });
    const dto: any = { brand: 'Nike' };
    const user = { id: 'user-1' };
    const res = await controller.updatePurchase('purchase-1', dto, user);
    expect(res.id).toBe('purchase-1');
    expect(service.updatePurchase).toHaveBeenCalledWith(
      'purchase-1',
      dto,
      'user-1',
    );
  });
});
