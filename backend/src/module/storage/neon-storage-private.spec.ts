import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { NeonStorageService } from './neon-storage.service';
import { createNeonUploadsMiddleware } from './uploads.middleware';

describe('NeonStorageService & UploadsMiddleware - Aislamiento Privado (BE-WOMPI-32)', () => {
  const makeStorage = () => {
    const config = {
      get: jest.fn((key: string, def?: any) => {
        if (key === 'AWS_ENDPOINT_URL_S3') return 'https://s3.neon.test';
        if (key === 'AWS_ACCESS_KEY_ID') return 'test-key';
        if (key === 'AWS_SECRET_ACCESS_KEY') return 'test-secret';
        if (key === 'AWS_S3_BUCKET') return 'assets';
        if (key === 'AWS_S3_SERVER_SIDE_ENCRYPTION') return 'AES256';
        return def;
      }),
    } as unknown as ConfigService;

    const storage = new NeonStorageService(config);
    const sendMock = jest.fn().mockResolvedValue({});
    (storage as any).s3 = { send: sendMock };
    return { storage, sendMock };
  };

  it('deniega acceso anónimo vía /uploads/* al prefijo privado y rechaza prefijos ajenos o traversal', async () => {
    const { storage } = makeStorage();
    const middleware = createNeonUploadsMiddleware(storage);

    const res: any = {
      statusCode: 200,
      body: null,
      status: jest.fn().mockImplementation(function (this: any, code: number) {
        this.statusCode = code;
        return this;
      }),
      send: jest.fn().mockImplementation(function (this: any, msg: string) {
        this.body = msg;
        return this;
      }),
    };

    await middleware(
      {
        method: 'GET',
        path: '/private/wompi-receipts/sandbox/wompi/tx-1.pdf',
        header: () => undefined,
      } as any,
      res,
      jest.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(403);

    expect(() =>
      storage.normalizeKey('private/wompi-receipts/tx-1.pdf'),
    ).toThrow(ForbiddenException);
    expect(() => storage.normalizePrivateKey('products/img.png')).toThrow(
      ForbiddenException,
    );
    expect(() =>
      storage.normalizePrivateKey('private/wompi-receipts/../secrets/key.txt'),
    ).toThrow(BadRequestException);
  });

  it('sube comprobante privado sin ACL pública, con Content-Type validado y verifica SHA-256 tras descarga', async () => {
    const { storage, sendMock } = makeStorage();
    const pdfBytes = Buffer.from('%PDF-1.4\nPrivateReceipt\n%%EOF', 'utf8');
    const expectedSha = crypto
      .createHash('sha256')
      .update(pdfBytes)
      .digest('hex');

    const uploaded = await storage.uploadPrivate(
      pdfBytes,
      'private/wompi-receipts/test/wompi/tx-100.pdf',
      'application/pdf',
    );

    expect(uploaded.storageKey).toBe(
      'private/wompi-receipts/test/wompi/tx-100.pdf',
    );
    expect(uploaded.sha256).toBe(expectedSha);

    const putInput = sendMock.mock.calls[0][0].input;
    expect(putInput.ACL).toBeUndefined();
    expect(putInput.ContentType).toBe('application/pdf');
    expect(putInput.CacheControl).toBe('no-store');
    expect(putInput.ServerSideEncryption).toBe('AES256');

    sendMock.mockResolvedValueOnce({ Body: pdfBytes });
    const verified = await storage.verifyPrivateObjectSha256(
      'private/wompi-receipts/test/wompi/tx-100.pdf',
      expectedSha,
    );
    expect(verified).toBe(true);
  });
});
