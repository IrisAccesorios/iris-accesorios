import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdateUserDto } from './update-user.dto';

describe('UpdateUserDto', () => {
  const validRoleId = 'a2b16384-c113-49cd-b5d6-8c4d5865dec1';
  const validationPipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  it('normaliza username, email, firstName, lastName y mantiene phone undefined si se omite', async () => {
    const dto = (await validationPipe.transform(
      {
        firstName: '  Carlos  ',
        lastName: '  Méndez  ',
        username: '  Carlos.Mendez_1  ',
        email: '  CARLOS@EMPRESA.LOCAL  ',
      },
      { type: 'body', metatype: UpdateUserDto },
    )) as UpdateUserDto;

    expect(dto.firstName).toBe('Carlos');
    expect(dto.lastName).toBe('Méndez');
    expect(dto.username).toBe('carlos.mendez_1');
    expect(dto.email).toBe('carlos@empresa.local');
    expect(dto.phone).toBeUndefined();
  });

  it('limpia phone a null cuando se envía "" o null y rechaza null en campos obligatorios', async () => {
    const clearedByEmpty = (await validationPipe.transform(
      { phone: '   ' },
      { type: 'body', metatype: UpdateUserDto },
    )) as UpdateUserDto;
    expect(clearedByEmpty.phone).toBeNull();

    const clearedByNull = (await validationPipe.transform(
      { phone: null },
      { type: 'body', metatype: UpdateUserDto },
    )) as UpdateUserDto;
    expect(clearedByNull.phone).toBeNull();

    for (const field of [
      'firstName',
      'lastName',
      'username',
      'email',
    ] as const) {
      await expect(
        validationPipe.transform(
          { [field]: null },
          { type: 'body', metatype: UpdateUserDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        validationPipe.transform(
          { [field]: '   ' },
          { type: 'body', metatype: UpdateUserDto },
        ),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('rechaza campos sensibles o no permitidos (passwordHash, mustChangePassword, isBlocked, lockedUntil, failedLoginAttempts)', async () => {
    for (const sensitivePayload of [
      { passwordHash: 'hack' },
      { password: 'NewPassword1!' },
      { mustChangePassword: false },
      { isBlocked: false },
      { lockedUntil: null },
      { failedLoginAttempts: 0 },
    ]) {
      await expect(
        validationPipe.transform(sensitivePayload, {
          type: 'body',
          metatype: UpdateUserDto,
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('valida roleIds únicos/no vacíos y rechaza etiquetas UI en modulePermissions', async () => {
    await expect(
      validationPipe.transform(
        { roleIds: [] },
        { type: 'body', metatype: UpdateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        { roleIds: [validRoleId, validRoleId] },
        { type: 'body', metatype: UpdateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        { modulePermissions: ['Dashboard'] },
        { type: 'body', metatype: UpdateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('BE-FIX/EQP01-06: respeta undefined/[], rechaza null explícito y normaliza antes de deduplicar en UpdateUserDto', async () => {
    const omitted = (await validationPipe.transform(
      { firstName: 'Laura' },
      { type: 'body', metatype: UpdateUserDto },
    )) as UpdateUserDto;
    expect(omitted.roleIds).toBeUndefined();
    expect(omitted.modulePermissions).toBeUndefined();

    const revokeAll = (await validationPipe.transform(
      { modulePermissions: [] },
      { type: 'body', metatype: UpdateUserDto },
    )) as UpdateUserDto;
    expect(revokeAll.modulePermissions).toEqual([]);

    const normalized = (await validationPipe.transform(
      { modulePermissions: [' pos ', 'pos', ' sales '] },
      { type: 'body', metatype: UpdateUserDto },
    )) as UpdateUserDto;
    expect(normalized.modulePermissions).toEqual(['pos', 'sales']);

    await expect(
      validationPipe.transform(
        { modulePermissions: null },
        { type: 'body', metatype: UpdateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        { roleIds: ['invalid-uuid'] },
        { type: 'body', metatype: UpdateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
