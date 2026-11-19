import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UpdateFooterDto } from './update-footer.dto';

describe('UpdateFooterDto', () => {
  it('debe validar y normalizar correctamente con campos válidos', async () => {
    const plain = {
      address: '  Av. Reforma 222, CDMX  ',
      email: '  contacto@empresa.com  ',
      phone: '  +52 55 1234-5678  ',
      facebookUrl: 'https://facebook.com/empresa',
      instagramUrl: 'https://instagram.com/empresa',
      tiktokUrl: 'https://tiktok.com/@empresa',
      xUrl: 'https://x.com/empresa',
      description: '  Descripción corporativa  ',
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.address).toBe('Av. Reforma 222, CDMX');
    expect(dto.email).toBe('contacto@empresa.com');
    expect(dto.phone).toBe('+52 55 1234-5678');
    expect(dto.description).toBe('Descripción corporativa');
  });

  it('debe transformar cadenas vacías y con solo espacios a null', async () => {
    const plain = {
      address: '   ',
      email: '',
      phone: '  ',
      facebookUrl: '',
      instagramUrl: '   ',
      tiktokUrl: '',
      xUrl: '  ',
      description: '',
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.address).toBeNull();
    expect(dto.email).toBeNull();
    expect(dto.phone).toBeNull();
    expect(dto.facebookUrl).toBeNull();
    expect(dto.instagramUrl).toBeNull();
    expect(dto.tiktokUrl).toBeNull();
    expect(dto.xUrl).toBeNull();
    expect(dto.description).toBeNull();
  });

  it('debe rechazar emails inválidos', async () => {
    const plain = {
      email: 'correo-no-valido',
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('email');
  });

  it('debe rechazar URLs con http:// o sin protocolo', async () => {
    const plain = {
      facebookUrl: 'http://facebook.com/empresa',
      instagramUrl: 'instagram.com/empresa',
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBe(2);
    const properties = errors.map((e) => e.property);
    expect(properties).toContain('facebookUrl');
    expect(properties).toContain('instagramUrl');
  });

  it('debe rechazar teléfonos con caracteres inválidos (letras o caracteres especiales no telefónicos)', async () => {
    const plain = {
      phone: '+52 55 1234-ABCD#',
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('phone');
  });

  it('debe validar longitud máxima en los campos', async () => {
    const plain = {
      address: 'a'.repeat(501),
      email: `${'a'.repeat(250)}@test.com`,
      phone: '1'.repeat(41),
      description: 'd'.repeat(1001),
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
    const properties = errors.map((e) => e.property);
    expect(properties).toContain('address');
    expect(properties).toContain('phone');
    expect(properties).toContain('description');
  });

  it('debe aceptar actualización parcial según el ejemplo del ERP (solo address, phone, description)', async () => {
    const plain = {
      address: 'San Salvador, El Salvador',
      phone: '+503 2222 2222',
      description: 'Moda diseñada para acompañarte.',
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
    expect(dto.address).toBe('San Salvador, El Salvador');
    expect(dto.phone).toBe('+503 2222 2222');
    expect(dto.description).toBe('Moda diseñada para acompañarte.');
    expect(dto.email).toBeUndefined();
    expect(dto.facebookUrl).toBeUndefined();
  });

  it('debe rechazar propiedades que no pertenezcan al DTO con forbidNonWhitelisted', async () => {
    const plain = {
      address: 'San Salvador, El Salvador',
      propiedadInvalida: 'no-permitido',
      otraPropiedad: 123,
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

    expect(errors.length).toBeGreaterThan(0);
    const properties = errors.map((e) => e.property);
    expect(properties).toContain('propiedadInvalida');
    expect(properties).toContain('otraPropiedad');
  });

  it('debe rechazar tipos no string en campos de texto', async () => {
    const plain = {
      address: 12345,
      description: true,
    };

    const dto = plainToInstance(UpdateFooterDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBe(2);
    const properties = errors.map((e) => e.property);
    expect(properties).toContain('address');
    expect(properties).toContain('description');
  });
});
