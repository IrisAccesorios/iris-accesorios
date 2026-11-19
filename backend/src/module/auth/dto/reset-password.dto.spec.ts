import 'reflect-metadata';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ResetPasswordDto } from './reset-password.dto';

describe('ResetPasswordDto', () => {
  it('debe validar exitosamente cuando el token y la nueva contraseña cumplen los requisitos', async () => {
    const plain = {
      token: 'a'.repeat(32),
      newPassword: 'Password123!',
    };

    const dto = plainToInstance(ResetPasswordDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBe(0);
  });

  it('debe recortar espacios en blanco (trim) en el token', async () => {
    const rawToken = '  ' + 'b'.repeat(32) + '  ';
    const plain = {
      token: rawToken,
      newPassword: 'SecurePassword123#',
    };

    const dto = plainToInstance(ResetPasswordDto, plain);
    expect(dto.token).toBe('b'.repeat(32));

    const errors = await validate(dto);
    expect(errors.length).toBe(0);
  });

  it('debe fallar si el token tiene menos de 32 caracteres', async () => {
    const plain = {
      token: 'short-token-less-than-32-chars',
      newPassword: 'ValidPassword123!',
    };

    const dto = plainToInstance(ResetPasswordDto, plain);
    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
    const tokenError = errors.find((e) => e.property === 'token');
    expect(tokenError).toBeDefined();
    expect(tokenError?.constraints?.minLength).toBe(
      'El token de recuperación debe tener un formato válido',
    );
  });

  it('debe fallar si el token está vacío', async () => {
    const plain = {
      token: '',
      newPassword: 'ValidPassword123!',
    };

    const dto = plainToInstance(ResetPasswordDto, plain);
    const errors = await validate(dto);

    const tokenError = errors.find((e) => e.property === 'token');
    expect(tokenError).toBeDefined();
    expect(tokenError?.constraints?.isNotEmpty).toBe('El token es requerido');
  });

  it('debe fallar si la contraseña tiene menos de 8 caracteres e indicar mensaje correcto', async () => {
    const plain = {
      token: 'c'.repeat(32),
      newPassword: 'Ab1!',
    };

    const dto = plainToInstance(ResetPasswordDto, plain);
    const errors = await validate(dto);

    const passwordError = errors.find((e) => e.property === 'newPassword');
    expect(passwordError).toBeDefined();
    expect(passwordError?.constraints?.minLength).toBe(
      'La nueva contraseña debe tener al menos 8 caracteres',
    );
  });

  it('debe fallar si la contraseña no cumple la política de complejidad (mayúscula, minúscula, número, carácter especial)', async () => {
    const plainNoSpecial = {
      token: 'd'.repeat(32),
      newPassword: 'Password1234',
    };

    const dto = plainToInstance(ResetPasswordDto, plainNoSpecial);
    const errors = await validate(dto);

    const passwordError = errors.find((e) => e.property === 'newPassword');
    expect(passwordError).toBeDefined();
    expect(passwordError?.constraints?.matches).toBe(
      'La nueva contraseña debe incluir al menos una letra mayúscula, una letra minúscula, un número y un carácter especial',
    );
  });
});
