import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentAttemptEnvironment } from '../../enums/payment-attempt-environment.enum';
import { PaymentAttemptStatus } from '../../enums/payment-attempt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import { WompiLinkBuilderService } from '../contracts/wompi-link-builder.service';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { WompiLinkInitiationService } from './wompi-link-initiation.service';

describe('WompiLinkInitiationService (BE-WOMPI-18)', () => {
  let service: WompiLinkInitiationService;

  const mockAttemptRepo = {
    findActiveChargeableByPaymentId: jest.fn(),
    transitionStatus: jest.fn(),
  };

  const mockLinkBuilder = {
    buildCreateLinkRequest: jest.fn(),
  };

  const mockWompiHttp = {
    createEnlacePago: jest.fn(),
  };

  const mockWompiConfig = {
    getExpectedEstaProductivo: jest.fn(),
  };

  const expiresAt = new Date('2026-12-15T21:00:00.000Z');

  const baseCreatingAttempt = {
    id: 'att-creating-1',
    paymentId: 'pay-1',
    merchantReference: 'IRIS-ORD1-ABCD',
    status: PaymentAttemptStatus.CREATING,
    environment: PaymentAttemptEnvironment.SANDBOX,
    expiresAt,
  };

  const baseInput = {
    order: {
      id: 'ord-1',
      orderNumber: 'ORD1',
      totalAmount: '44.00',
      totalCents: 4400,
    },
    payment: {
      id: 'pay-1',
      amount: '44.00',
      currency: 'USD',
      status: PaymentStatus.PENDING,
    },
    paymentAttemptId: 'att-creating-1',
    reservationExpiresAt: expiresAt,
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    mockAttemptRepo.findActiveChargeableByPaymentId.mockResolvedValue(
      baseCreatingAttempt,
    );
    mockLinkBuilder.buildCreateLinkRequest.mockResolvedValue({
      identificadorEnlaceComercio: 'IRIS-ORD1-ABCD',
      monto: 44.0,
      nombreProducto: 'Compra Iris Accesorios - Orden ORD1',
      formaPago: {
        permitirTarjetaCreditoDebido: true,
        permitirPagoConPuntoAgricola: false,
        permitirPagoEnCuotasAgricola: false,
        permitirPagoEnBitcoin: false,
        permitePagoQuickPay: false,
      },
    });
    mockWompiConfig.getExpectedEstaProductivo.mockReturnValue(false);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WompiLinkInitiationService,
        { provide: PaymentAttemptRepository, useValue: mockAttemptRepo },
        { provide: WompiLinkBuilderService, useValue: mockLinkBuilder },
        { provide: WompiHttpClient, useValue: mockWompiHttp },
        { provide: WompiConfigService, useValue: mockWompiConfig },
      ],
    }).compile();

    service = module.get<WompiLinkInitiationService>(
      WompiLinkInitiationService,
    );
  });

  it('rechaza si el pago ya tiene un enlace ACTIVE cobrable sin llamar a WompiHttpClient', async () => {
    mockAttemptRepo.findActiveChargeableByPaymentId.mockResolvedValueOnce({
      ...baseCreatingAttempt,
      status: PaymentAttemptStatus.ACTIVE,
      paymentUrl: 'https://checkout.wompi.sv/l/existing',
    });

    await expect(service.initiateLinkForAttempt(baseInput)).rejects.toThrow(
      ConflictException,
    );
    expect(mockWompiHttp.createEnlacePago).not.toHaveBeenCalled();
  });

  it('persiste atómicamente ACTIVE cuando Wompi responde idEnlace, urlEnlace HTTPS oficial y estaProductivo consistente', async () => {
    mockWompiHttp.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 987654,
      urlEnlace: 'https://sandbox.wompi.sv/l/987654',
      estaProductivo: false,
    });
    mockAttemptRepo.transitionStatus.mockResolvedValueOnce({
      ...baseCreatingAttempt,
      status: PaymentAttemptStatus.ACTIVE,
      externalLinkId: '987654',
      paymentUrl: 'https://sandbox.wompi.sv/l/987654',
    });

    const result = await service.initiateLinkForAttempt(baseInput);

    expect(result.paymentAttemptStatus).toBe(PaymentAttemptStatus.ACTIVE);
    expect(result.externalLinkId).toBe('987654');
    expect(result.paymentUrl).toBe('https://sandbox.wompi.sv/l/987654');
    expect(mockAttemptRepo.transitionStatus).toHaveBeenCalledWith(
      'att-creating-1',
      expect.objectContaining({
        toStatus: PaymentAttemptStatus.ACTIVE,
        externalLinkId: '987654',
        paymentUrl: 'https://sandbox.wompi.sv/l/987654',
      }),
    );
  });

  it('rechaza URL no HTTPS / host no permitido y mismatch de estaProductivo sin entregar enlace', async () => {
    mockWompiHttp.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 111,
      urlEnlace: 'http://evil.example.com/phishing',
      estaProductivo: false,
    });

    await expect(service.initiateLinkForAttempt(baseInput)).rejects.toThrow();
    expect(mockAttemptRepo.transitionStatus).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toStatus: PaymentAttemptStatus.ACTIVE }),
    );

    // Mismatch estaProductivo=true cuando WompiConfig es sandbox (isProduction=false) -> UNKNOWN ambiguo sin segundo POST
    mockWompiHttp.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 222,
      urlEnlace: 'https://checkout.wompi.sv/l/222',
      estaProductivo: true,
    });
    mockAttemptRepo.transitionStatus.mockResolvedValueOnce({
      ...baseCreatingAttempt,
      status: PaymentAttemptStatus.UNKNOWN,
    });

    const mismatchRes = await service.initiateLinkForAttempt(baseInput);
    expect(mismatchRes.paymentAttemptStatus).toBe(PaymentAttemptStatus.UNKNOWN);
    expect(mismatchRes.paymentUrl).toBeNull();
    expect(mockWompiHttp.createEnlacePago).toHaveBeenCalledTimes(2);
  });

  it('ante timeout/5xx/ambigüedad transiciona a UNKNOWN sin emitir segundo POST de sustitución', async () => {
    mockWompiHttp.createEnlacePago.mockRejectedValueOnce(
      new WompiApiError(
        WompiApiErrorCode.WOMPI_TIMEOUT,
        'Timeout esperando respuesta de Wompi',
        { retryable: false, ambiguous: true },
      ),
    );
    mockAttemptRepo.transitionStatus.mockResolvedValueOnce({
      ...baseCreatingAttempt,
      status: PaymentAttemptStatus.UNKNOWN,
    });

    const result = await service.initiateLinkForAttempt(baseInput);

    expect(mockWompiHttp.createEnlacePago).toHaveBeenCalledTimes(1);
    expect(result.paymentAttemptStatus).toBe(PaymentAttemptStatus.UNKNOWN);
    expect(result.pendingExternalSync).toBe(true);
    expect(result.paymentUrl).toBeNull();
    expect(mockAttemptRepo.transitionStatus).toHaveBeenCalledWith(
      'att-creating-1',
      expect.objectContaining({
        toStatus: PaymentAttemptStatus.UNKNOWN,
        nextReconcileAt: expect.any(Date),
      }),
    );
  });

  it('ante rechazo definitivo 4xx marca FAILED sanitizado y ejecuta onDefinitiveFailure solo si el pago sigue PENDING', async () => {
    const onDefinitiveFailure = jest.fn().mockResolvedValue(undefined);
    mockWompiHttp.createEnlacePago.mockRejectedValueOnce(
      new WompiApiError(
        WompiApiErrorCode.WOMPI_BAD_REQUEST,
        'Error 400 Bearer secret-token-123 correo=user@example.com',
        { httpStatus: 400, retryable: false, ambiguous: false },
      ),
    );
    mockAttemptRepo.transitionStatus.mockResolvedValueOnce({
      ...baseCreatingAttempt,
      status: PaymentAttemptStatus.FAILED,
    });

    const result = await service.initiateLinkForAttempt({
      ...baseInput,
      onDefinitiveFailure,
    });

    expect(result.paymentAttemptStatus).toBe(PaymentAttemptStatus.FAILED);
    expect(result.definitiveFailure).toBe(true);
    expect(onDefinitiveFailure).toHaveBeenCalledWith('ord-1');
    const transitionCall = mockAttemptRepo.transitionStatus.mock.calls[0][1];
    expect(transitionCall.failureReason).not.toContain('secret-token-123');
    expect(transitionCall.failureReason).not.toContain('user@example.com');
  });

  it('propaga error si falla la persistencia atómica de ACTIVE en BD (sin entregar URL huérfana)', async () => {
    mockWompiHttp.createEnlacePago.mockResolvedValueOnce({
      idEnlace: 555,
      urlEnlace: 'https://sandbox.wompi.sv/l/555',
      estaProductivo: false,
    });
    mockAttemptRepo.transitionStatus.mockRejectedValueOnce(
      new Error('DB write failure'),
    );

    await expect(service.initiateLinkForAttempt(baseInput)).rejects.toThrow(
      'DB write failure',
    );
  });
});
