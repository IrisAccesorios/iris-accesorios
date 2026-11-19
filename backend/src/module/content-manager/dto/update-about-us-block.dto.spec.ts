import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { BadRequestException } from '@nestjs/common';
import { UpdateAboutUsBlockDto } from './update-about-us-block.dto';

describe('UpdateAboutUsBlockDto', () => {
  it('debe validar exitosamente cuando los campos son válidos', async () => {
    const plain = {
      text: '   Texto descriptivo sobre nuestra historia   ',
      removeImage: 'true',
    };

    const dto = plainToInstance(UpdateAboutUsBlockDto, plain);
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.text).toBe('Texto descriptivo sobre nuestra historia');
    expect(dto.removeImage).toBe(true);
  });

  it('debe permitir campos vacíos u opcionales para borrador', async () => {
    const plain = {};
    const dto = plainToInstance(UpdateAboutUsBlockDto, plain);
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
  });

  it('debe fallar si el texto supera los 10000 caracteres', async () => {
    const plain = {
      text: 'a'.repeat(10001),
    };

    const dto = plainToInstance(UpdateAboutUsBlockDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].constraints?.maxLength).toBeDefined();
  });

  it('debe lanzar BadRequestException si removeImage es true y se envía archivo en validateMultipartConflict', () => {
    const dto = new UpdateAboutUsBlockDto();
    dto.removeImage = true;

    const mockFile = {
      buffer: Buffer.from('fake-image-data'),
      size: 1024,
    } as Express.Multer.File;

    expect(() => dto.validateMultipartConflict(mockFile)).toThrow(
      BadRequestException,
    );
    expect(() => dto.validateMultipartConflict(mockFile)).toThrow(
      'No se puede enviar un archivo de imagen y solicitar la eliminación de la imagen actual simultáneamente',
    );
  });

  it('no debe lanzar error si removeImage es false y se envía archivo', () => {
    const dto = new UpdateAboutUsBlockDto();
    dto.removeImage = false;

    const mockFile = {
      buffer: Buffer.from('fake-image-data'),
      size: 1024,
    } as Express.Multer.File;

    expect(() => dto.validateMultipartConflict(mockFile)).not.toThrow();
  });

  it('no debe lanzar error si removeImage es true pero no se envía archivo', () => {
    const dto = new UpdateAboutUsBlockDto();
    dto.removeImage = true;

    expect(() => dto.validateMultipartConflict(undefined)).not.toThrow();
  });
});
