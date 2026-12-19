import {
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  IsArray,
  ArrayMaxSize,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LegalBlockType } from '../enums/legal-document.enum';
import {
  MAX_BLOCK_TEXT_LENGTH,
  MAX_LIST_ITEMS_COUNT,
  MAX_LIST_ITEM_TEXT_LENGTH,
} from '../constants/legal-document.constants';
import { IsNotHtml } from '../validators/is-not-html.validator';

@ValidatorConstraint({ name: 'isValidLegalBlock', async: false })
export class IsValidLegalBlockConstraint implements ValidatorConstraintInterface {
  validate(_value: any, args: ValidationArguments): boolean {
    const block = args.object as LegalBlockDto;
    if (!block || !block.type) {
      return false;
    }

    if (block.type === LegalBlockType.PARAGRAPH) {
      if (typeof block.text !== 'string' || block.text.trim() === '') {
        return false;
      }
      if (block.items && Array.isArray(block.items) && block.items.length > 0) {
        return false;
      }
      return true;
    }

    if (
      block.type === LegalBlockType.BULLET_LIST ||
      block.type === LegalBlockType.NUMBERED_LIST
    ) {
      if (!Array.isArray(block.items) || block.items.length === 0) {
        return false;
      }
      for (const item of block.items) {
        if (typeof item !== 'string' || item.trim() === '') {
          return false;
        }
      }
      if (
        block.text !== undefined &&
        block.text !== null &&
        block.text.trim() !== ''
      ) {
        return false;
      }
      return true;
    }

    return false;
  }

  defaultMessage(args: ValidationArguments): string {
    const block = args.object as LegalBlockDto;
    if (block?.type === LegalBlockType.PARAGRAPH) {
      return 'Para bloques de tipo PARAGRAPH, text es obligatorio y no debe quedar vacío tras trim(), y items debe omitirse o estar vacío.';
    }
    if (
      block?.type === LegalBlockType.BULLET_LIST ||
      block?.type === LegalBlockType.NUMBERED_LIST
    ) {
      return 'Para bloques de tipo lista (BULLET_LIST / NUMBERED_LIST), items es obligatorio con al menos 1 elemento no vacío y text debe ser omitido o null.';
    }
    return 'La estructura del bloque no cumple con las reglas del tipo de bloque especificado.';
  }
}

export class LegalBlockDto {
  @ApiProperty({
    enum: LegalBlockType,
    description: 'Tipo de bloque de contenido legal',
    example: LegalBlockType.PARAGRAPH,
  })
  @IsEnum(LegalBlockType, {
    message:
      'El tipo de bloque debe ser PARAGRAPH, BULLET_LIST o NUMBERED_LIST',
  })
  @Validate(IsValidLegalBlockConstraint)
  type!: LegalBlockType;

  @ApiPropertyOptional({
    description:
      'Texto del párrafo (requerido para PARAGRAPH, omitido para listas)',
    maxLength: MAX_BLOCK_TEXT_LENGTH,
    example:
      'El uso de este sitio web implica la aceptación plena de estos términos.',
  })
  @IsOptional()
  @IsString({
    message: 'El texto del bloque debe ser una cadena de caracteres',
  })
  @MaxLength(MAX_BLOCK_TEXT_LENGTH, {
    message: `El texto no puede exceder los ${MAX_BLOCK_TEXT_LENGTH} caracteres`,
  })
  @IsNotHtml()
  text?: string | null;

  @ApiPropertyOptional({
    description:
      'Elementos de la lista (requerido para BULLET_LIST y NUMBERED_LIST)',
    maxItems: MAX_LIST_ITEMS_COUNT,
    example: ['Requisito de mayoría de edad', 'Uso no comercial'],
    type: [String],
  })
  @IsOptional()
  @IsArray({ message: 'Los elementos deben ser un arreglo de cadenas' })
  @ArrayMaxSize(MAX_LIST_ITEMS_COUNT, {
    message: `La lista no puede contener más de ${MAX_LIST_ITEMS_COUNT} elementos`,
  })
  @IsString({
    each: true,
    message: 'Cada elemento de la lista debe ser una cadena',
  })
  @MaxLength(MAX_LIST_ITEM_TEXT_LENGTH, {
    each: true,
    message: `Cada elemento de la lista no puede exceder los ${MAX_LIST_ITEM_TEXT_LENGTH} caracteres`,
  })
  @IsNotHtml({ each: true })
  items?: string[];
}
