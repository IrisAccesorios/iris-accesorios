import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';

@ValidatorConstraint({ name: 'isValidReorderSequence', async: false })
export class IsValidReorderSequenceConstraint
  implements ValidatorConstraintInterface
{
  validate(items: any, _args: ValidationArguments): boolean {
    if (!Array.isArray(items) || items.length === 0) {
      return false;
    }

    if (items.length > 3) {
      return false;
    }

    const ids = items.map((item) => item?.id).filter(Boolean);
    const uniqueIds = new Set(ids);
    if (uniqueIds.size !== items.length) {
      return false;
    }

    const positions: number[] = items
      .map((item) => Number(item?.position))
      .filter((pos) => !isNaN(pos) && Number.isInteger(pos));

    if (positions.length !== items.length) {
      return false;
    }

    const sorted = [...positions].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i] !== i + 1) {
        return false;
      }
    }

    return true;
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'Los items de reordenamiento deben tener IDs únicos y sus posiciones deben formar una secuencia estrictamente continua 1..N sin duplicados ni saltos (ej: [1, 2] para 2 items, [1, 2, 3] para 3 items).';
  }
}

export function IsValidReorderSequence(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsValidReorderSequenceConstraint,
    });
  };
}
