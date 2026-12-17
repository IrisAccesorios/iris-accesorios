import { HttpStatus } from '@nestjs/common';
import { WompiAuthError, WompiAuthErrorCode } from '../auth/wompi-auth.errors';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import {
  serializeWompiPublicError,
  WompiDomainErrorCode,
  WompiDomainException,
} from './wompi-domain-errors';

describe('wompi-domain-errors (BE-WOMPI-10)', () => {
  it('serializa errores estables de método inválido y proveedor indisponible en formato unificado', () => {
    const invalidMethodErr = new WompiDomainException(
      WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
      'El método CARD no está permitido para nuevas compras Ecommerce.',
      { requestedMethod: 'CARD' },
    );

    const serializedInvalid = serializeWompiPublicError(
      invalidMethodErr,
      new Date('2026-12-15T18:45:00Z'),
    );
    expect(serializedInvalid.httpStatus).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(serializedInvalid.body).toEqual({
      success: false,
      error: {
        code: WompiDomainErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
        message:
          'El método CARD no está permitido para nuevas compras Ecommerce.',
        details: { requestedMethod: 'CARD' },
      },
      timestamp: '2026-12-15T18:45:00.000Z',
    });

    const unavailableErr = new WompiDomainException(
      WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
    );
    const serializedUnavailable = serializeWompiPublicError(unavailableErr);
    expect(serializedUnavailable.httpStatus).toBe(
      HttpStatus.SERVICE_UNAVAILABLE,
    );
    expect(serializedUnavailable.body.error.code).toBe(
      WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
    );
  });

  it('nunca expone mensajes crudos de Wompi, tokens, client_secret ni stack traces al cliente final', () => {
    const bankApiErr = new WompiApiError(
      WompiApiErrorCode.WOMPI_SERVER_ERROR,
      'Raw bank trace: x-api-key client_secret=ultra_secret_123 Bearer jwt.token.raw',
      { httpStatus: 502, retryable: false, ambiguous: true },
    );

    const serializedApi = serializeWompiPublicError(bankApiErr);
    const apiJson = JSON.stringify(serializedApi);

    expect(serializedApi.httpStatus).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(serializedApi.body.error.code).toBe(
      WompiDomainErrorCode.PAYMENT_PROVIDER_UNAVAILABLE,
    );
    expect(apiJson).not.toContain('ultra_secret_123');
    expect(apiJson).not.toContain('jwt.token.raw');
    expect(apiJson).not.toContain('Raw bank trace');
    expect(apiJson).not.toContain('stack');

    const authErr = new WompiAuthError(
      WompiAuthErrorCode.WOMPI_AUTH_INVALID_CREDENTIALS,
      'id.wompi.sv 401 client_secret=secret_xyz',
      { httpStatus: 401, retryable: false },
    );
    const serializedAuth = serializeWompiPublicError(authErr);
    expect(serializedAuth.httpStatus).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(JSON.stringify(serializedAuth)).not.toContain('secret_xyz');
    expect(JSON.stringify(serializedAuth)).not.toContain('id.wompi.sv');

    // Error inesperado tampoco filtra detalles internos
    const genericErr = new Error(
      'SELECT * FROM payment_attempts WHERE client_secret = foo',
    );
    const serializedGeneric = serializeWompiPublicError(genericErr);
    expect(serializedGeneric.httpStatus).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(JSON.stringify(serializedGeneric)).not.toContain('payment_attempts');
    expect(JSON.stringify(serializedGeneric)).not.toContain('SELECT');
  });
});
