import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateLegalDocumentDto } from './update-legal-document.dto';
import { LegalBlockType } from '../enums/legal-document.enum';

describe('UpdateLegalDocumentDto (*.spec.ts)', () => {
  const createValidPayload = () => ({
    content: {
      title: 'Términos y Condiciones Generales',
      sections: [
        {
          heading: '1. Introducción y Ámbito',
          order: 1,
          blocks: [
            {
              type: LegalBlockType.PARAGRAPH,
              text: 'Bienvenido a nuestra plataforma de comercio electrónico.',
            },
          ],
        },
        {
          heading: '2. Obligaciones del Usuario',
          order: 2,
          blocks: [
            {
              type: LegalBlockType.BULLET_LIST,
              items: [
                'Proporcionar información veraz y actualizada',
                'Mantener la confidencialidad de sus credenciales',
              ],
            },
          ],
        },
      ],
    },
  });

  describe('Caso 1: Payload válido completo', () => {
    it('debe validar exitosamente con 0 errores una estructura correcta con título, 2 secciones (1 y 2), bloque PARAGRAPH y bloque BULLET_LIST válidos', async () => {
      const payload = createValidPayload();
      const dto = plainToInstance(UpdateLegalDocumentDto, payload);
      const errors = await validate(dto);

      expect(errors).toHaveLength(0);
    });
  });

  describe('Caso 2: Rechazo de HTML crudo', () => {
    it("debe fallar con el mensaje de rechazo de HTML si el campo text contiene <script>alert('xss')</script> o <p>Texto con etiquetas</p>", async () => {
      const payload1 = createValidPayload();
      payload1.content.sections[0].blocks[0].text =
        "<script>alert('xss')</script>";

      const dto1 = plainToInstance(UpdateLegalDocumentDto, payload1);
      const errors1 = await validate(dto1);

      expect(errors1.length).toBeGreaterThan(0);
      const errorMsg1 = JSON.stringify(errors1);
      expect(errorMsg1).toContain('no debe contener etiquetas HTML');

      const payload2 = createValidPayload();
      payload2.content.sections[0].blocks[0].text =
        '<p>Texto con etiquetas</p>';

      const dto2 = plainToInstance(UpdateLegalDocumentDto, payload2);
      const errors2 = await validate(dto2);

      expect(errors2.length).toBeGreaterThan(0);
      const errorMsg2 = JSON.stringify(errors2);
      expect(errorMsg2).toContain('no debe contener etiquetas HTML');
    });

    it('debe fallar con el mensaje de rechazo de HTML si un elemento dentro de items contiene <a href="...">Enlace</a>', async () => {
      const payload = createValidPayload();
      payload.content.sections[1].blocks[0].items = [
        '<a href="https://malicious.com">Enlace sospechoso</a>',
      ];

      const dto = plainToInstance(UpdateLegalDocumentDto, payload);
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      const errorMsg = JSON.stringify(errors);
      expect(errorMsg).toContain('no debe contener etiquetas HTML');
    });
  });

  describe('Caso 3: Validación condicional de bloque PARAGRAPH', () => {
    it('debe fallar si un bloque PARAGRAPH no tiene text o este queda vacío tras trim()', async () => {
      const payloadWithoutText = createValidPayload();
      delete (payloadWithoutText.content.sections[0].blocks[0] as any).text;

      const dtoWithoutText = plainToInstance(
        UpdateLegalDocumentDto,
        payloadWithoutText,
      );
      const errorsWithoutText = await validate(dtoWithoutText);

      expect(errorsWithoutText.length).toBeGreaterThan(0);
      const errorMsgWithoutText = JSON.stringify(errorsWithoutText);
      expect(errorMsgWithoutText).toContain('isValidLegalBlock');

      const payloadEmptySpaces = createValidPayload();
      payloadEmptySpaces.content.sections[0].blocks[0].text = '     ';

      const dtoEmptySpaces = plainToInstance(
        UpdateLegalDocumentDto,
        payloadEmptySpaces,
      );
      const errorsEmptySpaces = await validate(dtoEmptySpaces);

      expect(errorsEmptySpaces.length).toBeGreaterThan(0);
      const errorMsgEmptySpaces = JSON.stringify(errorsEmptySpaces);
      expect(errorMsgEmptySpaces).toContain('isValidLegalBlock');
    });

    it('debe fallar si un bloque PARAGRAPH intenta enviar items', async () => {
      const payloadWithItems = createValidPayload();
      (payloadWithItems.content.sections[0].blocks[0] as any).items = [
        'Elemento indebido en bloque de párrafo',
      ];

      const dto = plainToInstance(UpdateLegalDocumentDto, payloadWithItems);
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      const errorMsg = JSON.stringify(errors);
      expect(errorMsg).toContain('isValidLegalBlock');
    });
  });

  describe('Caso 4: Validación condicional de bloques de Lista', () => {
    it('debe fallar si un bloque BULLET_LIST o NUMBERED_LIST no tiene items o tiene array vacío', async () => {
      const payloadNoItems = createValidPayload();
      delete (payloadNoItems.content.sections[1].blocks[0] as any).items;

      const dtoNoItems = plainToInstance(
        UpdateLegalDocumentDto,
        payloadNoItems,
      );
      const errorsNoItems = await validate(dtoNoItems);

      expect(errorsNoItems.length).toBeGreaterThan(0);

      const payloadEmptyItems = createValidPayload();
      payloadEmptyItems.content.sections[1].blocks[0].items = [];

      const dtoEmptyItems = plainToInstance(
        UpdateLegalDocumentDto,
        payloadEmptyItems,
      );
      const errorsEmptyItems = await validate(dtoEmptyItems);

      expect(errorsEmptyItems.length).toBeGreaterThan(0);

      const payloadNumberedEmpty = createValidPayload();
      payloadNumberedEmpty.content.sections[1].blocks[0].type =
        LegalBlockType.NUMBERED_LIST;
      payloadNumberedEmpty.content.sections[1].blocks[0].items = [];

      const dtoNumberedEmpty = plainToInstance(
        UpdateLegalDocumentDto,
        payloadNumberedEmpty,
      );
      const errorsNumberedEmpty = await validate(dtoNumberedEmpty);

      expect(errorsNumberedEmpty.length).toBeGreaterThan(0);
    });

    it('debe validar correctamente cuando contiene un array de strings limpio', async () => {
      const payload = createValidPayload();
      payload.content.sections[1].blocks.push({
        type: LegalBlockType.NUMBERED_LIST,
        items: [
          'Primer paso legal comprobado',
          'Segundo paso debidamente firmado',
        ],
      });

      const dto = plainToInstance(UpdateLegalDocumentDto, payload);
      const errors = await validate(dto);

      expect(errors).toHaveLength(0);
    });
  });

  describe('Caso 5: Incoherencia en el orden de secciones', () => {
    it('debe rechazar dos secciones con el mismo order: 1', async () => {
      const payload = createValidPayload();
      payload.content.sections[1].order = 1;

      const dto = plainToInstance(UpdateLegalDocumentDto, payload);
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      const errorMsg = JSON.stringify(errors);
      expect(errorMsg).toContain('isValidSectionOrder');
    });

    it('debe rechazar una secuencia con huecos (ej. órdenes 1 y 3 sin el 2)', async () => {
      const payload = createValidPayload();
      payload.content.sections[1].order = 3;

      const dto = plainToInstance(UpdateLegalDocumentDto, payload);
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      const errorMsg = JSON.stringify(errors);
      expect(errorMsg).toContain('isValidSectionOrder');
    });
  });

  describe('Caso 6: Límites de longitud', () => {
    it('debe rechazar un texto de bloque que exceda los 5000 caracteres por @MaxLength', async () => {
      const payload = createValidPayload();
      payload.content.sections[0].blocks[0].text = 'A'.repeat(5001);

      const dto = plainToInstance(UpdateLegalDocumentDto, payload);
      const errors = await validate(dto);

      expect(errors.length).toBeGreaterThan(0);
      const errorMsg = JSON.stringify(errors);
      expect(errorMsg).toContain('maxLength');
    });
  });
});
