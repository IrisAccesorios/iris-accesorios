import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { randomUUID } from 'crypto';

@Catch()
export class NotificationHttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(NotificationHttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const correlationId =
      (request.headers?.['x-correlation-id'] as string) || randomUUID();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorName = 'InternalServerError';
    let message = 'Internal server error';
    let details: any = undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        errorName = exception.name || 'HttpException';
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null
      ) {
        const resp = exceptionResponse as Record<string, any>;
        errorName = resp.error || exception.name || 'HttpException';
        if (Array.isArray(resp.message)) {
          message = 'Validation failed';
          details = resp.message;
        } else {
          message = resp.message || message;
          details = resp.details;
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        `[CorrelationId: ${correlationId}] [Unhandled Exception] ${exception.message}`,
        exception.stack,
      );
    } else {
      this.logger.error(
        `[CorrelationId: ${correlationId}] [Unknown Exception]`,
        JSON.stringify(exception),
      );
    }

    // Sanitización estricta: Garantizar que jamás se fuguen detalles internos, SQL o stack traces en 500
    if (statusCode === HttpStatus.INTERNAL_SERVER_ERROR) {
      message = 'Internal server error';
      details = undefined;
    }

    response.status(statusCode).json({
      statusCode,
      message,
      error: errorName,
      timestamp: new Date().toISOString(),
      path: request.url || '',
      correlationId,
      ...(details !== undefined ? { details } : {}),
    });
  }
}
