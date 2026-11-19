import {
  HttpException,
  HttpStatus,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  UnprocessableEntityException,
  InternalServerErrorException,
  ArgumentsHost,
} from '@nestjs/common';
import {
  DashboardExceptionFilter,
  DashboardErrorResponse,
} from './dashboard-exception.filter';

describe('DashboardExceptionFilter', () => {
  let filter: DashboardExceptionFilter;
  let mockResponse: any;
  let mockRequest: any;
  let mockHost: ArgumentsHost;
  let responseJson: DashboardErrorResponse | null;
  let responseStatusCode: number;
  let responseHeaders: Record<string, string>;

  beforeEach(() => {
    filter = new DashboardExceptionFilter();
    responseJson = null;
    responseStatusCode = 0;
    responseHeaders = {};

    mockResponse = {
      status: jest.fn().mockImplementation((status: number) => {
        responseStatusCode = status;
        return mockResponse;
      }),
      json: jest.fn().mockImplementation((payload: DashboardErrorResponse) => {
        responseJson = payload;
        return mockResponse;
      }),
      setHeader: jest.fn().mockImplementation((name: string, value: string) => {
        responseHeaders[name] = value;
      }),
    };

    mockRequest = {
      method: 'GET',
      url: '/api/v1/dashboard/overview',
      headers: {},
    };

    mockHost = {
      switchToHttp: () => ({
        getResponse: () => mockResponse,
        getRequest: () => mockRequest,
      }),
    } as unknown as ArgumentsHost;
  });

  describe('1. Matriz de Códigos de Estado HTTP Oficiales', () => {
    it('debe mapear 400 Bad Request para errores de parámetros o fechas inválidas', () => {
      const exception = new BadRequestException(
        'Formato de fecha inválido YYYY-MM-DD',
      );

      filter.catch(exception, mockHost);

      expect(responseStatusCode).toBe(HttpStatus.BAD_REQUEST);
      expect(responseJson).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Formato de fecha inválido YYYY-MM-DD',
      });
      expect(responseJson?.traceId).toBeDefined();
      expect(responseJson?.timestamp).toBeDefined();
    });

    it('debe mapear 401 Unauthorized para tokens ausentes o inválidos', () => {
      const exception = new UnauthorizedException(
        'Token de acceso no provisto o inválido',
      );

      filter.catch(exception, mockHost);

      expect(responseStatusCode).toBe(HttpStatus.UNAUTHORIZED);
      expect(responseJson).toMatchObject({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Token de acceso no provisto o inválido',
      });
      expect(responseJson?.traceId).toBeDefined();
    });

    it('debe mapear 403 Forbidden para usuarios sin permiso o sucursal fuera de alcance', () => {
      const exception = new ForbiddenException(
        'Acceso denegado: El usuario no tiene alcance sobre la sucursal solicitada',
      );

      filter.catch(exception, mockHost);

      expect(responseStatusCode).toBe(HttpStatus.FORBIDDEN);
      expect(responseJson).toMatchObject({
        statusCode: 403,
        error: 'Forbidden',
        message:
          'Acceso denegado: El usuario no tiene alcance sobre la sucursal solicitada',
      });
      expect(responseJson?.traceId).toBeDefined();
    });

    it('debe mapear 422 Unprocessable Entity para incompatibilidad de moneda o reglas financieras', () => {
      const exception = new UnprocessableEntityException(
        'Moneda no soportada: Sólo se admite moneda base USD para consolidación analítica',
      );

      filter.catch(exception, mockHost);

      expect(responseStatusCode).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(responseJson).toMatchObject({
        statusCode: 422,
        error: 'Unprocessable Entity',
        message:
          'Moneda no soportada: Sólo se admite moneda base USD para consolidación analítica',
      });
      expect(responseJson?.traceId).toBeDefined();
    });

    it('debe mapear 500 Internal Server Error para fallos no controlados del sistema', () => {
      const exception = new InternalServerErrorException(
        'Fallo crítico en el cálculo de variaciones',
      );

      filter.catch(exception, mockHost);

      expect(responseStatusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(responseJson).toMatchObject({
        statusCode: 500,
        error: 'Internal Server Error',
      });
      expect(responseJson?.traceId).toBeDefined();
    });
  });

  describe('2. REGLA DE ORO: Supresión Total de Fugas Técnicas (SQL y Stack Traces)', () => {
    it('nunca debe exponer consultas SQL en crudo al cliente ante errores de BD', () => {
      const rawSqlError = new Error(
        'QueryFailedError: SELECT * FROM orders WHERE d.branch_id = "malformed" - syntax error at or near "SELECT"',
      );
      (rawSqlError as any).query = 'SELECT * FROM orders WHERE user_id = "abc"';
      (rawSqlError as any).parameters = ['secret_db_password', 'internal_hash'];

      filter.catch(rawSqlError, mockHost);

      expect(responseStatusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      const jsonStr = JSON.stringify(responseJson);

      // Verificación de blindaje absoluto: no fuga de SQL ni credenciales
      expect(jsonStr).not.toContain('SELECT');
      expect(jsonStr).not.toContain('orders');
      expect(jsonStr).not.toContain('branch_id');
      expect(jsonStr).not.toContain('syntax error');
      expect(jsonStr).not.toContain('secret_db_password');
      expect(jsonStr).not.toContain('internal_hash');
      expect(responseJson?.message).toBe(
        'Ha ocurrido un error interno al procesar la solicitud analítica. Contacte al soporte técnico indicando el traceId.',
      );
    });

    it('nunca debe exponer el stack trace al cliente', () => {
      const errorWithStack = new Error(
        'Null pointer exception in aggregation algorithm',
      );
      errorWithStack.stack =
        'Error: Null pointer at FinancialAggregationService.calculate (/app/dist/service.js:145:20)';

      filter.catch(errorWithStack, mockHost);

      const jsonStr = JSON.stringify(responseJson);
      expect(jsonStr).not.toContain('/app/dist');
      expect(jsonStr).not.toContain('FinancialAggregationService');
      expect(jsonStr).not.toContain('stack');
      expect(responseJson).not.toHaveProperty('stack');
    });

    it('la estructura JSON debe contener estrictamente: statusCode, error, message, timestamp y traceId', () => {
      const error = new BadRequestException('Parámetro no válido');

      filter.catch(error, mockHost);

      expect(responseJson).toBeDefined();
      const keys = Object.keys(responseJson!);
      expect(keys.sort()).toEqual(
        ['statusCode', 'error', 'message', 'timestamp', 'traceId'].sort(),
      );
    });
  });

  describe('3. Trazabilidad con traceId y Cabeceras Seguras', () => {
    it('debe reutilizar el traceId si viene en la cabecera x-trace-id de la solicitud', () => {
      mockRequest.headers['x-trace-id'] = 'trace-id-externo-12345';
      const error = new BadRequestException('Error simple');

      filter.catch(error, mockHost);

      expect(responseJson?.traceId).toBe('trace-id-externo-12345');
      expect(responseHeaders['X-Trace-Id']).toBe('trace-id-externo-12345');
    });

    it('debe generar un UUID válido para traceId si no viene en cabeceras', () => {
      const error = new BadRequestException('Error simple');

      filter.catch(error, mockHost);

      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      expect(responseJson?.traceId).toMatch(uuidRegex);
      expect(responseHeaders['X-Trace-Id']).toMatch(uuidRegex);
    });

    it('debe emitir cabecera Cache-Control: private, no-store en respuestas de error', () => {
      const error = new ForbiddenException('Prohibido');

      filter.catch(error, mockHost);

      expect(responseHeaders['Cache-Control']).toContain('private, no-store');
    });
  });
});
