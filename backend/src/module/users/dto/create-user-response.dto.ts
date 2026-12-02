import { ApiProperty } from '@nestjs/swagger';
import { Expose, Type } from 'class-transformer';
import { UserResponseDto } from './user-response.dto';

export class CreateUserResponseDto {
  @ApiProperty({ example: 'success' })
  @Expose()
  status!: string;

  @ApiProperty({ example: 'Usuario creado exitosamente' })
  @Expose()
  message!: string;

  @ApiProperty({ type: () => UserResponseDto })
  @Expose()
  @Type(() => UserResponseDto)
  data!: UserResponseDto;

  @ApiProperty({
    example: 'Ab3$kL9!mN2@pQ7#',
    description:
      'Contraseña temporal generada en servidor y entregada una sola vez en la respuesta del alta.',
  })
  @Expose()
  temporaryPassword!: string;
}
