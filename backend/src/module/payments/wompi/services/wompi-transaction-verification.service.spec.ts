import { WompiConfigService } from '../config/wompi-config.service';
import { WompiDomainException } from '../domain/wompi-domain-errors';
import { PaymentTransitionOrigin } from '../domain/wompi-domain.contracts';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { HttpWompiProvider } from '../providers/http-wompi.provider';
import { WompiTransactionVerificationService } from './wompi-transaction-verification.service';

describe('WompiTransactionVerificationService & HttpWompiProvider (BE-WOMPI-24)', () => {
  const mockWompiHttp = {
    getTransaccionCompra: jest.fn(),
    getEnlacePago: jest.fn(),
    createEnlacePago: jest.fn(),
    disableEnlacePago: jest.fn(),
    getComprobanteTransaccion: jest.fn(),
  };

  const mockWompiConfig = {
    getExpectedEstaProductivo: jest.fn().mockReturnValue(false),
    getExpectedAppId: jest.fn().mockReturnValue('app-iris-1'),
    getIrisUrls: jest.fn().mockReturnValue({}),
    getCommercialPaymentForms: jest.fn().mockReturnValue({}),
  };

  const mockAttemptRepo = {
    findByTransactionId: jest.fn(),
  };

  let verifier: WompiTransactionVerificationService;
  let httpProvider: HttpWompiProvider;

  const baseInput = {
    transactionId: 'tx-wmp-100',
    source: PaymentTransitionOrigin.WEBHOOK_VERIFIED_VIA_API as const,
    order: { id: 'ord-1', totalAmount: '44.00', totalCents: 4400 },
    payment: { id: 'pay-1', amount: '44.00', currency: 'USD' },
    paymentAttempt: {
      id: 'att-1',
      externalLinkId: '9001',
      merchantReference: 'IRIS-ORD1-ABCD',
    },
  };

  const validApprovedTx = {
    idTransaccion: 'tx-wmp-100',
    esReal: false,
    esAprobada: true,
    codigoAutorizacion: 'AUTH-12345',
    monto: 44.0,
    fechaTransaccion: '2026-12-15T21:10:00.000Z',
    resultadoTransaccion: 'ExitosaAprobada',
    idEnlace: 9001,
    identificadorEnlaceComercio: 'IRIS-ORD1-ABCD',
    idAplicativo: 'app-iris-1',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockWompiConfig.getExpectedEstaProductivo.mockReturnValue(false);
    mockWompiConfig.getExpectedAppId.mockReturnValue('app-iris-1');
    mockAttemptRepo.findByTransactionId.mockResolvedValue(null);

    verifier = new WompiTransactionVerificationService(
      mockWompiHttp as any,
      mockWompiConfig as unknown as WompiConfigService,
      mockAttemptRepo as any,
    );
    httpProvider = new HttpWompiProvider(
      mockWompiHttp as any,
      mockWompiConfig as unknown as WompiConfigService,
    );
  });

  it('HttpWompiProvider.getTransaction y getLink consultan WompiHttpClient y normalizan campos sin PII cruda', async () => {
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce(validApprovedTx);
    mockWompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      identificadorEnlaceComercio: 'IRIS-ORD1-ABCD',
      urlEnlace: 'https://sandbox.wompi.sv/l/9001',
      monto: 44.0,
      nombreProducto: 'Compra Iris',
      estaProductivo: false,
      estaActivo: true,
    });

    const tx = await httpProvider.getTransaction('tx-wmp-100');
    expect(tx.status).toBe('APPROVED');
    expect(tx.authorizationCode).toBe('AUTH-12345');
    expect(tx.amount).toBe('44.00');
    expect(tx.isSandbox).toBe(true);

    const link = await httpProvider.getLink('9001');
    expect(link.reference).toBe('IRIS-ORD1-ABCD');
    expect(link.amount).toBe('44.00');
  });

  it('aprueba transacción válida verificando centavos exactos, ambiente, aplicativo, enlace y unicidad', async () => {
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce(validApprovedTx);

    const res = await verifier.verifyTransaction(baseInput);

    expect(res.approved).toBe(true);
    expect(res.status).toBe('APPROVED');
    expect(res.verifiedAmountCents).toBe(4400);
    expect(res.authorizationCode).toBe('AUTH-12345');
    expect(res.evidence?.transactionId).toBe('tx-wmp-100');
  });

  it('correlaciona mediante GET /EnlacePago/{id} cuando GET /TransaccionCompra no trae identificadorEnlaceComercio', async () => {
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce({
      ...validApprovedTx,
      identificadorEnlaceComercio: null,
    });
    mockWompiHttp.getEnlacePago.mockResolvedValueOnce({
      idEnlace: 9001,
      identificadorEnlaceComercio: 'IRIS-ORD1-ABCD',
      urlEnlace: 'https://sandbox.wompi.sv/l/9001',
      monto: 44.0,
      nombreProducto: 'Compra Iris',
      estaProductivo: false,
    });

    const res = await verifier.verifyTransaction(baseInput);
    expect(res.approved).toBe(true);
    expect(mockWompiHttp.getEnlacePago).toHaveBeenCalledWith('9001');
  });

  it('nunca aprueba HTTP 200 con resultado ExitosaDeclinada o Fallida', async () => {
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce({
      ...validApprovedTx,
      esAprobada: false,
      resultadoTransaccion: 'ExitosaDeclinada',
      codigoAutorizacion: null,
      mensajeError: 'Fondos insuficientes',
    });

    const res = await verifier.verifyTransaction(baseInput);
    expect(res.approved).toBe(false);
    expect(res.status).toBe('DECLINED');
    expect(res.evidence).toBeUndefined();
  });

  it('rechaza discrepancia de monto de 0.01 USD, ambiente incompatible y aplicativo ajeno a Iris', async () => {
    // Discrepancia de 0.01 USD (43.99 vs 44.00)
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce({
      ...validApprovedTx,
      monto: 43.99,
    });
    await expect(verifier.verifyTransaction(baseInput)).rejects.toThrow(
      WompiDomainException,
    );

    // Ambiente distinto (esReal=true cuando esperado es sandbox=false)
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce({
      ...validApprovedTx,
      esReal: true,
    });
    await expect(verifier.verifyTransaction(baseInput)).rejects.toThrow(
      WompiDomainException,
    );

    // Aplicativo ajeno a Iris
    mockWompiHttp.getTransaccionCompra.mockResolvedValueOnce({
      ...validApprovedTx,
      idAplicativo: 'app-ajeno-999',
    });
    await expect(verifier.verifyTransaction(baseInput)).rejects.toThrow(
      WompiDomainException,
    );
  });

  it('rechaza reutilización de transactionId ya asociado a otra orden y propaga 404/timeout sin aprobar', async () => {
    mockAttemptRepo.findByTransactionId.mockResolvedValueOnce({
      id: 'att-otra-orden',
      transactionId: 'tx-wmp-100',
    });

    await expect(verifier.verifyTransaction(baseInput)).rejects.toThrow(
      WompiDomainException,
    );
    expect(mockWompiHttp.getTransaccionCompra).not.toHaveBeenCalled();

    mockWompiHttp.getTransaccionCompra.mockRejectedValueOnce(
      new WompiApiError(WompiApiErrorCode.WOMPI_NOT_FOUND, '404 Not Found', {
        httpStatus: 404,
        retryable: false,
        ambiguous: false,
      }),
    );
    await expect(verifier.verifyTransaction(baseInput)).rejects.toThrow(
      WompiApiError,
    );

    mockWompiHttp.getTransaccionCompra.mockRejectedValueOnce(
      new WompiApiError(WompiApiErrorCode.WOMPI_TIMEOUT, 'Timeout', {
        retryable: true,
        ambiguous: false,
      }),
    );
    await expect(verifier.verifyTransaction(baseInput)).rejects.toThrow(
      WompiApiError,
    );
  });
});
