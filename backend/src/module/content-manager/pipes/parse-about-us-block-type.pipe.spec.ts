import { BadRequestException } from '@nestjs/common';
import { ParseAboutUsBlockTypePipe } from './parse-about-us-block-type.pipe';
import { AboutUsBlockType } from '../enums/about-us.enum';

describe('ParseAboutUsBlockTypePipe', () => {
  let pipe: ParseAboutUsBlockTypePipe;

  beforeEach(() => {
    pipe = new ParseAboutUsBlockTypePipe();
  });

  it('debe transformar correctamente los valores válidos en mayúsculas o minúsculas', () => {
    expect(pipe.transform('HISTORY')).toBe(AboutUsBlockType.HISTORY);
    expect(pipe.transform('history')).toBe(AboutUsBlockType.HISTORY);
    expect(pipe.transform('MISSION')).toBe(AboutUsBlockType.MISSION);
    expect(pipe.transform('mission')).toBe(AboutUsBlockType.MISSION);
    expect(pipe.transform('VISION')).toBe(AboutUsBlockType.VISION);
    expect(pipe.transform('vision')).toBe(AboutUsBlockType.VISION);
  });

  it('debe ignorar espacios en blanco laterales', () => {
    expect(pipe.transform('  history  ')).toBe(AboutUsBlockType.HISTORY);
  });

  it('debe lanzar BadRequestException si el tipo de bloque no es válido', () => {
    expect(() => pipe.transform('UNKNOWN')).toThrow(BadRequestException);
    expect(() => pipe.transform('UNKNOWN')).toThrow(
      'Tipo de bloque inválido. Valores permitidos: HISTORY, MISSION, VISION',
    );
  });

  it('debe lanzar BadRequestException si el valor es vacío o no es string', () => {
    expect(() => pipe.transform('')).toThrow(BadRequestException);
    expect(() => pipe.transform(null as any)).toThrow(BadRequestException);
    expect(() => pipe.transform(undefined as any)).toThrow(BadRequestException);
  });
});
