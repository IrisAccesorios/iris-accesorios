import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export enum ReconciliationAction {
  RETRY_GATEWAY = 'RETRY_GATEWAY',
  MANUAL_REFUND = 'MANUAL_REFUND',
  MARK_FAILED = 'MARK_FAILED',
}

export class ReconcilePaymentDto {
  @ApiProperty({
    description: 'Acción operativa de conciliación a ejecutar',
    enum: ReconciliationAction,
    example: ReconciliationAction.MANUAL_REFUND,
  })
  @IsNotEmpty()
  @IsEnum(ReconciliationAction)
  action!: ReconciliationAction;

  @ApiPropertyOptional({
    description:
      'Referencia bancaria o de pasarela externa comprobada por soporte',
    example: 'BANK-REF-987654321',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  manualReference?: string;

  @ApiPropertyOptional({
    description: 'Notas técnicas del operador de soporte',
    example:
      'Reembolso procesado manualmente mediante transferencia ACH interbancaria',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
