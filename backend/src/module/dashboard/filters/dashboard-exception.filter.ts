import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { randomUUID } from 'crypto';

/**
 * Estructura estándar de respuesta de error del Dashboard.
 *
 * REGLAS DE SEGURIDAD Y FIABILIDAD:
 * - Cumple con ISO/IEC 27001, OWASP API Security Top 10 y PCI-DSS.
 * - Formato JSON canónico predecible y consistente.
 * - Prohíbe terminantemente la fuga de stack traces, consultas SQL, esquemas de BD o credenciales.
 */
export interface DashboardErrorResponse {
  readonly statusCode: number;
  readonly error: string;
  readonly message: string | string[];
  readonly timestamp: string;
  readonly traceId: string;
}

/**
 * Filtro de Excepciones Seguras para el Módulo de Dashboard / Analíticas.
 *
 * Mapeo de Códigos de Estado HTTP Oficiales:
 * - 400 Bad Request: Parámetros de consulta o formato de fechas inválidos.
 * - 401 Unauthorized: Token JWT ausente, expirado o inválido.
 * - 403 Forbidden: Sin permiso dashboard:read o sucursal fuera de alcance.
 * - 422 Unprocessable Entity: Incompatibilidad de moneda o regla financiera no procesable.
 * - 500 Internal Server Error: Fallos no controlados o excepciones de base de datos.
 */
@Catch()
export class DashboardExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(DashboardExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    // 1. Generación u obtención del Identificador Único de Rastreo (traceId)
    const incomingTraceId =
      request.headers['x-trace-id'] || request.headers['x-request-id'];
    const traceId: string =
      typeof incomingTraceId === 'string' && incomingTraceId.trim().length > 0
        ? incomingTraceId
        : randomUUID();

    // 2. Determinación del código de estado HTTP y error semántico
    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let rawError = 'Internal Server Error';
    let rawMessage: unknown = 'Error interno del servidor';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();

      rawError = this.getStandardHttpError(statusCode);

      if (typeof res === 'string') {
        rawMessage = res;
      } else if (typeof res === 'object' && res !== null) {
        const respObj = res as Record<string, any>;
        if (respObj.error && typeof respObj.error === 'string') {
          rawError = respObj.error;
        }
        if (respObj.message !== undefined) {
          rawMessage = respObj.message;
        } else if (respObj.error && typeof respObj.error === 'object') {
          rawMessage = respObj.error.message ?? rawMessage;
        }
      }
    } else {
      // Excepción no controlada o error de infraestructura (ej. TypeORM QueryFailedError)
      statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
      rawError = 'Internal Server Error';
      rawMessage =
        'Ha ocurrido un error interno al procesar la solicitud analítica. Contacte al soporte técnico indicando el traceId.';
    }

    // 3. Sanitización estricta: Supresión total de PII, SQL y stack traces hacia el cliente
    const sanitizedMessage = this.sanitizeErrorMessage(rawMessage, statusCode);
    const sanitizedError = this.sanitizeErrorName(rawError, statusCode);

    // 4. Registro seguro de auditoría en los logs del servidor (Full Technical Context)
    this.logServerIncident(traceId, request, statusCode, exception);

    // 5. Inyección de cabecera de rastreo y emisión de respuesta segura al cliente
    response.setHeader('X-Trace-Id', traceId);
    response.setHeader(
      'Cache-Control',
      'private, no-store, no-cache, must-revalidate, max-age=0',
    );

    const payload: DashboardErrorResponse = {
      statusCode,
      error: sanitizedError,
      message: sanitizedMessage,
      timestamp: new Date().toISOString(),
      traceId,
    };

    response.status(statusCode).json(payload);
  }

  /**
   * Mapea códigos de estado HTTP a descripciones canónicas estandarizadas.
   */
  private getStandardHttpError(statusCode: number): string {
    const errorMap: Record<number, string> = {
      [HttpStatus.BAD_REQUEST]: 'Bad Request',
      [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
      [HttpStatus.FORBIDDEN]: 'Forbidden',
      [HttpStatus.NOT_FOUND]: 'Not Found',
      [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Entity',
      [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
    };
    return errorMap[statusCode] ?? 'Http Error';
  }

  /**
   * REGLA DE ORO: Filtra cualquier detalle técnico sensible en la respuesta al cliente.
   */
  private sanitizeErrorMessage(
    rawMessage: unknown,
    statusCode: number,
  ): string | string[] {
    // Errores 500: Siempre opacos al cliente
    if (statusCode >= 500) {
      return 'Ha ocurrido un error interno al procesar la solicitud analítica. Contacte al soporte técnico indicando el traceId.';
    }

    if (Array.isArray(rawMessage)) {
      return rawMessage.map((msg) => String(msg));
    }

    if (typeof rawMessage === 'string') {
      // Detección y filtrado de patrones de bases de datos / SQL
      const sqlPatterns = [
        /select\s+/i,
        /insert\s+into/i,
        /update\s+/i,
        /delete\s+from/i,
        /relation\s+".*"\s+does\s+not\s+exist/i,
        /syntax\s+error/i,
        /drivererror/i,
        /typeorm/i,
        /postgres/i,
      ];
      if (sqlPatterns.some((pattern) => pattern.test(rawMessage))) {
        return 'Los datos de la consulta no pudieron ser procesados.';
      }
      return rawMessage;
    }

    return 'Solicitud inválida o no procesable.';
  }

  /**
   * Sanitiza el nombre semántico del error.
   */
  private sanitizeErrorName(rawError: string, statusCode: number): string {
    if (statusCode >= 500) {
      return 'Internal Server Error';
    }
    return rawError;
  }

  /**
   * Registra el incidente en consola/auditoría interna con el stack trace completo.
   */
  private logServerIncident(
    traceId: string,
    request: Request,
    statusCode: number,
    exception: unknown,
  ): void {
    const method = request?.method ?? 'UNKNOWN';
    const url = request?.originalUrl || request?.url || '';

    if (statusCode >= 500) {
      const errorMsg =
        exception instanceof Error
          ? exception.message
          : JSON.stringify(exception);
      const stack = exception instanceof Error ? exception.stack : undefined;

      this.logger.error(
        `[TraceID: ${traceId}] [${method} ${url}] [HTTP ${statusCode}] Unhandled Exception: ${errorMsg}`,
        stack,
      );
    } else {
      const warningMsg =
        exception instanceof Error
          ? exception.message
          : typeof exception === 'string'
            ? exception
            : 'Client Error';

      this.logger.warn(
        `[TraceID: ${traceId}] [${method} ${url}] [HTTP ${statusCode}] Client Exception: ${warningMsg}`,
      );
    }
  }
}
