import { AllExceptionsFilter } from './all-exceptions.filter';
import { HttpException, HttpStatus } from '@nestjs/common';
import { ArgumentsHost } from '@nestjs/common';

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;
  let mockResponse: any;
  let mockRequest: any;
  let mockHost: ArgumentsHost;

  beforeEach(() => {
    filter = new AllExceptionsFilter();
    jest.spyOn((filter as any).logger, 'error').mockImplementation(() => {});

    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };

    mockRequest = {
      url: '/api/v1/test',
    };

    mockHost = {
      switchToHttp: jest.fn().mockReturnValue({
        getResponse: jest.fn().mockReturnValue(mockResponse),
        getRequest: jest.fn().mockReturnValue(mockRequest),
      }),
    } as unknown as ArgumentsHost;
  });

  it('debe formatear una HttpException correctamente', () => {
    const exception = new HttpException('No encontrado', HttpStatus.NOT_FOUND);

    filter.catch(exception, mockHost);

    expect(mockResponse.status).toHaveBeenCalledWith(404);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: 'No encontrado',
        },
      }),
    );
  });

  it('debe desempaquetar respuestas anidadas con objeto error', () => {
    const exception = new HttpException(
      {
        success: false,
        error: {
          code: 'STOCK_CONFLICT',
          message: 'Stock insuficiente para el producto',
          details: { requested: 5, available: 2 },
        },
      },
      HttpStatus.CONFLICT,
    );

    filter.catch(exception, mockHost);

    expect(mockResponse.status).toHaveBeenCalledWith(409);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: {
          code: 'STOCK_CONFLICT',
          message: 'Stock insuficiente para el producto',
          details: { requested: 5, available: 2 },
        },
      }),
    );
  });

  it('debe retornar 500 para errores no controlados', () => {
    const exception = new Error('Error inesperado');

    filter.catch(exception, mockHost);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Error interno del servidor',
        },
      }),
    );
  });

  it('debe unir array de mensajes de class-validator en string y asignar codigo de validacion', () => {
    const exception = new HttpException(
      { message: ['campo requerido', 'email inválido'], error: 'Bad Request' },
      HttpStatus.BAD_REQUEST,
    );

    filter.catch(exception, mockHost);

    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Los datos enviados no son válidos',
          details: ['campo requerido', 'email inválido'],
        },
      }),
    );
  });

  it('debe sanitizar mensajes con sentencias SQL y suprimir stack traces', () => {
    const exception = new HttpException(
      {
        code: 'DB_ERROR',
        message:
          'QueryFailedError: syntax error at or near "SELECT" in table orders',
        details: {
          sql: 'SELECT * FROM orders WHERE id = 1',
          stack: 'Error: QueryFailedError at /app/query.js',
          userField: 'orderId',
        },
      },
      HttpStatus.INTERNAL_SERVER_ERROR,
    );

    filter.catch(exception, mockHost);

    const jsonCall = mockResponse.json.mock.calls[0][0];
    expect(jsonCall.error.message).toBe(
      'Error en el procesamiento de la solicitud en base de datos',
    );
    expect(jsonCall.error.details).toBeUndefined();
  });

  it('debe formatear errores de propiedad anidada con ruta de índice exacta ej. variants[2].unitCost', () => {
    const nestedValidationException = new HttpException(
      {
        message: 'Los datos enviados no son válidos',
        details: [
          {
            property: 'variants',
            children: [
              {
                property: '2',
                children: [
                  {
                    property: 'unitCost',
                    constraints: {
                      min: 'unitCost no puede ser menor a 0',
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
      HttpStatus.BAD_REQUEST,
    );

    filter.catch(nestedValidationException, mockHost);

    const jsonCall = mockResponse.json.mock.calls[0][0];
    expect(jsonCall.error.code).toBe('BAD_REQUEST');
    expect(jsonCall.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'variants[2].unitCost',
          message: 'unitCost no puede ser menor a 0',
        }),
      ]),
    );
  });

  it('debe asignar códigos HTTP consistentes 400, 404, 409 y 422', () => {
    // 400 Bad Request
    filter.catch(
      new HttpException('Formato inválido', HttpStatus.BAD_REQUEST),
      mockHost,
    );
    expect(mockResponse.status).toHaveBeenCalledWith(400);

    // 404 Not Found
    filter.catch(
      new HttpException('Inventario no encontrado', HttpStatus.NOT_FOUND),
      mockHost,
    );
    expect(mockResponse.status).toHaveBeenCalledWith(404);

    // 409 Conflict
    filter.catch(
      new HttpException(
        'El detalle det-99 no pertenece al inventario inv-1',
        HttpStatus.CONFLICT,
      ),
      mockHost,
    );
    expect(mockResponse.status).toHaveBeenCalledWith(409);

    // 422 Unprocessable Entity
    filter.catch(
      new HttpException(
        'Regla de negocio violada',
        HttpStatus.UNPROCESSABLE_ENTITY,
      ),
      mockHost,
    );
    expect(mockResponse.status).toHaveBeenCalledWith(422);
  });

  it('debe sanitizar errores no controlados y jamás exponer SQL crudo ni stack trace al cliente', () => {
    const rawSqlError = new Error(
      'syntax error at or near "SELECT * FROM inventories WHERE id = 123"',
    );
    (rawSqlError as any).stack =
      'Error at pg.query (/app/node_modules/pg/client.js:12:34)';

    filter.catch(rawSqlError, mockHost);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    const jsonCall = mockResponse.json.mock.calls[0][0];
    expect(jsonCall.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(jsonCall.error.message).toBe('Error interno del servidor');
    expect(jsonCall.error.details).toBeUndefined();
    expect(JSON.stringify(jsonCall)).not.toContain('SELECT');
    expect(JSON.stringify(jsonCall)).not.toContain('node_modules');
  });

  it('debe incluir timestamp en la respuesta', () => {
    const exception = new HttpException('Error', HttpStatus.BAD_REQUEST);

    filter.catch(exception, mockHost);

    const jsonCall = mockResponse.json.mock.calls[0][0];
    expect(jsonCall).toHaveProperty('success', false);
    expect(jsonCall.error).toHaveProperty('code');
    expect(jsonCall).toHaveProperty('timestamp');
    expect(new Date(jsonCall.timestamp).toString()).not.toBe('Invalid Date');
  });
});
