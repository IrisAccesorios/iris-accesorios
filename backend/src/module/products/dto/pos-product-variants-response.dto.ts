import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ProductStatus } from '../enums/product-status.enum';

export class PosVariantDetailDto {
  @ApiProperty({
    description: 'ID de la configuración de variante o detalle de inventario',
  })
  id!: string;

  @ApiProperty({ description: 'ID del detalle de inventario subyacente' })
  inventoryDetailId!: string;

  @ApiProperty({
    example: 'SKU-CAMISA-M-ROJO',
    description: 'SKU único de la variante',
  })
  sku!: string;

  @ApiProperty({ example: 'M', description: 'Talla de la variante' })
  size!: string;

  @ApiProperty({
    example: '#FF0000',
    description: 'Color / código de color de la variante',
  })
  color!: string;

  @ApiProperty({ example: 15, description: 'Existencias físicas disponibles' })
  stock!: number;

  @ApiProperty({ example: 5, description: 'Stock mínimo configurado' })
  minStock!: number;

  @ApiProperty({
    example: 35.0,
    description: 'Precio final de lista (IVA incluido)',
  })
  salePrice!: number;

  @ApiProperty({
    example: 31.5,
    description: 'Precio efectivo aplicando descuentos vigentes (IVA incluido)',
  })
  effectivePrice!: number;

  @ApiProperty({
    example: true,
    description: 'Indica si hay al menos 1 unidad en stock (stock > 0)',
  })
  available!: boolean;
}

export class PosProductVariantsResponseDto {
  @ApiProperty({ description: 'ID único del producto (UUID)' })
  productId!: string;

  @ApiProperty({ example: 'Camisa Polo Manga Corta' })
  commercialName!: string;

  @ApiPropertyOptional({ example: 'Camisa de algodón 100% premium' })
  description!: string | null;

  @ApiProperty({
    example: 35.0,
    description: 'Precio final de venta (IVA incluido)',
  })
  salePrice!: number;

  @ApiProperty({
    example: 31.5,
    description: 'Precio efectivo aplicando descuentos vigentes',
  })
  effectivePrice!: number;

  @ApiProperty({ enum: ProductStatus })
  status!: ProductStatus;

  @ApiProperty({ example: false, description: 'Visibilidad en e-commerce' })
  isPublished!: boolean;

  @ApiProperty({
    example: true,
    description: 'Indica si el producto posee matriz de variantes',
  })
  hasVariants!: boolean;

  @ApiProperty({
    example: 45,
    description: 'Existencias totales agregadas del producto',
  })
  totalStock!: number;

  @ApiProperty({
    type: [PosVariantDetailDto],
    description:
      'Matriz de variantes ordenadas determinísticamente por talla y color',
  })
  variants!: PosVariantDetailDto[];
}
