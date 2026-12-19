import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
export class ForgotEcommercePasswordDto {
  @ApiProperty({ example: 'comprador@ejemplo.com', maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @IsEmail()
  @MaxLength(150)
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email!: string;
}
