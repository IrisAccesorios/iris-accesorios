import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { NotificationHttpExceptionFilter } from './notification-http-exception.filter';

describe('NotificationHttpExceptionFilter Unit Tests', () => {
  let filter: NotificationHttpExceptionFilter;
  let mockResponse: any;
  let mockRequest: any;
  let mockArgumentsHost: ArgumentsHost;

  beforeEach(() => {
    filter = new NotificationHttpExceptionFilter();
    jest.spyOn((filter as any).logger, 'error').mockImplementation(() => {});

    mockResponse = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    mockRequest = {
      url: '/api/v1/notifications',
      headers: {},
    };

    mockArgumentsHost = {
      switchToHttp: jest.fn().mockReturnValue({
        getResponse: () => mockResponse,
        getRequest: () => mockRequest,
      }),
    } as unknown as ArgumentsHost;
  });

  it('Subtask 8: should format 400 Bad Request validation errors with details array', () => {
    const exception = new HttpException(
      {
        statusCode: 400,
        error: 'Bad Request',
        message: [
          'limit no puede ser mayor a 100',
          'page debe ser mayor o igual a 1',
        ],
      },
      HttpStatus.BAD_REQUEST,
    );

    filter.catch(exception, mockArgumentsHost);

    expect(mockResponse.status).toHaveBeenCalledWith(400);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Validation failed',
        details: [
          'limit no puede ser mayor a 100',
          'page debe ser mayor o igual a 1',
        ],
        path: '/api/v1/notifications',
      }),
    );
  });

  it('Subtask 9 & 10 & 18: should sanitize 500 Internal Server Error, returning generic message and hiding stack traces / SQL details', () => {
    const dbException = new Error(
      'SELECT * FROM notifications WHERE syntax error near FROM',
    );
    dbException.stack =
      'Error: SELECT syntax error at FileSystem/postgres.ts:42';

    filter.catch(dbException, mockArgumentsHost);

    expect((filter as any).logger.error).toHaveBeenCalledWith(
      expect.stringContaining(
        '[Unhandled Exception] SELECT * FROM notifications WHERE syntax error near FROM',
      ),
      dbException.stack,
    );

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        error: 'InternalServerError',
        message: 'Internal server error',
        path: '/api/v1/notifications',
      }),
    );

    const jsonPayload = mockResponse.json.mock.calls[0][0];
    expect(jsonPayload.details).toBeUndefined();
    expect(JSON.stringify(jsonPayload)).not.toContain('syntax error');
    expect(JSON.stringify(jsonPayload)).not.toContain('FileSystem');
  });

  it('Subtask 9: should generate and attach a correlationId to the response', () => {
    const exception = new HttpException('Forbidden', HttpStatus.FORBIDDEN);

    filter.catch(exception, mockArgumentsHost);

    const jsonPayload = mockResponse.json.mock.calls[0][0];
    expect(jsonPayload.correlationId).toBeDefined();
    expect(typeof jsonPayload.correlationId).toBe('string');
  });
});
