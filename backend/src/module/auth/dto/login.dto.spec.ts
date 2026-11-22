import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { LoginDto } from './login.dto';

describe('LoginDto - Validación y Compatibilidad', () => {
  it('debe validar exitosamente cuando se provee username y password válidos', async () => {
    const dto = plainToInstance(LoginDto, {
      username: 'juan.perez',
      password: 'Password123!',
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.username).toBe('juan.perez');
    expect(dto.password).toBe('Password123!');
  });

  it('debe aplicar trim al username', async () => {
    const dto = plainToInstance(LoginDto, {
      username: '  carlos.mendoza  ',
      password: 'Password123!',
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.username).toBe('carlos.mendoza');
  });

  it('debe admitir email en el campo email para compatibilidad durante transición', async () => {
    const dto = plainToInstance(LoginDto, {
      email: 'juan@empresa.com',
      password: 'Password123!',
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
    expect(dto.username).toBe('juan@empresa.com');
  });

  it('debe rechazar cuando username y email están ausentes o vacíos', async () => {
    const dto = plainToInstance(LoginDto, {
      password: 'Password123!',
    });

    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
    const userError = errors.find((e) => e.property === 'username');
    expect(userError).toBeDefined();
  });

  it('debe rechazar contraseñas con menos de 6 caracteres', async () => {
    const dto = plainToInstance(LoginDto, {
      username: 'juan.perez',
      password: '123',
    });

    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
    const passError = errors.find((e) => e.property === 'password');
    expect(passError).toBeDefined();
  });
});
