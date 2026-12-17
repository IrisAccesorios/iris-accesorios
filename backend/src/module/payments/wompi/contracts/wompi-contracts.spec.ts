import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import {
  WOMPI_APLICATIVO_FIXTURE,
  WOMPI_CREATE_LINK_REQUEST_FIXTURE,
  WOMPI_CREATE_LINK_RESPONSE_FIXTURE,
  WOMPI_DISABLE_LINK_RESPONSE_FIXTURE,
  WOMPI_GET_LINK_RESPONSE_FIXTURE,
  WOMPI_TRANSACTION_APPROVED_FIXTURE,
} from './__fixtures__/wompi-openapi.fixtures';
import { WOMPI_OPENAPI_CONTRACT_META } from './wompi-openapi.metadata';
import { serializeWompiCreateLinkRequest } from './wompi-request-serializer';
import {
  validateWompiAplicativoResponse,
  validateWompiCreateLinkResponse,
  validateWompiDisableLinkResponse,
  validateWompiGetLinkResponse,
  validateWompiTransactionResponse,
} from './wompi-response.validators';

describe('Wompi OpenAPI v1 Contracts & Fixtures (BE-WOMPI-04)', () => {
  it('debe exponer la referencia oficial versionada de Swagger v1 y todos los endpoints requeridos', () => {
    expect(WOMPI_OPENAPI_CONTRACT_META.swaggerJsonUrl).toBe(
      'https://api.wompi.sv/swagger/v1/swagger.json',
    );
    expect(WOMPI_OPENAPI_CONTRACT_META.swaggerUiUrl).toBe(
      'https://api.wompi.sv/index.html',
    );
    expect(WOMPI_OPENAPI_CONTRACT_META.apiVersion).toBe('v1');
    expect(Object.values(WOMPI_OPENAPI_CONTRACT_META.endpoints)).toEqual([
      'GET /Aplicativo',
      'POST /EnlacePago',
      'GET /EnlacePago/{id}',
      'PUT /EnlacePago/{id}/desactivar',
      'GET /TransaccionCompra/{id}',
      'GET /TransaccionCompra/{idTransaccion}/comprobante',
    ]);
  });

  it('debe validar todos los fixtures sanitizados contra los serializadores y validadores runtime', () => {
    const serializedReq = serializeWompiCreateLinkRequest(
      WOMPI_CREATE_LINK_REQUEST_FIXTURE,
    );
    expect(serializedReq).toEqual(WOMPI_CREATE_LINK_REQUEST_FIXTURE);

    expect(
      validateWompiCreateLinkResponse(WOMPI_CREATE_LINK_RESPONSE_FIXTURE),
    ).toEqual(WOMPI_CREATE_LINK_RESPONSE_FIXTURE);

    expect(
      validateWompiGetLinkResponse(WOMPI_GET_LINK_RESPONSE_FIXTURE),
    ).toEqual(WOMPI_GET_LINK_RESPONSE_FIXTURE);

    expect(
      validateWompiDisableLinkResponse(
        WOMPI_DISABLE_LINK_RESPONSE_FIXTURE,
        900123,
      ),
    ).toEqual(WOMPI_DISABLE_LINK_RESPONSE_FIXTURE);

    expect(
      validateWompiTransactionResponse(WOMPI_TRANSACTION_APPROVED_FIXTURE),
    ).toEqual(WOMPI_TRANSACTION_APPROVED_FIXTURE);

    expect(validateWompiAplicativoResponse(WOMPI_APLICATIVO_FIXTURE)).toEqual(
      WOMPI_APLICATIVO_FIXTURE,
    );
  });

  it('debe rechazar campos externos inesperados y faltantes en WompiCreateLinkRequest', () => {
    expect(() =>
      serializeWompiCreateLinkRequest({
        ...WOMPI_CREATE_LINK_REQUEST_FIXTURE,
        campoInesperado: 'hack',
      } as any),
    ).toThrow(WompiApiError);

    expect(() =>
      serializeWompiCreateLinkRequest({
        ...WOMPI_CREATE_LINK_REQUEST_FIXTURE,
        formaPago: {
          ...WOMPI_CREATE_LINK_REQUEST_FIXTURE.formaPago,
          extraPago: true,
        } as any,
      }),
    ).toThrow(WompiApiError);

    expect(() =>
      serializeWompiCreateLinkRequest({
        ...WOMPI_CREATE_LINK_REQUEST_FIXTURE,
        monto: -10,
      }),
    ).toThrow(WompiApiError);

    expect(() =>
      serializeWompiCreateLinkRequest({
        ...WOMPI_CREATE_LINK_REQUEST_FIXTURE,
        formaPago: {
          ...WOMPI_CREATE_LINK_REQUEST_FIXTURE.formaPago,
          permitirTarjetaCreditoDebido: 'true' as any,
        },
      }),
    ).toThrow(WompiApiError);
  });

  it('debe rechazar respuestas externas con tipos inesperados o campos obligatorios ausentes', () => {
    expect(() =>
      validateWompiCreateLinkResponse({
        urlEnlace: 'https://lk.wompi.sv/Mock',
        estaProductivo: false,
      }),
    ).toThrow(
      expect.objectContaining({
        code: WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      }),
    );

    expect(() =>
      validateWompiCreateLinkResponse({
        ...WOMPI_CREATE_LINK_RESPONSE_FIXTURE,
        estaProductivo: 'false',
      }),
    ).toThrow(
      expect.objectContaining({
        code: WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      }),
    );

    expect(() =>
      validateWompiGetLinkResponse({
        ...WOMPI_GET_LINK_RESPONSE_FIXTURE,
        monto: '45.50',
      }),
    ).toThrow(
      expect.objectContaining({
        code: WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      }),
    );

    expect(() =>
      validateWompiTransactionResponse({
        ...WOMPI_TRANSACTION_APPROVED_FIXTURE,
        fechaTransaccion: 'fecha-invalida',
      }),
    ).toThrow(
      expect.objectContaining({
        code: WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      }),
    );
  });
});
