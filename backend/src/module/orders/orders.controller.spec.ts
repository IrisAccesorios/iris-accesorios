import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { CheckoutDto } from './dto/checkout.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { CheckoutSource } from './enums/checkout-source.enum';
import { DeliveryType } from './enums/delivery-type.enum';
import { PaymentMethod } from '../payments/enums/payment-method.enum';
import { OrderStatus } from './enums/order-status.enum';

describe('OrdersController', () => {
  let controller: OrdersController;
  let ordersService: any;

  beforeEach(async () => {
    ordersService = {
      checkout: jest.fn(),
      create: jest.fn(),
      findOne: jest.fn(),
      findOneByOrderNumber: jest.fn(),
      updateStatus: jest.fn(),
      getAuditHistory: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OrdersController],
      providers: [{ provide: OrdersService, useValue: ordersService }],
    }).compile();

    controller = module.get<OrdersController>(OrdersController);
  });

  it('debe estar definido el controlador', () => {
    expect(controller).toBeDefined();
  });

  describe('checkout', () => {
    const checkoutDto: CheckoutDto = {
      source: CheckoutSource.BUY_NOW,
      contact: {
        fullName: 'Juan Perez',
        email: 'juan@example.com',
        phone: '+50370000000',
      },
      delivery: {
        deliveryType: DeliveryType.HOME_DELIVERY,
        departmentId: 'SS',
        districtId: 'San_Salvador',
        city: 'San Salvador',
        addressLine: 'Calle 1',
      },
      paymentMethod: PaymentMethod.CARD,
    };
    const validIdempotencyKey = '123e4567-e89b-12d3-a456-426614174000';

    it('debe lanzar BadRequestException si falta el header Idempotency-Key', async () => {
      try {
        await controller.checkout(checkoutDto, { user: null }, undefined);
        fail('Debería haber lanzado BadRequestException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(BadRequestException);
        const res = error.getResponse();
        expect(res.code).toBe('MISSING_IDEMPOTENCY_KEY');
      }
    });

    it('debe lanzar BadRequestException si el header Idempotency-Key no es un UUID v4 válido', async () => {
      try {
        await controller.checkout(
          checkoutDto,
          { user: null },
          'invalid-uuid-key',
        );
        fail('Debería haber lanzado BadRequestException');
      } catch (error: any) {
        expect(error).toBeInstanceOf(BadRequestException);
        const res = error.getResponse();
        expect(res.code).toBe('INVALID_IDEMPOTENCY_KEY');
      }
    });

    it('debe llamar a ordersService.checkout con los parámetros correctos cuando la idempotency-key es válida', async () => {
      const req = { user: { id: 'user-123' } };
      const mockOrder = { id: 'order-123', orderNumber: 'A1B2C3D4' };
      ordersService.checkout.mockResolvedValue(mockOrder);

      const result = await controller.checkout(
        checkoutDto,
        req,
        validIdempotencyKey,
      );

      expect(ordersService.checkout).toHaveBeenCalledWith(
        checkoutDto,
        'user-123',
        validIdempotencyKey,
        undefined,
        undefined,
        undefined,
      );
      expect(result).toEqual(mockOrder);
    });
  });

  describe('create', () => {
    it('debe llamar a ordersService.create con CreateOrderDto y el id de usuario autenticado si existe', async () => {
      const dto: CreateOrderDto = {
        customerEmail: 'juan@example.com',
        customerName: 'Juan Perez',
      } as any;
      const req = { user: { id: 'auth-user-123' } };
      const mockOrder = { id: 'order-1' };
      ordersService.create.mockResolvedValue(mockOrder);

      const result = await controller.create(dto, req);
      expect(ordersService.create).toHaveBeenCalledWith(dto, 'auth-user-123');
      expect(result).toEqual(mockOrder);
    });

    it('debe llamar a ordersService.create con undefined si no hay usuario autenticado (invitado)', async () => {
      const dto: CreateOrderDto = {
        customerEmail: 'invitado@example.com',
      } as any;
      const req = { user: undefined };
      const mockOrder = { id: 'order-guest-1' };
      ordersService.create.mockResolvedValue(mockOrder);

      const result = await controller.create(dto, req);
      expect(ordersService.create).toHaveBeenCalledWith(dto, undefined);
      expect(result).toEqual(mockOrder);
    });
  });

  describe('findOneByOrderNumber', () => {
    it('debe llamar a ordersService.findOneByOrderNumber con orderNumber, req.user y X-Order-Access-Token', async () => {
      const mockOrder = { orderNumber: 'A7K29P4Q', status: 'NEW' };
      const req = { user: { id: 'customer-1' } };
      const accessToken = 'guest-token-123';

      ordersService.findOneByOrderNumber.mockResolvedValue(mockOrder);

      const result = await controller.findOneByOrderNumber(
        'A7K29P4Q',
        req,
        accessToken,
      );
      expect(ordersService.findOneByOrderNumber).toHaveBeenCalledWith(
        'A7K29P4Q',
        req.user,
        'guest-token-123',
      );
      expect(result).toEqual(mockOrder);
    });
  });

  describe('updateStatus', () => {
    it('debe llamar a ordersService.updateStatus con ID, UpdateOrderStatusDto y el usuario autenticado', async () => {
      const updateDto: UpdateOrderStatusDto = {
        status: OrderStatus.PENDING,
        notes: 'Entrega en proceso',
      };
      const mockOrder = { id: 'order-99', status: OrderStatus.PENDING };
      const req = {
        user: { id: 'user-admin-1', roles: ['ADMIN'] },
      };
      ordersService.updateStatus.mockResolvedValue(mockOrder);

      const result = await controller.updateStatus('order-99', updateDto, req);
      expect(ordersService.updateStatus).toHaveBeenCalledWith(
        'order-99',
        updateDto,
        req.user,
      );
      expect(result).toEqual(mockOrder);
    });

    it('debe tolerar req sin usuario o indefinido pasando undefined como actor', async () => {
      const updateDto: UpdateOrderStatusDto = {
        status: OrderStatus.CANCELLED,
      };
      const mockOrder = { id: 'order-99', status: OrderStatus.CANCELLED };
      ordersService.updateStatus.mockResolvedValue(mockOrder);

      const result = await controller.updateStatus('order-99', updateDto);
      expect(ordersService.updateStatus).toHaveBeenCalledWith(
        'order-99',
        updateDto,
        undefined,
      );
      expect(result).toEqual(mockOrder);
    });
  });

  describe('getAuditHistory', () => {
    it('debe llamar a ordersService.getAuditHistory con el identificador, req.user y token de invitado', async () => {
      const mockResult = {
        orderId: 'uuid-1',
        orderNumber: 'A7K29P4Q',
        history: [],
      };
      ordersService.getAuditHistory.mockResolvedValue(mockResult);

      const req = { user: { id: 'cust-1' } };
      const result = await controller.getAuditHistory(
        'A7K29P4Q',
        req,
        'guest-token-123',
      );

      expect(ordersService.getAuditHistory).toHaveBeenCalledWith(
        'A7K29P4Q',
        req.user,
        'guest-token-123',
      );
      expect(result).toEqual(mockResult);
    });
  });

  describe('BE-WOMPI-12: Identidad desde guard y aislamiento de invitado', () => {
    const validIdempotencyKey = '123e4567-e89b-12d3-a456-426614174000';

    it('deriva la identidad exclusivamente de req.user.id y envía undefined para invitado sin token JWT', async () => {
      const wompiDto: CheckoutDto = {
        source: CheckoutSource.BUY_NOW,
        items: [
          {
            variantId: '123e4567-e89b-12d3-a456-426614174000',
            quantity: 1,
          },
        ],
        contact: {
          fullName: 'María Pérez',
          email: 'maria@example.com',
          phone: '+50371234567',
        },
        delivery: {
          deliveryType: DeliveryType.HOME_DELIVERY,
          departmentId: '06',
          districtId: '0614',
          city: 'San Salvador',
          addressLine: 'Colonia Escalón #123',
        },
        paymentMethod: PaymentMethod.WOMPI,
      };

      ordersService.checkout.mockResolvedValue({ id: 'ord-wompi-1' });

      await controller.checkout(
        wompiDto,
        { user: { id: 'jwt-customer-id' } },
        validIdempotencyKey,
      );
      expect(ordersService.checkout).toHaveBeenCalledWith(
        wompiDto,
        'jwt-customer-id',
        validIdempotencyKey,
        undefined,
        undefined,
        undefined,
      );

      await controller.checkout(
        wompiDto,
        { user: undefined },
        validIdempotencyKey,
      );
      expect(ordersService.checkout).toHaveBeenLastCalledWith(
        wompiDto,
        undefined,
        validIdempotencyKey,
        undefined,
        undefined,
        undefined,
      );
    });

    it('propaga rechazo de acceso cuando un invitado intenta consultar un pedido ajeno sin token válido', async () => {
      ordersService.findOneByOrderNumber.mockRejectedValueOnce(
        new BadRequestException({ code: 'ORDER_FORBIDDEN' }),
      );

      await expect(
        controller.findOneByOrderNumber(
          'A7K29P4Q',
          { user: undefined },
          'wrong-token',
        ),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'ORDER_FORBIDDEN' }),
      });
    });
  });
});
