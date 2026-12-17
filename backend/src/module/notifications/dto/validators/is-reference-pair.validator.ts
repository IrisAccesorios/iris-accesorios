import {
  registerDecorator,
  ValidationOptions,
  ValidationArguments,
} from 'class-validator';

export function IsReferencePair(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isReferencePair',
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      validator: {
        validate(value: any, args: ValidationArguments) {
          const obj = args.object as any;
          const refId = obj.referenceId;
          const refType = obj.referenceType;
          const hasId =
            refId !== undefined &&
            refId !== null &&
            String(refId).trim() !== '';
          const hasType =
            refType !== undefined &&
            refType !== null &&
            String(refType).trim() !== '';
          return (hasId && hasType) || (!hasId && !hasType);
        },
        defaultMessage() {
          return 'referenceId and referenceType must be both provided or both omitted';
        },
      },
    });
  };
}
