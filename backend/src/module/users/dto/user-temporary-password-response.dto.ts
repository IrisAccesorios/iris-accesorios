import { ApiProperty } from '@nestjs/swagger';
import { Expose, Type } from 'class-transformer';
import { UserResponseDto } from './user-response.dto';

export class UserTemporaryPasswordResponseDto {
  @ApiProperty({ example: 'success' })
  @Expose()
  status!: string;

  @ApiProperty({
    example: 'Contraseña temporal generada exitosamente',
  })
  @Expose()
  message!: string;

  @ApiProperty({ type: () => UserResponseDto })
  @Expose()
  @Type(() => UserResponseDto)
  data!: UserResponseDto;

  @ApiProperty({
    example: 'Ab3$kL9!mN2@pQ7#',
    description:
      'Contraseña temporal generada en servidor y entregada una sola vez.',
  })
  @Expose()
  temporaryPassword!: string;
}

export class UserUnlockResponseDto {
  @ApiProperty({ example: 'success' })
  @Expose()
  status!: string;

  @ApiProperty({ example: 'Usuario desbloqueado exitosamente' })
  @Expose()
  message!: string;

  @ApiProperty({ type: () => UserResponseDto })
  @Expose()
  @Type(() => UserResponseDto)
  data!: UserResponseDto;
}
