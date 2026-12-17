import { Test, TestingModule } from '@nestjs/testing';
import { WompiCapabilitiesService } from '../capabilities/wompi-capabilities.service';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiApiError } from '../http/wompi-api.errors';
import { WOMPI_LINK_BUILDER_SANDBOX_FIXTURE } from './__fixtures__/wompi-link-builder.fixtures';
import {
  WOMPI_MERCHANT_REFERENCE_MAX_LENGTH,
  WompiLinkBuilderService,
} from './wompi-link-builder.service';

describe('WompiLinkBuilderService (BE-WOMPI-17)', () => {
  let service: WompiLinkBuilderService;

  const mockWompiConfig = {
    getIrisUrls: jest.fn(),
    getTimings: jest.fn(),
  };

  const mockCapabilitiesService = {
    assertReadyForLinkCreation: jest.fn(),
  };

  const now = new Date('2026-12-15T20:00:00.000Z');
  const expiresAt = new Date('2026-12-15T20:15:00.000Z');

  beforeEach(async () => {
    jest.clearAllMocks();

    mockWompiConfig.getIrisUrls.mockReturnValue({
      webhookUrl:
        'https://api.irisaccesorios.test/api/v1/payments/wompi/webhook',
      redirectUrl: 'https://shop.irisaccesorios.test/checkout/resultado',
      returnUrl: 'https://shop.irisaccesorios.test/checkout/resultado',
    });
    mockWompiConfig.getTimings.mockReturnValue({
      reservationTtlMinutes: 15,
      reconciliationMarginMinutes: 5,
      httpTimeoutMs: 7000,
    });
    mockCapabilitiesService.assertReadyForLinkCreation.mockResolvedValue({
      merchant: {
        idAplicativo: 'app-test-1',
        nombre: 'Iris Accesorios',
        numeroCuentaMasked: '****1234',
      },
      estaProductivo: false,
      formaPago: {
        permitirTarjetaCreditoDebido: true,
        permitirPagoConPuntoAgricola: false,
        permitirPagoEnCuotasAgricola: false,
        permitirPagoEnBitcoin: false,
        permitePagoQuickPay: false,
      },
      availableInstallments: [],
      maxAuthorizedInstallments: null,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WompiLinkBuilderService,
        { provide: WompiConfigService, useValue: mockWompiConfig },
        {
          provide: WompiCapabilitiesService,
          useValue: mockCapabilitiesService,
        },
      ],
    }).compile();

    service = module.get<WompiLinkBuilderService>(WompiLinkBuilderService);
  });

  it('convierte centavos a dólares exactos (4400 -> 44.00 sin x100 ni multiplicar por ítems) y coincide con el fixture oficial', async () => {
    const request = await service.buildCreateLinkRequest({
      order: {
        orderNumber: 'ORD2026001',
        totalAmount: '44.00',
        totalCents: 4400,
      },
      payment: {
        amount: '44.00',
        currency: 'USD',
      },
      paymentAttempt: {
        merchantReference: 'IRIS-ORD2026001-ABCD1234',
        expiresAt,
      },
      reservationExpiresAt: expiresAt,
      now,
    });

    expect(request).toEqual(WOMPI_LINK_BUILDER_SANDBOX_FIXTURE);
    expect(request.monto).toBe(44.0);
    expect(request.cantidad).toBe(1);
    expect(request.configuracion?.esMontoEditable).toBe(false);
    expect(request.configuracion?.esCantidadEditable).toBe(false);
    expect(request.configuracion?.cantidadPorDefecto).toBe(1);
    expect(request.limitesDeUso?.cantidadMaximaPagosExitosos).toBe(1);
  });

  it('rechaza cualquier discrepancia entre Order.totalAmount y Payment.amount o monto menor a $0.01 USD', async () => {
    await expect(
      service.buildCreateLinkRequest({
        order: {
          orderNumber: 'ORD-DIFF',
          totalAmount: '44.00',
          totalCents: 4400,
        },
        payment: { amount: '43.99', currency: 'USD' },
        paymentAttempt: { merchantReference: 'IRIS-ORD-DIFF-1234', expiresAt },
        now,
      }),
    ).rejects.toThrow(WompiApiError);

    await expect(
      service.buildCreateLinkRequest({
        order: { orderNumber: 'ORD-ZERO', totalAmount: '0.00', totalCents: 0 },
        payment: { amount: '0.00', currency: 'USD' },
        paymentAttempt: { merchantReference: 'IRIS-ORD-ZERO-1234', expiresAt },
        now,
      }),
    ).rejects.toThrow(WompiApiError);
  });

  it('valida longitud máxima de identificadorEnlaceComercio y construye nombreProducto sin PII', async () => {
    const tooLongRef = 'A'.repeat(WOMPI_MERCHANT_REFERENCE_MAX_LENGTH + 1);

    await expect(
      service.buildCreateLinkRequest({
        order: { orderNumber: 'ORD-LONG', totalAmount: '10.00' },
        payment: { amount: '10.00', currency: 'USD' },
        paymentAttempt: { merchantReference: tooLongRef, expiresAt },
        now,
      }),
    ).rejects.toThrow(WompiApiError);

    const request = await service.buildCreateLinkRequest({
      order: { orderNumber: 'ORD-999', totalAmount: '10.00' },
      payment: { amount: '10.00', currency: 'USD' },
      paymentAttempt: { merchantReference: 'IRIS-ORD-999-1122', expiresAt },
      now,
    });

    expect(request.nombreProducto).toBe(
      'Compra Iris Accesorios - Orden ORD-999',
    );
    expect(request.nombreProducto).not.toMatch(/@|503|\d{8}-\d/);
  });

  it('serializa los 5 booleanos exactos de formaPago y falla seguro si ninguno está activo', async () => {
    mockCapabilitiesService.assertReadyForLinkCreation.mockResolvedValueOnce({
      merchant: {
        idAplicativo: 'app-1',
        nombre: 'Iris',
        numeroCuentaMasked: null,
      },
      estaProductivo: false,
      formaPago: {
        permitirTarjetaCreditoDebido: false,
        permitirPagoConPuntoAgricola: false,
        permitirPagoEnCuotasAgricola: false,
        permitirPagoEnBitcoin: false,
        permitePagoQuickPay: false,
      },
      availableInstallments: [],
      maxAuthorizedInstallments: null,
    });

    await expect(
      service.buildCreateLinkRequest({
        order: { orderNumber: 'ORD-NONE', totalAmount: '15.00' },
        payment: { amount: '15.00', currency: 'USD' },
        paymentAttempt: { merchantReference: 'IRIS-ORD-NONE-1', expiresAt },
        now,
      }),
    ).rejects.toThrow(WompiApiError);
  });

  it('inyecta URLs exclusivamente desde WompiConfigService y exige alineación exacta entre vigencia.fechaFin y reservationExpiresAt', async () => {
    mockWompiConfig.getIrisUrls.mockReturnValueOnce({
      webhookUrl: null,
      redirectUrl: 'https://shop.irisaccesorios.test/checkout/resultado',
      returnUrl: null,
    });

    await expect(
      service.buildCreateLinkRequest({
        order: { orderNumber: 'ORD-NO-WH', totalAmount: '25.00' },
        payment: { amount: '25.00', currency: 'USD' },
        paymentAttempt: { merchantReference: 'IRIS-ORD-NO-WH-1', expiresAt },
        now,
      }),
    ).rejects.toThrow(WompiApiError);

    const mismatchedReservationExpiry = new Date('2026-12-15T20:25:00.000Z');
    await expect(
      service.buildCreateLinkRequest({
        order: { orderNumber: 'ORD-MISMATCH', totalAmount: '25.00' },
        payment: { amount: '25.00', currency: 'USD' },
        paymentAttempt: { merchantReference: 'IRIS-ORD-MISMATCH-1', expiresAt },
        reservationExpiresAt: mismatchedReservationExpiry,
        now,
      }),
    ).rejects.toThrow(WompiApiError);
  });
});
