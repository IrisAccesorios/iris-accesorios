import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';

@ValidatorConstraint({ name: 'isValidSectionOrder', async: false })
export class IsValidSectionOrderConstraint
  implements ValidatorConstraintInterface
{
  validate(sections: any, _args: ValidationArguments): boolean {
    if (!Array.isArray(sections) || sections.length === 0) {
      return false;
    }

    const orders: number[] = [];
    for (const section of sections) {
      const order = Number(section?.order);
      if (isNaN(order) || !Number.isInteger(order) || order < 1) {
        return false;
      }
      orders.push(order);
    }

    const uniqueOrders = new Set(orders);
    if (uniqueOrders.size !== sections.length) {
      return false;
    }

    const sorted = [...orders].sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i] !== i + 1) {
        return false;
      }
    }

    return true;
  }

  defaultMessage(_args: ValidationArguments): string {
    return 'Los valores de order en las secciones deben ser únicos y formar una secuencia continua válida 1..N sin saltos ni duplicados.';
  }
}

export function IsValidSectionOrder(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsValidSectionOrderConstraint,
    });
  };
}
