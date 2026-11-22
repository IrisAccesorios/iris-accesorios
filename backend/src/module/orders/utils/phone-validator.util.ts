import { BadRequestException } from '@nestjs/common';
import { OrderErrorCode } from '../enums/order-error-code.enum';

export const SALVADORAN_PHONE_REGEX =
  /^(?:(\+503[1-9]\d{7})|([1-9]\d{3} \d{4})|([1-9]\d{7}))$/;

export function validateAndNormalizeContactPhone(phone: unknown): string {
  if (typeof phone !== 'string' || !SALVADORAN_PHONE_REGEX.test(phone)) {
    throw new BadRequestException({
      code: OrderErrorCode.INVALID_CONTACT_PHONE,
      message:
        'El número de teléfono de contacto no es válido. Debe ser un número de El Salvador de 8 dígitos locales (ej: 71234567, 7123 4567 o +50371234567).',
      details: { field: 'contact.phone' },
    });
  }

  let canonical: string;
  if (phone.startsWith('+503')) {
    canonical = phone;
  } else if (phone.includes(' ')) {
    canonical = `+503${phone.replace(' ', '')}`;
  } else {
    canonical = `+503${phone}`;
  }

  if (!/^\+503[1-9]\d{7}$/.test(canonical)) {
    throw new BadRequestException({
      code: OrderErrorCode.INVALID_CONTACT_PHONE,
      message:
        'El número telefónico normalizado no cumple con el formato requerido.',
      details: { field: 'contact.phone' },
    });
  }

  return canonical;
}
