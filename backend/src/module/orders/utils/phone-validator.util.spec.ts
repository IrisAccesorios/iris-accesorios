import { BadRequestException } from '@nestjs/common';
import {
  validateAndNormalizeContactPhone,
  SALVADORAN_PHONE_REGEX,
} from './phone-validator.util';
import { OrderErrorCode } from '../enums/order-error-code.enum';

describe('validateAndNormalizeContactPhone', () => {
  describe('Formatos válidos', () => {
    it('debe normalizar 8 dígitos locales consecutivos (71234567) a +50371234567', () => {
      const result = validateAndNormalizeContactPhone('71234567');
      expect(result).toBe('+50371234567');
      expect(result.length).toBe(12);
      expect(result.replace('+', '').length).toBe(11);
    });

    it('debe normalizar 8 dígitos con espacio de presentación (7123 4567) a +50371234567', () => {
      const result = validateAndNormalizeContactPhone('7123 4567');
      expect(result).toBe('+50371234567');
      expect(result.length).toBe(12);
      expect(result.replace('+', '').length).toBe(11);
    });

    it('debe admitir y mantener formato internacional con prefijo (+50371234567)', () => {
      const result = validateAndNormalizeContactPhone('+50371234567');
      expect(result).toBe('+50371234567');
      expect(result.length).toBe(12);
      expect(result.replace('+', '').length).toBe(11);
    });

    it('debe admitir cualquier dígito inicial local del 1 al 9', () => {
      expect(validateAndNormalizeContactPhone('12345678')).toBe('+50312345678');
      expect(validateAndNormalizeContactPhone('2222 3333')).toBe(
        '+50322223333',
      );
      expect(validateAndNormalizeContactPhone('+50361234567')).toBe(
        '+50361234567',
      );
      expect(validateAndNormalizeContactPhone('+50398765432')).toBe(
        '+50398765432',
      );
    });
  });

  describe('Formatos inválidos y rechazos estrictos', () => {
    const invalidCases: Array<{ label: string; value: any }> = [
      { label: 'primer dígito local es 0 (01234567)', value: '01234567' },
      {
        label: 'primer dígito local es 0 con espacio (0123 4567)',
        value: '0123 4567',
      },
      {
        label: 'primer dígito local es 0 con prefijo (+50301234567)',
        value: '+50301234567',
      },
      { label: '7 dígitos locales (7123456)', value: '7123456' },
      { label: '9 dígitos locales (712345678)', value: '712345678' },
      { label: 'código de país foráneo (+50471234567)', value: '+50471234567' },
      { label: 'guion de presentación (7123-4567)', value: '7123-4567' },
      {
        label: 'guiones con prefijo (+503-7123-4567)',
        value: '+503-7123-4567',
      },
      { label: 'caracteres alfabéticos (abcdefgh)', value: 'abcdefgh' },
      { label: 'letras combinadas con dígitos (7123456a)', value: '7123456a' },
      { label: 'cadena vacía ("")', value: '' },
      { label: 'solo espacios ("   ")', value: '   ' },
      {
        label: 'prefijo +503 duplicado (+503+50371234567)',
        value: '+503+50371234567',
      },
      { label: 'prefijo sin más (+5035037123456)', value: '+5035037123456' },
      { label: 'espacio tras prefijo (+503 71234567)', value: '+503 71234567' },
      {
        label: 'espacio en posición incorrecta (71 234567)',
        value: '71 234567',
      },
      {
        label: 'espacio en posición incorrecta (712 34567)',
        value: '712 34567',
      },
      {
        label: 'espacio en posición incorrecta (71234 567)',
        value: '71234 567',
      },
      {
        label: 'múltiples espacios consecutivos (7123  4567)',
        value: '7123  4567',
      },
      { label: 'espacio inicial ( 71234567)', value: ' 71234567' },
      { label: 'espacio final (71234567 )', value: '71234567 ' },
      {
        label: 'espacio inicial con prefijo ( +50371234567)',
        value: ' +50371234567',
      },
      {
        label: 'espacio final con prefijo (+50371234567 )',
        value: '+50371234567 ',
      },
      {
        label: 'espacios externos con espacio medio ( 7123 4567 )',
        value: ' 7123 4567 ',
      },
      {
        label: 'caracteres invisibles (\u200B71234567)',
        value: '\u200B71234567',
      },
      { label: 'tabuladores (\t71234567)', value: '\t71234567' },
      { label: 'salto de línea (\n71234567)', value: '\n71234567' },
      { label: 'tipo null', value: null },
      { label: 'tipo undefined', value: undefined },
      { label: 'tipo number', value: 71234567 },
      { label: 'tipo object', value: { phone: '71234567' } },
      { label: 'tipo array', value: ['71234567'] },
      { label: 'tipo boolean', value: true },
    ];

    invalidCases.forEach(({ label, value }) => {
      it(`debe rechazar cuando ${label}`, () => {
        try {
          validateAndNormalizeContactPhone(value);
          fail(`Debería haber lanzado BadRequestException para ${label}`);
        } catch (error: any) {
          expect(error).toBeInstanceOf(BadRequestException);
          const response = error.getResponse();
          expect(response.code).toBe(OrderErrorCode.INVALID_CONTACT_PHONE);
          expect(response.details).toEqual({ field: 'contact.phone' });
        }
      });
    });
  });
});
