import {
  assertReceiptMatchesPaymentAmount,
  PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES,
  PaymentReceiptAmountMismatchError,
  PaymentReceiptReadyInvariantError,
  PaymentReceiptValidationError,
  sanitizeReceiptLastError,
  validateReadyReceiptMetadata,
  validateReceiptFileSize,
  validateReceiptMimeType,
  validateReceiptSha256,
  validateReceiptStorageKey,
} from './payment-receipt-metadata.validator';

describe('payment-receipt-metadata.validator (BE-WOMPI-08)', () => {
  const validSha256 = 'a'.repeat(64);
  const validKey = 'private/wompi-receipts/test/tx-mock-001.pdf';

  it('valida storageKey privada y rechaza URLs firmadas, path traversal y prefijos no privados', () => {
    expect(validateReceiptStorageKey(validKey)).toBe(validKey);
    expect(
      validateReceiptStorageKey('private/wompi-receipts/production/tx-999.png'),
    ).toBe('private/wompi-receipts/production/tx-999.png');

    const badKeys = [
      '',
      '   ',
      'https://s3.example.com/bucket/file.pdf?X-Amz-Signature=abc123',
      'http://localhost:3000/uploads/receipt.pdf',
      'private/wompi-receipts/test/file.pdf?X-Amz-Signature=deadbeef',
      'private/wompi-receipts/test/../../etc/passwd',
      'private\\wompi-receipts\\test\\file.pdf',
      '/private/wompi-receipts/test/file.pdf',
      'products/public-image.png',
      'invoices/invoice-1.pdf',
      'private/other/file.pdf',
      `private/wompi-receipts/${'x'.repeat(512)}`,
    ];

    for (const bad of badKeys) {
      expect(() => validateReceiptStorageKey(bad)).toThrow(
        PaymentReceiptValidationError,
      );
    }
  });

  it('es agnóstico al formato binario pero valida MIME estricto y rechaza text/html', () => {
    expect(validateReceiptMimeType('application/pdf')).toBe('application/pdf');
    expect(validateReceiptMimeType('IMAGE/PNG')).toBe('image/png');
    expect(validateReceiptMimeType('image/jpeg')).toBe('image/jpeg');
    expect(validateReceiptMimeType('application/octet-stream')).toBe(
      'application/octet-stream',
    );

    const badMimes = [
      '',
      'pdf',
      'text/html',
      'TEXT/HTML',
      'application/xhtml+xml',
      'application/javascript',
      'image/svg+xml',
      'application/pdf; charset=utf-8',
    ];
    for (const bad of badMimes) {
      expect(() => validateReceiptMimeType(bad)).toThrow(
        PaymentReceiptValidationError,
      );
    }
  });

  it('valida fileSize positivo acotado y sha256 hexadecimal de 64 caracteres', () => {
    expect(validateReceiptFileSize(1)).toBe(1);
    expect(validateReceiptFileSize(PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES)).toBe(
      PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES,
    );

    for (const badSize of [
      0,
      -10,
      12.5,
      Number.NaN,
      PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES + 1,
    ]) {
      expect(() => validateReceiptFileSize(badSize)).toThrow(
        PaymentReceiptValidationError,
      );
    }

    expect(validateReceiptSha256('A'.repeat(64))).toBe('a'.repeat(64));
    for (const badHash of ['', 'abc', 'z'.repeat(64), 'a'.repeat(63)]) {
      expect(() => validateReceiptSha256(badHash)).toThrow(
        PaymentReceiptValidationError,
      );
    }
  });

  it('compara monto en centavos exactos y moneda USD rechazando discrepancia de 0.01 USD', () => {
    expect(assertReceiptMatchesPaymentAmount('45.50', 'USD', '45.50', 'USD')).toBe(
      '45.50',
    );
    expect(assertReceiptMatchesPaymentAmount(45.5, 'USD', '45.50', 'USD')).toBe(
      '45.50',
    );

    expect(() =>
      assertReceiptMatchesPaymentAmount('45.51', 'USD', '45.50', 'USD'),
    ).toThrow(PaymentReceiptAmountMismatchError);

    expect(() =>
      assertReceiptMatchesPaymentAmount('45.49', 'USD', '45.50', 'USD'),
    ).toThrow(PaymentReceiptAmountMismatchError);

    expect(() =>
      assertReceiptMatchesPaymentAmount('45.50', 'EUR', '45.50', 'USD'),
    ).toThrow(PaymentReceiptAmountMismatchError);
  });

  it('exige metadatos completos y válidos antes de marcar READY y sanitiza lastError', () => {
    const valid = validateReadyReceiptMetadata({
      storageKey: validKey,
      mimeType: 'application/pdf',
      fileSize: 2048,
      sha256: validSha256,
      storedAt: new Date('2026-12-15T18:10:00Z'),
    });
    expect(valid.storageKey).toBe(validKey);

    expect(() =>
      validateReadyReceiptMetadata({
        storageKey: validKey,
        mimeType: 'application/pdf',
        fileSize: 2048,
        sha256: validSha256,
        storedAt: null,
      }),
    ).toThrow(PaymentReceiptReadyInvariantError);

    expect(() =>
      validateReadyReceiptMetadata({
        storageKey: null,
        mimeType: 'application/pdf',
        fileSize: 2048,
        sha256: validSha256,
        storedAt: new Date(),
      }),
    ).toThrow(PaymentReceiptReadyInvariantError);

    const sanitized = sanitizeReceiptLastError(
      'Error descargando https://s3.neon.tech/assets/doc.pdf?X-Amz-Signature=secret123 con Bearer tok_123 para usuario@example.com ' +
        'x'.repeat(600),
    );
    expect(sanitized).not.toBeNull();
    expect(sanitized!).not.toContain('secret123');
    expect(sanitized!).not.toContain('tok_123');
    expect(sanitized!).not.toContain('usuario@example.com');
    expect(sanitized!.length).toBeLessThanOrEqual(500);
  });
});
