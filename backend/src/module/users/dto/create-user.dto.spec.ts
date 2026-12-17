import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateUserDto } from './create-user.dto';

describe('CreateUserDto', () => {
  const validRoleId = 'a2b16384-c113-49cd-b5d6-8c4d5865dec1';
  const secondRoleId = 'b3b16384-c113-49cd-b5d6-8c4d5865dec2';
  const validationPipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const buildValidPayload = (overrides: Record<string, any> = {}) => ({
    firstName: '  Ana  ',
    lastName: '  Gutiérrez  ',
    username: '  Ana_Gtz.01  ',
    email: '  ANA.GUTIERREZ@EMPRESA.LOCAL  ',
    roleIds: [validRoleId],
    ...overrides,
  });

  it('normaliza firstName, lastName, username, email y phone opcional/vacío a null', async () => {
    const omittedPhone = (await validationPipe.transform(buildValidPayload(), {
      type: 'body',
      metatype: CreateUserDto,
    })) as CreateUserDto;

    expect(omittedPhone.firstName).toBe('Ana');
    expect(omittedPhone.lastName).toBe('Gutiérrez');
    expect(omittedPhone.username).toBe('ana_gtz.01');
    expect(omittedPhone.email).toBe('ana.gutierrez@empresa.local');
    expect(omittedPhone.phone).toBeNull();

    const emptyPhone = (await validationPipe.transform(
      buildValidPayload({ phone: '   ' }),
      { type: 'body', metatype: CreateUserDto },
    )) as CreateUserDto;
    expect(emptyPhone.phone).toBeNull();

    const validPhone = (await validationPipe.transform(
      buildValidPayload({ phone: '  +503 7123-4567  ' }),
      { type: 'body', metatype: CreateUserDto },
    )) as CreateUserDto;
    expect(validPhone.phone).toBe('+503 7123-4567');
  });

  it('rechaza firstName y lastName vacíos tras trim o mayores a 100 caracteres', async () => {
    for (const field of ['firstName', 'lastName'] as const) {
      await expect(
        validationPipe.transform(buildValidPayload({ [field]: '   ' }), {
          type: 'body',
          metatype: CreateUserDto,
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        validationPipe.transform(
          buildValidPayload({ [field]: 'a'.repeat(101) }),
          { type: 'body', metatype: CreateUserDto },
        ),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('rechaza email inválido, vacío o mayor a 150 caracteres', async () => {
    const invalidEmails = [
      '   ',
      'no-es-correo',
      `${'a'.repeat(140)}@empresa.com`,
    ];
    for (const email of invalidEmails) {
      await expect(
        validationPipe.transform(buildValidPayload({ email }), {
          type: 'body',
          metatype: CreateUserDto,
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('rechaza username vacío, con patrón inválido, menor a 3 o mayor a 50 caracteres', async () => {
    const invalidUsernames = [
      '   ',
      'ab',
      'a'.repeat(51),
      'ana@gtz',
      'ana gtz',
    ];
    for (const username of invalidUsernames) {
      await expect(
        validationPipe.transform(buildValidPayload({ username }), {
          type: 'body',
          metatype: CreateUserDto,
        }),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('rechaza phone inválido o mayor a 25 caracteres', async () => {
    await expect(
      validationPipe.transform(
        buildValidPayload({ phone: '+503 7123-4567-8901-234567' }),
        { type: 'body', metatype: CreateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(buildValidPayload({ phone: 'abc-telefono' }), {
        type: 'body',
        metatype: CreateUserDto,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('valida roleIds como arreglo no vacío de UUID v4 únicos', async () => {
    await expect(
      validationPipe.transform(buildValidPayload({ roleIds: [] }), {
        type: 'body',
        metatype: CreateUserDto,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(buildValidPayload({ roleIds: ['not-a-uuid'] }), {
        type: 'body',
        metatype: CreateUserDto,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        buildValidPayload({ roleIds: [validRoleId, validRoleId] }),
        { type: 'body', metatype: CreateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const multiRoles = (await validationPipe.transform(
      buildValidPayload({ roleIds: [validRoleId, secondRoleId] }),
      { type: 'body', metatype: CreateUserDto },
    )) as CreateUserDto;
    expect(multiRoles.roleIds).toEqual([validRoleId, secondRoleId]);
  });

  it('acepta modulePermissions omitido, [] o códigos canónicos y rechaza etiquetas UI', async () => {
    for (const modulePermissions of [
      undefined,
      [],
      ['dashboard'],
      ['dashboard', 'pos'],
    ]) {
      const payload = buildValidPayload(
        modulePermissions === undefined ? {} : { modulePermissions },
      );
      const dto = plainToInstance(CreateUserDto, payload);
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    }

    for (const invalidModules of [
      ['Dashboard'],
      ['Ventas (POS)'],
      ['usuarios'],
    ]) {
      await expect(
        validationPipe.transform(
          buildValidPayload({ modulePermissions: invalidModules }),
          { type: 'body', metatype: CreateUserDto },
        ),
      ).rejects.toThrow(BadRequestException);
    }
  });

  it('rechaza campos desconocidos con forbidNonWhitelisted', async () => {
    await expect(
      validationPipe.transform(
        buildValidPayload({ passwordHash: 'hacker', isAdmin: true }),
        { type: 'body', metatype: CreateUserDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('BE-FIX/EQP01-06: rechaza modulePermissions null, normaliza espacios antes de deduplicar y alinea AssignRolesDto', async () => {
    await expect(
      validationPipe.transform(buildValidPayload({ modulePermissions: null }), {
        type: 'body',
        metatype: CreateUserDto,
      }),
    ).rejects.toThrow(BadRequestException);

    const normalizedCreate = (await validationPipe.transform(
      buildValidPayload({
        modulePermissions: [' dashboard ', 'dashboard', ' orders '],
      }),
      { type: 'body', metatype: CreateUserDto },
    )) as CreateUserDto;
    expect(normalizedCreate.modulePermissions).toEqual(['dashboard', 'orders']);

    const { AssignRolesDto } = require('./assign-roles.dto');
    await expect(
      validationPipe.transform(
        { roleIds: [] },
        { type: 'body', metatype: AssignRolesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        { roleIds: ['not-a-uuid'] },
        { type: 'body', metatype: AssignRolesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      validationPipe.transform(
        { roleIds: [validRoleId, validRoleId] },
        { type: 'body', metatype: AssignRolesDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const validAssign = await validationPipe.transform(
      { roleIds: [validRoleId, secondRoleId] },
      { type: 'body', metatype: AssignRolesDto },
    );
    expect(validAssign.roleIds).toEqual([validRoleId, secondRoleId]);
  });
});
