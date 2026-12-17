import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { ForgotEcommercePasswordDto } from './forgot-ecommerce-password.dto';
export class VerifyEcommerceResetCodeDto extends ForgotEcommercePasswordDto {
  @ApiProperty({
    description: 'Código recibido por email (seis dígitos)',
    example: '000001',
    writeOnly: true,
  })
  @IsString()
  @Matches(/^[0-9]{6}$/, {
    message: 'El código debe contener exactamente seis dígitos',
  })
  code!: string;
}
