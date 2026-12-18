import { ConfigService } from '@nestjs/config';
import { OrderStatusMailService } from './order-status-mail.service';
import { OrderStatus } from '../enums/order-status.enum';

describe('OrderStatusMailService (FE-06)', () => {
  const makeConfig = (values: Record<string, string>) =>
    ({
      get: jest.fn((key: string, fallback?: string) => values[key] ?? fallback),
    }) as unknown as ConfigService;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('omite el envío de forma segura cuando el modo está en disabled', async () => {
    const service = new OrderStatusMailService(
      makeConfig({ ORDER_STATUS_MAIL_MODE: 'disabled' }),
    );
    const result = await service.sendOrderStatusEmail({
      to: 'buyer@example.com',
      orderNumber: 'ORD12345',
      newStatus: OrderStatus.ON_ROUTE,
      previousStatus: OrderStatus.PENDING,
    });
    expect(result).toEqual({ sent: false, provider: 'disabled' });
  });

  it('envía en modo mock sin requerir Customer activo', async () => {
    const service = new OrderStatusMailService(
      makeConfig({ ORDER_STATUS_MAIL_MODE: 'mock' }),
    );
    const result = await service.sendOrderStatusEmail({
      to: 'deleted.buyer@example.com',
      orderNumber: 'ORD99999',
      newStatus: OrderStatus.READY_FOR_PICKUP,
      previousStatus: OrderStatus.PENDING,
      customerName: 'Cliente Dado de Baja',
    });
    expect(result).toEqual({
      sent: true,
      provider: 'mock',
      providerMessageId: 'mock',
    });
  });

  it('despacha correo vía Resend cuando está configurado', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ id: 'msg_123' }),
      } as Response);

    const service = new OrderStatusMailService(
      makeConfig({
        ORDER_STATUS_MAIL_MODE: 'resend',
        MAIL_FROM: 'Iris Accesorios <no-reply@iris.test>',
        RESEND_API_KEY: 're_test_123',
      }),
    );

    const result = await service.sendOrderStatusEmail({
      to: 'postbaja@example.com',
      orderNumber: 'ORD77777',
      newStatus: OrderStatus.DELIVERED,
      previousStatus: OrderStatus.ON_ROUTE,
    });

    expect(result).toEqual({
      sent: true,
      provider: 'resend',
      providerMessageId: 'msg_123',
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
