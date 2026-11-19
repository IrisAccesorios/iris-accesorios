import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';

export const HTML_TAG_REGEX = /<\/?[a-z][\s\S]*>/i;

@ValidatorConstraint({ name: 'isNotHtml', async: false })
export class IsNotHtmlConstraint implements ValidatorConstraintInterface {
  validate(value: any, _args: ValidationArguments): boolean {
    if (value === null || value === undefined) {
      return true;
    }

    if (typeof value !== 'string') {
      return false;
    }

    return !HTML_TAG_REGEX.test(value);
  }

  defaultMessage(_args: ValidationArguments): string {
    return '$property no debe contener etiquetas HTML. Debe utilizarse la estructura JSON definida';
  }
}

export function IsNotHtml(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsNotHtmlConstraint,
    });
  };
}
