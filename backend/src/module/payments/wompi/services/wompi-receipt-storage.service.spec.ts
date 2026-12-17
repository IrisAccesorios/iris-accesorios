import * as crypto from 'crypto';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { WompiEnvironment } from '../config/wompi-env.validators';
import { WompiReceiptStorageService } from './wompi-receipt-storage.service';

describe('WompiReceiptStorageService (BE-WOMPI-32)', () => {
  const samplePdf = Buffer.from('%PDF-1.4\nReceiptBody\n%%EOF', 'utf8');
  const expectedSha = crypto
    .createHash('sha256')
    .update(samplePdf)
    .digest('hex');

  const makeDeps = (env: WompiEnvironment = WompiEnvironment.TEST) => {
    const storage: any = {
      existsPrivate: jest.fn().mockResolvedValue(false),
      uploadPrivate: jest.fn().mockResolvedValue({
        storageKey: `private/wompi-receipts/${env}/wompi/tx-1.pdf`,
        sha256: expectedSha,
        fileSize: samplePdf.byteLength,
        contentType: 'application/pdf',
      }),
      verifyPrivateObjectSha256: jest.fn().mockResolvedValue(true),
      delete: jest.fn(),
    };
    const receiptRepo: any = {
      markReady: jest.fn().mockResolvedValue({ id: 'rec-1' }),
    };
    const wompiConfig: any = {
      getEnvironment: jest.fn().mockReturnValue(env),
    };

    const service = new WompiReceiptStorageService(
      storage,
      receiptRepo,
      wompiConfig,
    );
    return { service, storage, receiptRepo };
  };

  it('genera storageKey determinista por ambiente y transacción sin colisiones ni URLs firmadas en DB', async () => {
    const testDeps = makeDeps(WompiEnvironment.TEST);
    const prodDeps = makeDeps(WompiEnvironment.PRODUCTION);

    const testKey = testDeps.service.buildDeterministicStorageKey(
      'tx-1',
      'application/pdf',
      PaymentProvider.WOMPI,
    );
    const prodKey = prodDeps.service.buildDeterministicStorageKey(
      'tx-1',
      'application/pdf',
      PaymentProvider.WOMPI,
    );

    expect(testKey).toBe('private/wompi-receipts/test/wompi/tx-1.pdf');
    expect(prodKey).toBe('private/wompi-receipts/production/wompi/tx-1.pdf');
    expect(testKey).not.toBe(prodKey);

    await testDeps.service.storeAndPersistReceipt({
      receiptId: 'rec-1',
      transactionId: 'tx-1',
      buffer: samplePdf,
      contentType: 'application/pdf',
      authorizationCode: 'AUTH-1',
    });

    expect(testDeps.receiptRepo.markReady).toHaveBeenCalledWith(
      'rec-1',
      expect.objectContaining({
        storageKey: 'private/wompi-receipts/test/wompi/tx-1.pdf',
        mimeType: 'application/pdf',
        fileSize: samplePdf.byteLength,
        sha256: expectedSha,
      }),
    );
    const savedArg = testDeps.receiptRepo.markReady.mock.calls[0][1];
    expect(savedArg.storageKey).not.toMatch(/^https?:\/\//);
    expect(savedArg.storageKey).not.toContain('X-Amz-Signature');
  });

  it('maneja fallo de DB post-subida preservando el objeto S3 válido y permitiendo reconciliación posterior', async () => {
    const { service, storage, receiptRepo } = makeDeps(WompiEnvironment.TEST);

    receiptRepo.markReady.mockRejectedValueOnce(new Error('DB deadlock'));

    await expect(
      service.storeAndPersistReceipt({
        receiptId: 'rec-fail-1',
        transactionId: 'tx-1',
        buffer: samplePdf,
        contentType: 'application/pdf',
      }),
    ).rejects.toThrow('DB deadlock');

    // Nunca borra el objeto válido en S3 ante fallo de DB
    expect(storage.delete).not.toHaveBeenCalled();

    // En reintento posterior encuentra el objeto existente y completa markReady
    storage.existsPrivate.mockResolvedValueOnce(true);
    receiptRepo.markReady.mockResolvedValueOnce({ id: 'rec-fail-1' });

    const reconciled = await service.storeAndPersistReceipt({
      receiptId: 'rec-fail-1',
      transactionId: 'tx-1',
      buffer: samplePdf,
      contentType: 'application/pdf',
    });
    expect(reconciled.reconciledFromExistingObject).toBe(true);
    expect(reconciled.sha256).toBe(expectedSha);
  });
});
