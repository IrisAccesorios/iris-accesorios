import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PublicProductResponseDto,
  PublicProductVariantResponseDto,
} from '../../products/dto/public-product-response.dto';

/**
 * BE-FIX-FAV-10: Resumen comercial de producto para favoritos con whitelist estricta.
 *
 * Principio de mínima exposición de datos:
 * - Un favorito no revela costos, proveedores ni datos internos de administración.
 * - Whitelist explícita: nombre, slug, imagen, precio, disponibilidad, tags, categoría limpia y variantes.
 * - Excluye expresamente: costo de compra (unitCost, cost), proveedores (supplier, purchase),
 *   metadatos de auditoría (createdById, updatedById, deletedAt, pauseReason) y relaciones ORM crudas.
 */
export class FavoriteProductSummaryDto extends PublicProductResponseDto {
  @ApiPropertyOptional({
    example: 'camisa-deportiva',
    description: 'Slug URL-friendly del producto para navegación e-commerce',
  })
  slug!: string;

  @ApiPropertyOptional({
    example: 'Camisa deportiva',
    description: 'Nombre comercial del producto (alias de commercialName)',
  })
  name!: string;

  @ApiPropertyOptional({
    example: 'Calzado',
    description: 'Nombre de la categoría principal asociada',
    nullable: true,
  })
  categoryName?: string | null;

  /**
   * Genera un slug seguro y URL-friendly a partir del nombre o texto comercial.
   */
  static generateSlug(text: string): string {
    if (!text) return '';
    return text
      .toString()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-');
  }

  /**
   * Serializa de forma explícita el producto asegurando que sólo pasen atributos
   * de la whitelist autorizada, purgando relaciones completas y datos privados.
   */
  static fromPublicDto(
    publicDto: any,
    isDeactivated = false,
  ): FavoriteProductSummaryDto {
    const summary = new FavoriteProductSummaryDto();

    // 1. Identificación y Nombres (Whitelist)
    summary.id = publicDto.id;
    summary.commercialName =
      publicDto.commercialName ?? publicDto.name ?? '';
    summary.name = publicDto.name ?? summary.commercialName;
    summary.slug =
      publicDto.slug ||
      FavoriteProductSummaryDto.generateSlug(summary.commercialName);
    summary.description = publicDto.description ?? null;
    summary.brand = publicDto.brand ?? null;
    summary.gender = publicDto.gender ?? null;

    // 2. Categoría Sanitizada (Nested DTO sin relaciones de ORM)
    const sourceCategory =
      publicDto.category ?? publicDto.inventory?.category ?? null;
    if (sourceCategory) {
      const catName =
        sourceCategory.name ?? publicDto.categoryName ?? '';
      summary.category = {
        id: sourceCategory.id,
        name: catName,
        slug:
          sourceCategory.slug ||
          FavoriteProductSummaryDto.generateSlug(catName),
      } as any;
      summary.categoryName = catName;
    } else {
      summary.category = null;
      summary.categoryName = publicDto.categoryName ?? null;
    }

    // 3. Precios y Descuentos
    summary.salePrice =
      publicDto.salePrice !== undefined && publicDto.salePrice !== null
        ? String(publicDto.salePrice)
        : '0.00';
    summary.effectivePrice =
      publicDto.effectivePrice !== undefined &&
      publicDto.effectivePrice !== null
        ? String(publicDto.effectivePrice)
        : summary.salePrice;
    summary.finalPrice =
      publicDto.finalPrice !== undefined && publicDto.finalPrice !== null
        ? String(publicDto.finalPrice)
        : summary.effectivePrice;

    const isDiscountObj =
      publicDto.discount && typeof publicDto.discount === 'object';
    if (isDiscountObj) {
      summary.discount = {
        percentage: Number((publicDto.discount as any).percentage ?? 0),
        isActive: Boolean((publicDto.discount as any).isActive),
      } as any;
    } else {
      summary.discount = publicDto.discount ?? null;
    }
    summary.hasDiscount =
      publicDto.hasDiscount ??
      Boolean(isDiscountObj && (publicDto.discount as any).isActive);
    summary.discountStartsAt = publicDto.discountStartsAt
      ? new Date(publicDto.discountStartsAt).toISOString()
      : null;
    summary.discountEndsAt = publicDto.discountEndsAt
      ? new Date(publicDto.discountEndsAt).toISOString()
      : null;

    // 4. Imágenes públicas
    const imagesArray = Array.isArray(publicDto.images)
      ? publicDto.images.map((img: any) =>
          typeof img === 'string' ? img : img?.imageUrl || img?.url || '',
        )
      : [];
    summary.images = imagesArray;
    summary.primaryImage =
      publicDto.primaryImage ??
      (imagesArray.length ? imagesArray[0] : null);
    summary.imageUrl =
      publicDto.imageUrl ??
      summary.primaryImage ??
      (imagesArray.length ? imagesArray[0] : null);

    // 5. Disponibilidad y Stock (BE-FIX-FAV-03 & BE-FIX-FAV-08 & BE-FIX-FAV-09)
    summary.availability = publicDto.availability ?? 'OUT_OF_STOCK';
    (summary as any).availabilityStatus = summary.availability;
    summary.inStock = Boolean(publicDto.inStock);
    summary.stockTotal =
      typeof publicDto.stockTotal === 'number' ? publicDto.stockTotal : 0;
    summary.availableSizes = Array.isArray(publicDto.availableSizes)
      ? [...publicDto.availableSizes]
      : [];
    summary.isPublished = Boolean(publicDto.isPublished);
    summary.publishedAt = publicDto.publishedAt
      ? new Date(publicDto.publishedAt).toISOString()
      : null;
    summary.isDeactivated = isDeactivated || Boolean(publicDto.isDeactivated);
    summary.selectedBranchId = publicDto.selectedBranchId ?? null;
    summary.availableInOtherBranches = Boolean(
      publicDto.availableInOtherBranches,
    );
    summary.tags = Array.isArray(publicDto.tags)
      ? publicDto.tags.map((t: any) =>
          typeof t === 'string' ? t : t?.name || '',
        )
      : [];

    // 6. Variantes Sanitizadas (Nested DTO explícito sin datos de proveedores ni costos)
    const rawVariants = Array.isArray(publicDto.variants)
      ? publicDto.variants
      : Array.isArray(publicDto.variantConfigs)
        ? publicDto.variantConfigs.map((vc: any) => ({
            id: vc.id,
            sku: vc.inventoryDetail?.sku ?? vc.sku ?? null,
            size: vc.inventoryDetail?.size ?? vc.size ?? null,
            color: vc.inventoryDetail?.color ?? vc.color ?? null,
            stock: Number(vc.inventoryDetail?.stock ?? vc.stock ?? 0),
            stockStatus:
              Number(vc.inventoryDetail?.stock ?? vc.stock ?? 0) > 0
                ? 'IN_STOCK'
                : 'OUT_OF_STOCK',
            branchId: vc.inventoryDetail?.branchId ?? vc.branchId ?? null,
            availableInOtherBranches: Boolean(vc.availableInOtherBranches),
          }))
        : [];

    summary.variants = rawVariants.map((v: any) => {
      const variantDto = new PublicProductVariantResponseDto();
      variantDto.id = v.id;
      variantDto.sku = v.sku ?? null;
      variantDto.size = v.size ?? null;
      variantDto.color = v.color ?? null;
      variantDto.stock = typeof v.stock === 'number' ? v.stock : 0;
      variantDto.stockStatus =
        v.stockStatus ?? (v.stock > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK');
      variantDto.branchId = v.branchId ?? null;
      variantDto.availableInOtherBranches = Boolean(
        v.availableInOtherBranches,
      );
      return variantDto;
    });

    return summary;
  }
}

export class FavoriteResponseDto {
  @ApiProperty({
    example: 'c9f8a7b6-e5d4-4000-a000-ef1234567890',
    description: 'Identificador único UUID de la relación de favorito',
  })
  favoriteId!: string;

