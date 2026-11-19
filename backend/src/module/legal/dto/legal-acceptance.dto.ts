import { ApiProperty } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum LegalDocType {
  TERMS = 'TERMS',
  PRIVACY = 'PRIVACY',
}

export class LegalAcceptanceItemDto {
  @ApiProperty({
    description: 'Tipo de documento legal',
    enum: LegalDocType,
    example: 'TERMS',
  })
  @IsEnum(LegalDocType, {
    message: 'El tipo de documento debe ser TERMS o PRIVACY',
  })
  @IsNotEmpty({ message: 'El tipo de documento es obligatorio' })
  type!: LegalDocType;

  @ApiProperty({
    description: 'Identificador único de la versión aceptada',
    example: 'd3b07384-d113-49cd-a5d6-8c4d5865dec1',
  })
  @IsString({ message: 'El versionId debe ser una cadena de texto' })
  @IsNotEmpty({ message: 'El versionId es obligatorio' })
  versionId!: string;

  @ApiProperty({
    description: 'Confirmación explícita de aceptación',
    example: true,
  })
  @IsBoolean({ message: 'El valor de aceptación debe ser booleano' })
  @IsNotEmpty({ message: 'El valor de aceptación es obligatorio' })
  accepted!: boolean;
}

export class LegalAcceptancesPayloadDto {
  @ApiProperty({
    description: 'Lista de aceptaciones legales obligatorias',
    type: [LegalAcceptanceItemDto],
  })
  @IsArray({ message: 'legalAcceptances debe ser una lista de aceptaciones' })
  @ValidateNested({ each: true })
  @Type(() => LegalAcceptanceItemDto)
  legalAcceptances!: LegalAcceptanceItemDto[];
}
