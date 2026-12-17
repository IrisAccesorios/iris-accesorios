import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Product } from '../entities/product.entity';
import { ProductStatus } from '../enums/product-status.enum';

export class PosCategoryResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  nombre!: string;
}

export class PosVariantItemResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty()
  size!: string;

  @ApiProperty()
  color!: string;

  @ApiProperty()
  stock!: number;

  @ApiProperty()
  minStock!: number;
}

export class PosProductResponseDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional()
  sku!: string | null;

  @ApiProperty()
  commercialName!: string;

  @ApiPropertyOptional()
  description!: string | null;

  @ApiProperty({ description: 'Precio final de venta con IVA incluido' })
  salePrice!: number;

  @ApiProperty({
    description: 'Precio efectivo aplicando descuentos vigentes (IVA incluido)',
  })
  effectivePrice!: number;

  @ApiProperty({ enum: ProductStatus })
  status!: ProductStatus;

  @ApiProperty({
    description: 'Indica si el producto está publicado en e-commerce',
  })
  isPublished!: boolean;

  @ApiPropertyOptional()
  imageUrl!: string | null;

  @ApiPropertyOptional({ type: PosCategoryResponseDto })
  category!: PosCategoryResponseDto | null;

  @ApiProperty({ description: 'Stock total disponible en tienda' })
  stock!: number;

  @ApiProperty({ description: 'Indica si tiene variantes registradas' })
  hasVariants!: boolean;

  @ApiProperty({ type: [PosVariantItemResponseDto] })
  variants!: PosVariantItemResponseDto[];

  @ApiProperty()
  createdAt!: Date;

  static fromEntity(
    product: Product,
    effectivePrice?: number,
    netStockMap?: Map<string, number>,
  ): PosProductResponseDto {
    const dto = new PosProductResponseDto();
    dto.id = product.id;
    dto.commercialName = product.commercialName;
    dto.description = product.description ?? null;
    dto.salePrice = Number(product.salePrice);
    dto.effectivePrice =
      effectivePrice !== undefined ? effectivePrice : Number(product.salePrice);
    dto.status = product.status;
    dto.isPublished = product.isPublished ?? false;
    dto.createdAt = product.createdAt;

    // Main image url (from product images or inventory mainImageUrl)
    const firstImage =
      product.images && product.images.length > 0
        ? product.images[0].imageUrl
        : null;
    dto.imageUrl = firstImage || product.inventory?.mainImageUrl || null;

    // Category
    if (product.inventory?.category) {
      const cat = product.inventory.category as any;
      dto.category = {
        id: cat.id,
        nombre: cat.nombre ?? cat.name ?? '',
      };
    } else {
      dto.category = null;
    }

    // Variants and stock calculation
    const details = product.inventory?.details || [];
    const variantConfigs = product.variantConfigs || [];

    if (variantConfigs.length > 0) {
      dto.hasVariants = true;
      dto.variants = variantConfigs.map((vc) => {
        const detail = vc.inventoryDetail;
        const rawStock = detail ? Number(detail.stock) : 0;
        const stock =
          detail &&
          netStockMap &&
          (netStockMap.has(detail.id) || netStockMap.has(vc.id))
            ? (netStockMap.get(detail.id) ?? netStockMap.get(vc.id) ?? rawStock)
            : rawStock;
        return {
          id: vc.id,
          sku: detail?.sku ?? '',
          size: detail?.size ?? '',
          color: detail?.color ?? '',
          stock,
          minStock: vc.minStock !== undefined ? Number(vc.minStock) : 0,
        };
      });

      // Stock is sum of variants or inventory stock
      dto.stock = dto.variants.reduce((sum, v) => sum + v.stock, 0);

      // Top-level SKU is the SKU of the first variant if available
      dto.sku =
        dto.variants.length > 0 && dto.variants[0].sku
          ? dto.variants[0].sku
          : null;
    } else if (details.length > 0) {
      dto.hasVariants = true;
      dto.variants = details.map((d) => {
        const rawStock = Number(d.stock);
        const stock =
          netStockMap && netStockMap.has(d.id)
            ? (netStockMap.get(d.id) ?? rawStock)
            : rawStock;
        return {
          id: d.id,
          sku: d.sku,
          size: d.size ?? '',
          color: d.color ?? '',
          stock,
          minStock: Number(d.minStock),
        };
      });
      dto.stock = dto.variants.reduce((sum, v) => sum + v.stock, 0);
      dto.sku = details[0].sku ?? null;
    } else {
      dto.hasVariants = false;
      dto.variants = [];
      const rawStock = product.inventory
        ? Number(product.inventory.stock ?? 0)
        : 0;
      dto.stock =
        product.inventory &&
        netStockMap &&
        netStockMap.has(product.inventory.id)
          ? (netStockMap.get(product.inventory.id) ?? rawStock)
          : rawStock;
      dto.sku = null;
    }

    return dto;
  }
}
