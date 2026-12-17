import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';

@ValidatorConstraint({ name: 'isValidBannerLink', async: false })
export class IsValidBannerLinkConstraint implements ValidatorConstraintInterface {
  validate(value: any, _args: ValidationArguments): boolean {
    if (value === null || value === undefined) {
      return true;
    }
    if (typeof value !== 'string') {
      return false;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return true;
    }

    if (trimmed.length > 2048) {
      return false;
    }

    const hasControlChars = [...trimmed].some((ch) => {
      const code = ch.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    });
    if (trimmed.includes('..') || trimmed.includes('\\') || hasControlChars) {
      return false;
    }

    const lower = trimmed.toLowerCase();

    if (
      lower.startsWith('javascript:') ||
      lower.startsWith('data:') ||
      lower.startsWith('vbscript:') ||
      lower.startsWith('http://')
    ) {
      return false;
    }

    if (trimmed.startsWith('/')) {
      if (trimmed.startsWith('//')) {
        return false;
      }
      const safeRelativeRegex = /^\/[a-zA-Z0-9_\-\/~.%?&=#+@]*$/;
      return safeRelativeRegex.test(trimmed);
    }

    if (lower.startsWith('https://')) {
      try {
        const parsed = new URL(trimmed);
        return (
          parsed.protocol === 'https:' &&
          Boolean(parsed.hostname) &&
          !parsed.hostname.includes('..')
        );
      } catch {
        return false;
      }
    }

    return false;
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'El link debe ser una ruta relativa interna segura (ej. /promociones/verano) o una URL absoluta HTTPS segura (https://...). Protocolos http://, javascript: o secuencias traversal están prohibidos.';
  }
}

export function IsValidBannerLink(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsValidBannerLinkConstraint,
    });
  };
}
