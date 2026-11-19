import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

@Entity('categories')
export class Category {
  @ApiProperty({ example: 1 })
  @PrimaryGeneratedColumn()
  id!: number;

  @ApiProperty({ example: 'Accesorios' })
  @Column({ type: 'varchar', length: 120 })
  nombre!: string;

  @ApiPropertyOptional({
    example: 'Accesorios de moda',
    nullable: true,
  })
  @Column({ type: 'text', nullable: true })
  descripcion!: string | null;
}
