import {
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { PosItemType } from '../enums/pos-item-type.enum';

@ValidatorConstraint({ name: 'isPolymorphicPosLineItem', async: false })
export class IsPolymorphicPosLineItemConstraint implements ValidatorConstraintInterface {
  validate(value: any, args: ValidationArguments): boolean {
    const object = args.object as any;
    if (!object || !object.itemType) return false;

    if (object.itemType === PosItemType.PRODUCT) {
      if (!object.productId) return false;
      if (object.serviceId !== undefined && object.serviceId !== null)
        return false;
      if (
        object.notes !== undefined &&
        object.notes !== null &&
        object.notes !== ''
      )
        return false;
      if (object.unitPrice !== undefined && object.unitPrice !== null)
        return false;
    } else if (object.itemType === PosItemType.SERVICE) {
      if (!object.serviceId) return false;
      if (object.productId !== undefined && object.productId !== null)
        return false;
      if (object.variantId !== undefined && object.variantId !== null)
        return false;
      if (
        object.unitPrice === undefined ||
        object.unitPrice === null ||
        typeof object.unitPrice !== 'number' ||
        isNaN(object.unitPrice) ||
        object.unitPrice <= 0
      ) {
        return false;
      }
      const parts = object.unitPrice.toString().split('.');
      if (parts[1] && parts[1].length > 2) return false;
    }
    return true;
  }

  defaultMessage(args: ValidationArguments): string {
    const object = args.object as any;
    if (object && object.itemType === PosItemType.PRODUCT) {
      if (object.unitPrice !== undefined && object.unitPrice !== null) {
        return 'Línea de tipo PRODUCT no permite unitPrice manual; se obtiene del catálogo';
      }
      return 'Línea de tipo PRODUCT exige productId y prohíbe serviceId, notes o unitPrice';
    }
    if (object && object.itemType === PosItemType.SERVICE) {
      if (
        object.unitPrice === undefined ||
        object.unitPrice === null ||
        typeof object.unitPrice !== 'number' ||
        isNaN(object.unitPrice) ||
        object.unitPrice <= 0
      ) {
        return 'Línea de tipo SERVICE exige un unitPrice numérico mayor a 0';
      }
      const parts = object.unitPrice.toString().split('.');
      if (parts[1] && parts[1].length > 2) {
        return 'Línea de tipo SERVICE exige un unitPrice con un máximo de 2 decimales';
      }
      return 'Línea de tipo SERVICE exige serviceId y unitPrice, y prohíbe productId o variantId';
    }
    return 'Línea de venta con combinación de campos polimórficos inválida';
  }
}
