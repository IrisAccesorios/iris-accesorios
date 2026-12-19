import { validate, IsString } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { IsNotHtml, IsNotHtmlConstraint } from './is-not-html.validator';

class TestHtmlDto {
  @IsString()
  @IsNotHtml()
  content!: string;
}

class TestHtmlArrayDto {
  @IsNotHtml({ each: true })
  items!: string[];
}

describe('IsNotHtml Validator (*.spec.ts)', () => {
  let constraint: IsNotHtmlConstraint;

  beforeEach(() => {
    constraint = new IsNotHtmlConstraint();
  });

  describe('IsNotHtmlConstraint unit tests', () => {
    it('debe aceptar cadenas de texto sin etiquetas HTML', () => {
      expect(constraint.validate('Texto plano sin formato', {} as any)).toBe(
        true,
      );
      expect(
        constraint.validate(
          'Texto con signos de puntuación: ¡Hola! ¿Cómo estás? 100 > 50 & 2 < 3.',
          {} as any,
        ),
      ).toBe(true);
      expect(
        constraint.validate('Texto con saltos de línea\ny tabs\t.', {} as any),
      ).toBe(true);
    });

    it('debe aceptar valores null o undefined (delegado a @IsOptional/@IsNotEmpty)', () => {
      expect(constraint.validate(null, {} as any)).toBe(true);
      expect(constraint.validate(undefined, {} as any)).toBe(true);
    });

    it('debe rechazar etiquetas HTML estándar y provenientes de editores WYSIWYG', () => {
      expect(constraint.validate('<p>Texto en párrafo</p>', {} as any)).toBe(
        false,
      );
      expect(
        constraint.validate(
          'Texto con <script>alert("xss")</script>',
          {} as any,
        ),
      ).toBe(false);
      expect(
        constraint.validate('<span style="color:red">Alerta</span>', {} as any),
      ).toBe(false);
      expect(
        constraint.validate('Texto con salto <br/> en medio', {} as any),
      ).toBe(false);
      expect(
        constraint.validate(
          'Texto con <a href="https://example.com">enlace</a>',
          {} as any,
        ),
      ).toBe(false);
      expect(constraint.validate('</div>', {} as any)).toBe(false);
      expect(constraint.validate('<b>negrita</b>', {} as any)).toBe(false);
    });

    it('debe retornar el mensaje de error predeterminado con $property', () => {
      const message = constraint.defaultMessage({ property: 'text' } as any);
      expect(message).toBe(
        '$property no debe contener etiquetas HTML. Debe utilizarse la estructura JSON definida',
      );
    });
  });

  describe('Decorador @IsNotHtml() en DTOs', () => {
    it('debe validar exitosamente cuando no hay HTML en la propiedad', async () => {
      const dto = plainToInstance(TestHtmlDto, {
        content: 'Términos y condiciones legales en texto limpio.',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('debe fallar la validación y contener el mensaje de error cuando contiene HTML', async () => {
      const dto = plainToInstance(TestHtmlDto, {
        content: '<p>Términos con etiquetas HTML inyectadas</p>',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(1);
      expect(errors[0].constraints?.isNotHtml).toBe(
        'content no debe contener etiquetas HTML. Debe utilizarse la estructura JSON definida',
      );
    });

    it('debe validar con each: true sobre arreglos de cadenas', async () => {
      const validDto = plainToInstance(TestHtmlArrayDto, {
        items: ['Elemento 1', 'Elemento 2', 'Elemento 3'],
      });
      const validErrors = await validate(validDto);
      expect(validErrors).toHaveLength(0);

      const invalidDto = plainToInstance(TestHtmlArrayDto, {
        items: ['Elemento válido', '<b>Elemento con HTML</b>'],
      });
      const invalidErrors = await validate(invalidDto);
      expect(invalidErrors).toHaveLength(1);
      expect(invalidErrors[0].constraints?.isNotHtml).toBeDefined();
    });
  });
});