  @ApiProperty({
    example: '2026-08-25T20:00:00.000Z',
    description: 'Fecha y hora en que se agregó a favoritos (formato ISO 8601)',
  })
  createdAt!: string;

  @ApiProperty({
    type: FavoriteProductSummaryDto,
    description:
      'Resumen comercial del producto compatible con la tarjeta de e-commerce Frontend',
  })
  product!: FavoriteProductSummaryDto;

  /**
   * Serializa explícitamente una relación de favorito garantizando que únicamente
   * se expongan favoriteId, createdAt y el product summary sanitizado, protegiendo
   * la entidad customer y evitando fuga de datos de usuarios o administradores.
   */
  static fromEntity(
    favorite: { id: string; createdAt: Date | string },
    productSummary: FavoriteProductSummaryDto,
  ): FavoriteResponseDto {
    const dto = new FavoriteResponseDto();
    dto.favoriteId = favorite.id;
    dto.createdAt =
      favorite.createdAt instanceof Date
        ? favorite.createdAt.toISOString()
        : new Date(favorite.createdAt).toISOString();
    dto.product = productSummary;
    return dto;
  }
}

export class PaginatedFavoritesResponseDto {
  @ApiProperty({
    type: [FavoriteResponseDto],
    description: 'Listado de elementos de favoritos en la página actual',
  })
  items!: FavoriteResponseDto[];

  @ApiProperty({
    example: 15,
    description: 'Total de productos guardados en favoritos por el cliente',
  })
  total!: number;

  @ApiPropertyOptional({
    example: 1,
    description:
      'Número de página actual en paginación offset (DEPRECADO: preferir cursor keyset)',
    deprecated: true,
  })
  page?: number;

  @ApiProperty({
    example: 10,
    description: 'Cantidad de registros solicitados por página',
  })
  limit!: number;

  @ApiPropertyOptional({
    example: 2,
    description:
      'Total de páginas disponibles según el límite (DEPRECADO: preferir hasNext y nextCursor)',
    deprecated: true,
  })
  totalPages?: number;

  @ApiProperty({
    example: true,
    description:
      'Indica si existen más elementos disponibles en la siguiente página',
  })
  hasNext!: boolean;

  @ApiPropertyOptional({
    example:
      'eyJjcmVhdGVkQXQiOiIyMDI2LTA4LTI1VDIwOjAwOjAwLjAwMFoiLCJpZCI6ImZhdi11dWlkLTEifQ',
    description:
      'Cursor opaco Base64URL para solicitar la siguiente página de forma determinista y sin duplicados',
    nullable: true,
  })
  nextCursor?: string | null;

  @ApiPropertyOptional({
    example: null,
    description:
      'Cursor opaco Base64URL para solicitar la página anterior (opcional)',
    nullable: true,
  })
  prevCursor?: string | null;
}
