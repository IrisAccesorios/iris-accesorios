import { BadRequestException } from '@nestjs/common';
import { FavoriteCursorUtil } from './favorite-cursor.util';

describe('FavoriteCursorUtil', () => {
  const sampleDate = new Date('2026-08-25T14:30:00.000Z');
  const sampleId = 'c9f8a7b6-e5d4-4000-a000-ef1234567890';

  describe('encode', () => {
    it('debe codificar exitosamente la tupla (createdAt, id) en un string Base64URL', () => {
      const cursor = FavoriteCursorUtil.encode(sampleDate, sampleId);
      expect(typeof cursor).toBe('string');
      expect(cursor.length).toBeGreaterThan(10);
      // Base64URL no debe contener +, / ni =
      expect(cursor).not.toContain('+');
      expect(cursor).not.toContain('/');
      expect(cursor).not.toContain('=');
    });

    it('debe aceptar createdAt como string ISO o Date', () => {
      const cursorFromDate = FavoriteCursorUtil.encode(sampleDate, sampleId);
      const cursorFromString = FavoriteCursorUtil.encode(
        sampleDate.toISOString(),
        sampleId,
      );
      expect(cursorFromDate).toBe(cursorFromString);
    });

    it('debe lanzar error si createdAt o id no son provistos', () => {
      expect(() => FavoriteCursorUtil.encode(null as any, sampleId)).toThrow();
      expect(() => FavoriteCursorUtil.encode(sampleDate, '' as any)).toThrow();
    });
  });

  describe('decode', () => {
    it('debe decodificar un cursor válido devolviendo Date e id idénticos', () => {
      const cursor = FavoriteCursorUtil.encode(sampleDate, sampleId);
      const decoded = FavoriteCursorUtil.decode(cursor);

      expect(decoded.createdAt).toBeInstanceOf(Date);
      expect(decoded.createdAt.toISOString()).toBe(sampleDate.toISOString());
      expect(decoded.id).toBe(sampleId);
    });

    it('debe lanzar BadRequestException (INVALID_CURSOR) ante cursor nulo, indefinido o vacío', () => {
      expect(() => FavoriteCursorUtil.decode('')).toThrow(BadRequestException);
      expect(() => FavoriteCursorUtil.decode(null as any)).toThrow(
        BadRequestException,
      );
      expect(() => FavoriteCursorUtil.decode('   ')).toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException ante texto no base64 o json inválido', () => {
      expect(() => FavoriteCursorUtil.decode('!!!not-valid-base64???')).toThrow(
        BadRequestException,
      );
      // base64 de un texto que no es json
      const notJson = Buffer.from('esto no es json').toString('base64url');
      expect(() => FavoriteCursorUtil.decode(notJson)).toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException si el cursor excede la longitud máxima (512 caracteres)', () => {
      const hugeCursor = 'a'.repeat(513);
      expect(() => FavoriteCursorUtil.decode(hugeCursor)).toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException si el payload carece de createdAt o id', () => {
      const noId = Buffer.from(
        JSON.stringify({ createdAt: sampleDate.toISOString() }),
      ).toString('base64url');
      expect(() => FavoriteCursorUtil.decode(noId)).toThrow(
        BadRequestException,
      );

      const noDate = Buffer.from(JSON.stringify({ id: sampleId })).toString(
        'base64url',
      );
      expect(() => FavoriteCursorUtil.decode(noDate)).toThrow(
        BadRequestException,
      );
    });

    it('debe lanzar BadRequestException si createdAt es una fecha inválida', () => {
      const invalidDateCursor = Buffer.from(
        JSON.stringify({
          createdAt: 'fecha-totalmente-invalida',
          id: sampleId,
        }),
      ).toString('base64url');
      expect(() => FavoriteCursorUtil.decode(invalidDateCursor)).toThrow(
        BadRequestException,
      );
    });
  });
});
