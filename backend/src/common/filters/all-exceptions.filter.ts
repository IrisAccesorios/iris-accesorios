import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

export function formatValidationErrors(
  errors: any[],
  parentPath = '',
): any[] {
  const result: any[] = [];

  for (const err of errors) {
    if (typeof err === 'string') {
      const formatted = err.replace(
        /([a-zA-Z0-9_]+)\.(\d+)\.([a-zA-Z0-9_]+)/g,
        '$1[$2].$3',
      );
      result.push(formatted);
      continue;
    }

    if (err && typeof err === 'object') {
      if (err.field && typeof err.field === 'string') {
        const formattedField = err.field.replace(
          /([a-zA-Z0-9_]+)\.(\d+)\.([a-zA-Z0-9_]+)/g,
          '$1[$2].$3',
        );
        result.push({
          ...err,
          field: formattedField,
          message: err.message ?? (err.errors ? err.errors.join(', ') : ''),
        });
        continue;
      }

      const currentProp = String(err.property ?? '');
      let currentPath = parentPath;
      if (!parentPath) {
        currentPath = currentProp;
      } else if (/^\d+$/.test(currentProp)) {
        currentPath = `${parentPath}[${currentProp}]`;
      } else if (currentProp) {
        currentPath = `${parentPath}.${currentProp}`;
      }

      if (err.constraints && Object.keys(err.constraints).length > 0) {
        const messages = Object.values(err.constraints) as string[];
        result.push({
          field: currentPath,
          message: messages.join(', '),
          errors: messages,
        });
      }

      if (err.children && Array.isArray(err.children) && err.children.length > 0) {
        result.push(...formatValidationErrors(err.children, currentPath));
      }
    }
  }

  return result;
}

/**
 * Filtro global de excepciones.
 * Captura CUALQUIER excepción lanzada en cualquier capa y la homogeniza
 * al formato estándar de error definido en el TDD § 2.6:
 *
 * {
 *   success: false,
 *   error: {
 *     code, message, details
 *   },
 *   timestamp
 * }
 *
 * NUNCA expone el stack trace al cliente ni trazas internas de SQL.
 * Los errores 500 se registran completos en el log del servidor.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'Error interno del servidor';
    let details: any = undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        code = this.getHttpStatusErrorCode(statusCode);
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null
      ) {
        const resp = exceptionResponse as Record<string, any>;

        // class-validator devuelve un array de mensajes en resp.message
        if (Array.isArray(resp.message)) {
          code = 'VALIDATION_ERROR';
          message = 'Los datos enviados no son válidos';
          details = formatValidationErrors(resp.message);
        } else if (resp.error && typeof resp.error === 'object') {
          code =
            resp.error.code ??
            resp.code ??
            this.getHttpStatusErrorCode(statusCode);
          message = resp.error.message ?? resp.message ?? message;
          details = resp.error.details ?? resp.details ?? undefined;
        } else {
          code = resp.code ?? this.getHttpStatusErrorCode(statusCode);
          message = resp.message ?? message;
          details = resp.details ?? undefined;
        }

        if (Array.isArray(details)) {
          details = formatValidationErrors(details);
        }
      }
    } else if (exception instanceof Error) {
      // Error no controlado — registrar completo en servidor, nunca al cliente
      this.logger.error(
        `[Unhandled Exception] ${exception.message}`,
        exception.stack,
      );
      statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
      code = 'INTERNAL_SERVER_ERROR';
      message = 'Error interno del servidor';
      details = undefined;
    } else {
      this.logger.error(`[Unknown Exception]`, JSON.stringify(exception));
      statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
      code = 'INTERNAL_SERVER_ERROR';
      message = 'Error interno del servidor';
      details = undefined;
    }

    // Sanitización estricta: nunca exponer SQL ni stack traces hacia el cliente
    const sqlRegex =
      /syntax error|queryfailed|violates foreign key|duplicate key|relation .* does not exist|column .* does not exist|typeorm|select\s+.*from|insert\s+into|update\s+.*set|delete\s+from/i;

    if (typeof message === 'string' && sqlRegex.test(message)) {
      message = 'Error en el procesamiento de la solicitud en base de datos';
      details = undefined;
    }

    if (details) {
      if (typeof details === 'string' && sqlRegex.test(details)) {
        details = undefined;
      } else if (Array.isArray(details)) {
        details = details.filter((d) => {
          if (typeof d === 'string') return !sqlRegex.test(d);
          if (typeof d?.message === 'string' && sqlRegex.test(d.message)) return false;
          return true;
        });
      } else if (typeof details === 'object') {
        delete (details as any).stack;
        delete (details as any).sql;
        delete (details as any).query;
        delete (details as any).parameters;
      }
    }

    response.status(statusCode).json({
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
      timestamp: new Date().toISOString(),
    });
  }

  private getHttpStatusErrorCode(statusCode: number): string {
    const statusMap: Record<number, string> = {
      400: 'BAD_REQUEST',
      401: 'UNAUTHORIZED',
      403: 'FORBIDDEN',
      404: 'NOT_FOUND',
      409: 'CONFLICT',
      422: 'VALIDATION_ERROR',
      423: 'LOCKED',
      429: 'TOO_MANY_REQUESTS',
      500: 'INTERNAL_SERVER_ERROR',
    };
    return statusMap[statusCode] ?? 'INTERNAL_SERVER_ERROR';
  }
}
