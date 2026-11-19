import { BadRequestException } from '@nestjs/common';

export interface FavoriteCursorPayload {
  createdAt: string;
  id: string;
}

/**
 * BE-FIX-FAV-11: Utilidad para codificación, decodificación y validación de cursores de paginación keyset.
 *
 * Características:
 * - Cursores opacos codificados en Base64URL.
 * - Encapsula tupla determinista (createdAt, id) para desempate monótono y ordenación estable.
 * - Protección contra inyecciones y cursores corruptos arrojando BadRequestException('INVALID_CURSOR').
 */
export class FavoriteCursorUtil {
  private static readonly MAX_CURSOR_LENGTH = 512;

  /**
   * Codifica la tupla (createdAt, id) en un token de cursor opaco Base64URL.
   */
  static encode(createdAt: Date | string, id: string): string {
    if (!createdAt || !id) {
      throw new Error('createdAt e id son requeridos para codificar un cursor');
    }
    const isoDate =
      createdAt instanceof Date
        ? createdAt.toISOString()
        : new Date(createdAt).toISOString();

    const payload: FavoriteCursorPayload = {
      createdAt: isoDate,
      id: String(id),
    };

    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  }

  /**
   * Decodifica y valida un token de cursor Base64URL.
   * Lanza BadRequestException si el cursor está malformado, corrupto o contiene tipos inválidos.
   */
  static decode(cursor: string): { createdAt: Date; id: string } {
    if (!cursor || typeof cursor !== 'string' || cursor.trim().length === 0) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_CURSOR',
        message: 'El cursor de paginación proporcionado no es válido.',
        error: 'Bad Request',
      });
    }

    if (cursor.length > this.MAX_CURSOR_LENGTH) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_CURSOR',
        message: 'El cursor excede la longitud máxima permitida.',
        error: 'Bad Request',
      });
    }

    try {
      const decodedJson = Buffer.from(cursor, 'base64url').toString('utf8');
      const payload = JSON.parse(decodedJson);

      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('Payload must be an object');
      }

      const { createdAt, id } = payload;
      if (!createdAt || typeof createdAt !== 'string') {
        throw new Error('createdAt must be a non-empty string');
      }

      if (!id || typeof id !== 'string' || id.trim().length === 0) {
        throw new Error('id must be a non-empty string');
      }

      const date = new Date(createdAt);
      if (isNaN(date.getTime())) {
        throw new Error('createdAt is not a valid date');
      }

      return {
        createdAt: date,
        id: id.trim(),
      };
    } catch (err: any) {
      if (err instanceof BadRequestException) {
        throw err;
      }
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_CURSOR',
        message:
          'El cursor de paginación proporcionado no es válido o está corrupto.',
        error: 'Bad Request',
      });
    }
  }
}

