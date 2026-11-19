import { applyDecorators } from '@nestjs/common';
import {
  ApiConsumes,
  ApiBody,
  ApiResponse,
  ApiOperation,
} from '@nestjs/swagger';

export interface ApiMediaUploadOptions {
  summary?: string;
  description?: string;
  fieldName?: string;
  maxSizeBytes?: number;
  allowedTypes?: string[];
}

/**
 * Decorador Swagger de alto nivel para estandarizar la documentación de uploads multimedia.
 * Configura 'multipart/form-data', esquema del payload y códigos de respuesta HTTP de error estándar.
 */
export function ApiMediaUpload(options?: ApiMediaUploadOptions) {
  const fieldName = options?.fieldName || 'file';
  const maxSizeMb = options?.maxSizeBytes
    ? (options.maxSizeBytes / (1024 * 1024)).toFixed(0)
    : '10';
  const allowed = options?.allowedTypes?.join(', ') || 'JPG, PNG, WebP, GIF, SVG, PDF, MP4, WebM';

  return applyDecorators(
    ApiOperation({
      summary: options?.summary || 'Subir recurso multimedia',
      description:
        options?.description ||
        `Carga un archivo en memoria, valida integridad y persiste metadatos. Tamaño máximo: ${maxSizeMb} MB. Tipos admitidos: ${allowed}.`,
    }),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        required: [fieldName],
        properties: {
          [fieldName]: {
            type: 'string',
            format: 'binary',
            description: `Archivo binario a transferir (máx. ${maxSizeMb} MB)`,
          },
        },
      },
    }),
    ApiResponse({
      status: 201,
      description: 'Asset multimedia procesado y registrado exitosamente.',
    }),
    ApiResponse({
      status: 400,
      description:
        'Solicitud inválida (archivo no enviado, corrupto o parámetros ausentes).',
      schema: {
        example: {
          statusCode: 400,
          error: 'VALIDATION_ERROR',
          message: 'El archivo es requerido y no puede estar vacío.',
        },
      },
    }),
    ApiResponse({
      status: 401,
      description: 'No autenticado o token JWT inválido/expirado.',
      schema: {
        example: {
          statusCode: 401,
          error: 'Unauthorized',
          message: 'Token de acceso inválido, expirado o no proporcionado',
        },
      },
    }),
    ApiResponse({
      status: 403,
      description: 'Acceso denegado: falta de permisos requeridos (CONTENT_WRITE).',
      schema: {
        example: {
          statusCode: 403,
          error: 'Forbidden',
          message: 'No tienes permisos para esta acción',
        },
      },
    }),
    ApiResponse({
      status: 413,
      description:
        'El archivo supera el tamaño máximo permitido en el servidor.',
      schema: {
        example: {
          statusCode: 413,
          error: 'Payload Too Large',
          message: `El tamaño del archivo excede el límite permitido de ${maxSizeMb} MB.`,
        },
      },
    }),
    ApiResponse({
      status: 422,
      description:
        'Entidad no procesable: Formato o MIME Type no permitido.',
      schema: {
        example: {
          statusCode: 422,
          error: 'Unprocessable Entity',
          message:
            'El tipo de archivo enviado no está permitido.',
        },
      },
    }),
  );
}
