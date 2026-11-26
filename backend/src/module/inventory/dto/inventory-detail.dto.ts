import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { StockStatus } from '../enums/stock-status.enum';

export class InventoryDetailDto {
  @ApiProperty({ example: 'd3b07384-d113-4ec5-a581-22920268a046' })
  id!: string;

  @ApiProperty({ example: 'SKU-SONY-WH1000-BLK' })
  sku!: string;

  @ApiPropertyOptional({ example: 'M', nullable: true })
  size!: string | null;

  @ApiPropertyOptional({ example: '#000000', nullable: true })
  color!: string | null;

  @ApiPropertyOptional({ example: 'Oro', nullable: true })
  material?: string | null;

  @ApiPropertyOptional({ example: 'Dorado', nullable: true })
  colorBase?: string | null;

  @ApiPropertyOptional({ example: 'Rojo', nullable: true })
  colorDetail?: string | null;

  @ApiProperty({ example: 50 })
  stock!: number;

  @ApiProperty({ example: 120.5 })
  unitCost!: number;

  @ApiProperty({ example: 10 })
  minStock!: number;

  @ApiProperty({ enum: StockStatus, example: StockStatus.ALTO })
  stockStatus!: StockStatus;
}
