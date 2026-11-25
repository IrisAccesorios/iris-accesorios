import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Product } from '../entities/product.entity';
import { PublicCategoryResponseDto } from '../../categories/dto/public-category-response.dto';
import { UrlUtil } from '../../../common/utils/url.util';
import { InventoryAvailabilityService } from '../../inventory/services/inventory-availability.service';
import { ProductSpecification } from '../helpers/product-specification.helper';

export class PublicDiscountInfoDto {
  @ApiProperty({
    example: 20,
    description: 'Porcentaje de descuento aplicado (0 a 100)',
  })
  percentage!: number;

  @ApiProperty({
    example: true,
    description:
      'Indica si el descuento se encuentra activo y vigente según fecha actual',
  })
  isActive!: boolean;
}

export class PublicProductVariantResponseDto {
  @ApiProperty({
    example: 'var-cfg-uuid-1',
    description: 'ID de la configuración de variante',
  })
  id!: string;

  @ApiPropertyOptional({
    example: 'SKU-TENIS-NEGRO-42',
    description: 'SKU único de la variante',
    nullable: true,
  })
  sku!: string | null;

  @ApiPropertyOptional({
    example: 'M',
    description: 'Talla o medida de la variante',
    nullable: true,
  })
  size!: string | null;

  @ApiPropertyOptional({
    example: 'Negro',
    description: 'Color de la variante',
    nullable: true,
  })
  color!: string | null;

  @ApiPropertyOptional({
    example: 'Oro',
    description: 'Material de la variante',
    nullable: true,
  })
  material!: string | null;

  @ApiPropertyOptional({
    example: 'Dorado',
    description: 'Color base de la variante',
    nullable: true,
  })
  colorBase!: string | null;

  @ApiPropertyOptional({
    example: 'Rojo',
    description: 'Color detalle de la variante',
    nullable: true,
  })
  colorDetail!: string | null;

  @ApiProperty({
    example: 15,
    description: 'Cantidad en stock disponible',
  })
  stock!: number;

  @ApiProperty({
    example: 'IN_STOCK',
    description: 'Estado comercial de stock de la variante',
  })
  stockStatus!: string;

  @ApiPropertyOptional({
    example: '11111111-2222-3333-4444-555555555555',
    description:
      'ID de la sucursal evaluada para esta variante (null si es consolidado global)',
    nullable: true,
  })
  branchId?: string | null;

  @ApiPropertyOptional({
    example: true,
    description:
      'Indica si la variante se encuentra disponible en otra sucursal distinta a la seleccionada',
  })
  availableInOtherBranches?: boolean;
}

export class PublicProductDetailImageDto {
  @ApiProperty({
    example: 'http://localhost:3000/uploads/products/front.webp',
    description: 'URL absoluta resoluble de la imagen',
  })
  url!: string;

  @ApiProperty({
    example: true,
    description: 'Indica si es la imagen principal pública del producto',
  })
  isPrimary!: boolean;
}

export class PublicProductDetailVariantDto {
  @ApiProperty({
    example: 'var-cfg-uuid-1',
    description: 'ID de la configuración de variante',
  })
  id!: string;

  @ApiPropertyOptional({
    example: 'SKU-TENIS-NEGRO-42',
    description: 'SKU único de la variante',
    nullable: true,
  })
  sku!: string | null;

  @ApiPropertyOptional({
    example: 'M',
    description: 'Talla o medida de la variante',
    nullable: true,
  })
  size!: string | null;

  @ApiPropertyOptional({
    example: 'Negro',
    description: 'Color de la variante',
    nullable: true,
  })
  color!: string | null;

  @ApiPropertyOptional({
    example: 'Oro',
    description: 'Material de la variante',
    nullable: true,
  })
  material!: string | null;

  @ApiPropertyOptional({
    example: 'Dorado',
    description: 'Color base de la variante',
    nullable: true,
  })
  colorBase!: string | null;

  @ApiPropertyOptional({
    example: 'Rojo',
    description: 'Color detalle de la variante',
    nullable: true,
  })
  colorDetail!: string | null;

  @ApiProperty({
    example: 8,
    description:
      'Existencia total disponible comercialmente para esta variante',
  })
  stock!: number;

  @ApiProperty({
    example: true,
    description:
      'Indica si la variante se encuentra disponible para venta (stock > 0)',
  })
  available!: boolean;
}

export class PublicProductResponseDto {
  @ApiProperty({
    example: 'a1b2c3d4-e5f6-4000-a000-ef1234567890',
    description: 'Identificador único UUID del producto',
  })
  id!: string;

  @ApiProperty({
    example: 'Camisa deportiva',
    description: 'Nombre comercial del producto',
  })
  commercialName!: string;

  @ApiPropertyOptional({
    example: 'Camisa deportiva para uso diario',
    description: 'Descripción pública del producto',
    nullable: true,
  })
  description!: string | null;

  @ApiPropertyOptional({
    example: 'Nike',
    description: 'Marca asociada al producto',
    nullable: true,
  })
  brand!: string | null;

  @ApiPropertyOptional({
    example: 'MEN',
    description: 'Género comercial (MEN, WOMEN, UNISEX, KIDS)',
    nullable: true,
  })
  gender!: string | null;

  @ApiPropertyOptional({
    type: PublicCategoryResponseDto,
    description: 'Categoría asociada al producto',
    nullable: true,
  })
  category!: PublicCategoryResponseDto | null;

  @ApiProperty({
    example: '35.00',
    description:
      'Precio base de venta formateado como string decimal (2 decimales)',
    type: 'string',
  })
  salePrice!: string;

  @ApiProperty({
    example: '28.00',
    description:
      'Precio final efectivo formateado como string decimal después de evaluar descuentos vigentes',
    type: 'string',
  })
  effectivePrice!: string;

  @ApiProperty({
    example: '28.00',
    description: 'Alias de compatibilidad para el precio final efectivo',
    type: 'string',
  })
  finalPrice!: string;

  @ApiPropertyOptional({
    type: PublicDiscountInfoDto,
    description: 'Información del descuento actual y su estado de vigencia',
    nullable: true,
  })
  discount!: PublicDiscountInfoDto | string | null;

  @ApiPropertyOptional({
    example: '2026-08-01T00:00:00.000Z',
    description: 'Fecha de inicio del descuento (ISO 8601)',
    nullable: true,
  })
  discountStartsAt!: string | null;

  @ApiPropertyOptional({
    example: '2026-08-31T23:59:59.000Z',
    description: 'Fecha de fin del descuento (ISO 8601)',
    nullable: true,
  })
  discountEndsAt!: string | null;

  @ApiProperty({
    example: 18,
    description: 'Existencia total disponible comercialmente para venta',
    type: 'integer',
  })
  stockTotal!: number;

  @ApiProperty({
    example: 'IN_STOCK',
    description:
      'Estado comercial global de disponibilidad (IN_STOCK o LOW_STOCK)',
  })
  availability!: string;

  @ApiPropertyOptional({
    example: 'http://localhost:3000/uploads/products/product-01.webp',
    description: 'URL absoluta resoluble de la imagen principal pública',
    nullable: true,
  })
  primaryImage!: string | null;

  @ApiPropertyOptional({
    example: 'http://localhost:3000/uploads/products/product-01.webp',
    description:
      'URL resoluble de la imagen principal del producto compatible con tarjetas e-commerce',
    nullable: true,
  })
  imageUrl!: string | null;

  @ApiProperty({
    example: true,
    description:
      'Indica si el producto cuenta con un descuento activo y vigente actualmente',
  })
  hasDiscount!: boolean;

  @ApiProperty({
    example: ['S', 'M', 'L'],
    description:
      'Listado único de tallas que realmente poseen disponibilidad activa',
    type: [String],
  })
  availableSizes!: string[];

  @ApiProperty({
    example: ['http://localhost:3000/uploads/products/product-01.webp'],
    description: 'URLs absolutas de todas las imágenes públicas del producto',
    type: [String],
  })
  images!: string[];

  @ApiProperty({
    example: ['moda', 'verano'],
    description: 'Etiquetas comerciales del producto',
    type: [String],
  })
  tags!: string[];

  @ApiProperty({
    example: true,
    description: 'Indica si el producto tiene stock disponible para compra',
  })
  inStock!: boolean;

  @ApiProperty({
    example: true,
    description: 'Indica si el producto está publicado en el e-commerce',
  })
  isPublished!: boolean;

  @ApiPropertyOptional({
    example: false,
    description:
      'Indica si el producto se encuentra desactivado comercialmente, despublicado o en soft-delete',
  })
  isDeactivated?: boolean;

  @ApiPropertyOptional({
    example: '2026-08-15T12:00:00.000Z',
    description: 'Fecha y hora de publicación en e-commerce (ISO 8601)',
    nullable: true,
  })
  publishedAt!: string | null;

  @ApiProperty({
    type: [PublicProductVariantResponseDto],
    description: 'Variantes disponibles comercialmente para el e-commerce',
  })
  variants!: PublicProductVariantResponseDto[];

  @ApiPropertyOptional({
    example: '11111111-2222-3333-4444-555555555555',
    description:
      'ID de la sucursal sobre la que se calcularon las existencias y disponibilidad (null si es consolidado global)',
    nullable: true,
  })
  selectedBranchId?: string | null;

  @ApiPropertyOptional({
    example: true,
    description:
      'Indica si el producto posee existencias disponibles en otra sucursal distinta a la seleccionada',
  })
  availableInOtherBranches?: boolean;

  static fromEntity(
    entity: Product,
    effectivePriceNum: number,
    inStock = true,
    netStockMap?: Map<string, number>,
    selectedBranchId?: string | null,
  ): PublicProductResponseDto {
    const dto = new PublicProductResponseDto();
    dto.id = entity.id;
    dto.commercialName = entity.commercialName;
    dto.description = entity.description ?? null;
    dto.brand = entity.inventory?.brand ?? null;
    dto.gender = entity.inventory?.gender ?? null;
    dto.isPublished = entity.isPublished ?? false;
    dto.publishedAt = entity.publishedAt
      ? entity.publishedAt.toISOString()
      : null;
    dto.selectedBranchId = selectedBranchId ?? null;

    const rawSalePrice = Number(entity.salePrice ?? 0);
    const rawDiscountPercentage = Number(entity.discount ?? 0);
    const isDiscountActive = ProductSpecification.isDiscountActive(
      entity.discount,
      entity.discountStartsAt,
      entity.discountEndsAt,
    );
    const calculatedPrice = ProductSpecification.calculateEffectivePrice(
      rawSalePrice,
      entity.discount,
      entity.discountStartsAt,
      entity.discountEndsAt,
    );
    const rawEffectivePrice = Number(
      effectivePriceNum !== undefined ? effectivePriceNum : calculatedPrice,
    );

    dto.salePrice = rawSalePrice.toFixed(2);
    dto.effectivePrice = rawEffectivePrice.toFixed(2);
    dto.finalPrice = rawEffectivePrice.toFixed(2);

    dto.discountStartsAt = entity.discountStartsAt
      ? new Date(entity.discountStartsAt).toISOString()
      : null;
    dto.discountEndsAt = entity.discountEndsAt
      ? new Date(entity.discountEndsAt).toISOString()
      : null;

    if (rawDiscountPercentage > 0) {
      dto.discount = {
        percentage: rawDiscountPercentage,
        isActive: isDiscountActive,
      };
    } else {
      dto.discount = null;
    }

    const sortedImages = entity.images
      ? entity.images.sort((a, b) => a.sortOrder - b.sortOrder)
      : [];
    dto.images = sortedImages
      .map((img) => UrlUtil.resolveImageUrl(img.imageUrl))
      .filter((url): url is string => url !== null);

    dto.primaryImage = dto.images.length > 0 ? dto.images[0] : null;
    dto.imageUrl = dto.primaryImage;
    dto.hasDiscount = Boolean(isDiscountActive);

    dto.tags = entity.tags ? entity.tags.map((t) => t.tag) : [];

    dto.category = entity.inventory?.category
      ? PublicCategoryResponseDto.fromEntity(entity.inventory.category)
      : null;

    // BE-FIX-FAV-03: Diferenciar relación ORM no incluida de stock real cero.
    // Si la entidad no tiene la relación inventory ni variantConfigs cargada, y no se pasa proyección explícita,
    // se debe rechazar para evitar interpretar relaciones ausentes como stock cero.
    const isInventoryLoaded =
      'inventory' in entity && entity.inventory !== undefined;
    const isVariantConfigsLoaded =
      'variantConfigs' in entity && entity.variantConfigs !== undefined;
    const hasExplicitStockMap = Boolean(netStockMap && netStockMap.size > 0);

    if (!isInventoryLoaded && !isVariantConfigsLoaded && !hasExplicitStockMap) {
      throw new Error(
        `[BE-FIX-FAV-03] No se puede determinar el inventario del producto "${entity.id}": la relación de inventario no fue incluida en la consulta ORM. Asegúrese de cargar "inventory" / "variantConfigs" o proporcionar proyección de stock para evitar interpretar relaciones omitidas como stock cero.`,
      );
    }

    // inventory_details es la fuente de verdad del stock público.
    // Soporte resiliente (BE-FIX-FAV-01): si inventory.details no fue cargado,
    // intentar extraer los detalles desde variantConfigs.inventoryDetail.
    let details = entity.inventory?.details;
    if (!details || details.length === 0) {
      const fromConfigs = (entity.variantConfigs ?? [])
        .map((vc) => vc.inventoryDetail)
        .filter((d): d is NonNullable<typeof d> => Boolean(d));
      if (fromConfigs.length > 0) {
        details = fromConfigs;
      } else {
        details = details ?? [];
      }
    }

    const invMinStock = details.reduce(
      (sum, detail) => sum + Number(detail.minStock ?? 0),
      0,
    );

    const sizesSet = new Set<string>();
    const hasConfigs = (entity.variantConfigs ?? []).length > 0;
    const configByDetailId = new Map(
      (entity.variantConfigs ?? []).map((vc) => [vc.inventoryDetailId, vc]),
    );

    const hasBranchFilter = Boolean(selectedBranchId);
    let hasOtherBranchesStock = false;

    // Mapeo y deduplicación / consolidación de variantes entre múltiples sucursales
    const variantMap = new Map<
      string,
      {
        variant: PublicProductVariantResponseDto;
        minStock: number;
        branchStock: number;
        otherBranchesStock: number;
      }
    >();

    for (const detail of details) {
      const config = configByDetailId.get(detail.id);

      // Checkout usa ProductVariantConfig.id. Si hay variantConfigs pero esta
      // variante no posee configuración, no la exponemos.
      // Si variantConfigs está vacío, hacemos fallback a detail.id.
      if (hasConfigs && !config) {
        continue;
      }

      const variantId = config ? config.id : detail.id;
      const rawStock = Number(detail.stock ?? 0);
      const stock =
        netStockMap &&
        (netStockMap.has(detail.id) || (config && netStockMap.has(config.id)))
          ? Math.max(
              0,
              netStockMap.get(detail.id) ??
                (config ? netStockMap.get(config.id) : undefined) ??
                rawStock,
            )
          : rawStock;
      const minStock = Number(detail.minStock ?? config?.minStock ?? 0);

      // Clave de unicidad: agrupar por atributos físicos (talla + color + material + colorBase + colorDetail)
      // para consolidar existencias entre diferentes sucursales, o por variantId.
      const hasAttributes =
        detail.size ||
        detail.color ||
        detail.material ||
        detail.colorBase ||
        detail.colorDetail;
      const deduplicationKey = hasAttributes
        ? [
            (detail.size ?? '').trim().toUpperCase(),
            (detail.color ?? '').trim().toUpperCase(),
            (detail.material ?? '').trim().toUpperCase(),
            (detail.colorBase ?? '').trim().toUpperCase(),
            (detail.colorDetail ?? '').trim().toUpperCase(),
          ].join('_')
        : variantId;

      // Pertenencia a la sucursal seleccionada
      const isTargetBranch =
        !hasBranchFilter ||
        detail.branchId === selectedBranchId ||
        !detail.branchId;

      const existing = variantMap.get(deduplicationKey);
      if (existing) {
        if (isTargetBranch) {
          existing.branchStock += stock;
          existing.variant.stock = existing.branchStock;
        } else {
          existing.otherBranchesStock += stock;
          if (stock > 0) {
            existing.variant.availableInOtherBranches = true;
            hasOtherBranchesStock = true;
          }
        }
        existing.minStock = Math.max(existing.minStock, minStock);
        existing.variant.stockStatus =
          InventoryAvailabilityService.calculateAvailabilityStatus(
            existing.variant.stock,
            existing.minStock,
          );
        if (existing.variant.stock > 0 && existing.variant.size) {
          sizesSet.add(existing.variant.size);
        }
      } else {
        const branchStock = isTargetBranch ? stock : 0;
        const otherBranchesStock = isTargetBranch ? 0 : stock;
        const isAvailableInOther = !isTargetBranch && stock > 0;
        if (isAvailableInOther) {
          hasOtherBranchesStock = true;
        }

        const stockStatus =
          InventoryAvailabilityService.calculateAvailabilityStatus(
            branchStock,
            minStock,
          );
        if (branchStock > 0 && detail.size) {
          sizesSet.add(detail.size);
        }

        variantMap.set(deduplicationKey, {
          variant: {
            id: variantId,
            sku: detail.sku ?? null,
            size: detail.size ?? null,
            color: detail.color ?? null,
            material: detail.material ?? null,
            colorBase: detail.colorBase ?? null,
            colorDetail: detail.colorDetail ?? null,
            stock: branchStock,
            stockStatus,
            branchId: hasBranchFilter
              ? selectedBranchId
              : (detail.branchId ?? null),
            availableInOtherBranches: isAvailableInOther,
          },
          minStock,
          branchStock,
          otherBranchesStock,
        });
      }
    }

    dto.variants = Array.from(variantMap.values()).map((item) => item.variant);

    const invStock =
      dto.variants.length > 0
        ? dto.variants.reduce((sum, v) => sum + v.stock, 0)
        : (netStockMap?.get(entity.inventory?.id ?? '') ??
          Math.max(
            0,
            Number(entity.inventory?.stock ?? 0) -
              Number(entity.inventory?.reserved ?? 0),
          ));

    const isSoftDeleted =
      entity.deletedAt !== null && entity.deletedAt !== undefined;
    const isCommerciallyInactive =
      isSoftDeleted ||
      entity.status !== 'ACTIVE' ||
      entity.isPublished === false;

    dto.stockTotal = isSoftDeleted ? 0 : invStock;
    dto.inStock = inStock && invStock > 0 && !isSoftDeleted;
    dto.isDeactivated = isCommerciallyInactive;
    dto.availableInOtherBranches = hasOtherBranchesStock;
    dto.availability =
      isSoftDeleted || invStock <= 0 || !inStock
        ? 'OUT_OF_STOCK'
        : InventoryAvailabilityService.calculateAvailabilityStatus(
            invStock,
            invMinStock,
          );

    dto.availableSizes = Array.from(sizesSet);

    return dto;
  }
}

export class PublicProductDetailResponseDto {
  @ApiProperty({
    example: 'a1b2c3d4-e5f6-4000-a000-ef1234567890',
    description: 'Identificador único UUID del producto',
  })
  id!: string;

  @ApiProperty({
    example: 'Camisa deportiva',
    description: 'Nombre comercial del producto',
  })
  commercialName!: string;

  @ApiPropertyOptional({
    example: 'Camisa deportiva para uso diario',
    description: 'Descripción pública del producto',
    nullable: true,
  })
  description!: string | null;

  @ApiPropertyOptional({
    example: 'Nike',
    description: 'Marca asociada al producto',
    nullable: true,
  })
  brand!: string | null;

  @ApiPropertyOptional({
    example: 'MEN',
    description: 'Género comercial (MEN, WOMEN, UNISEX, KIDS)',
    nullable: true,
  })
  gender!: string | null;

  @ApiPropertyOptional({
    type: PublicCategoryResponseDto,
    description: 'Categoría asociada al producto con id, name y slug',
    nullable: true,
  })
  category!: PublicCategoryResponseDto | null;

  @ApiProperty({
    example: '35.00',
    description:
      'Precio base de venta formateado como string decimal (2 decimales)',
    type: 'string',
  })
  salePrice!: string;

  @ApiProperty({
    example: '28.00',
    description:
      'Precio final efectivo formateado como string decimal después de evaluar descuentos vigentes',
    type: 'string',
  })
  effectivePrice!: string;

  @ApiPropertyOptional({
    type: PublicDiscountInfoDto,
    description: 'Información del descuento actual y su estado de vigencia',
    nullable: true,
  })
  discount!: PublicDiscountInfoDto | null;

  @ApiProperty({
    example: 18,
    description: 'Existencia total disponible comercialmente para venta',
    type: 'integer',
  })
  stockTotal!: number;

  @ApiProperty({
    example: 'IN_STOCK',
    description:
      'Estado comercial global de disponibilidad (IN_STOCK o LOW_STOCK)',
  })
  availability!: string;

  @ApiProperty({
    type: [PublicProductDetailImageDto],
    description:
      'Listado completo de imágenes públicas con indicador isPrimary y URLs absolutas',
  })
  images!: PublicProductDetailImageDto[];

  @ApiProperty({
    type: [PublicProductDetailVariantDto],
    description:
      'Variantes configuradas con atributos de talla, color, stock y disponibilidad',
  })
  variants!: PublicProductDetailVariantDto[];

  @ApiProperty({
    example: ['nuevo', 'deportivo', 'casual'],
    description: 'Etiquetas comerciales públicas asociadas al producto',
    type: [String],
  })
  tags!: string[];

  static fromEntity(
    entity: Product,
    effectivePriceNum: number,
    inStock = true,
    netStockMap?: Map<string, number>,
  ): PublicProductDetailResponseDto {
    const dto = new PublicProductDetailResponseDto();
    dto.id = entity.id;
    dto.commercialName = entity.commercialName;
    dto.description = entity.description ?? null;
    dto.brand = entity.inventory?.brand ?? null;
    dto.gender = entity.inventory?.gender ?? null;

    const rawSalePrice = Number(entity.salePrice ?? 0);
    const rawDiscountPercentage = Number(entity.discount ?? 0);
    const isDiscountActive = ProductSpecification.isDiscountActive(
      entity.discount,
      entity.discountStartsAt,
      entity.discountEndsAt,
    );
    const calculatedPrice = ProductSpecification.calculateEffectivePrice(
      rawSalePrice,
      entity.discount,
      entity.discountStartsAt,
      entity.discountEndsAt,
    );
    const rawEffectivePrice = Number(
      effectivePriceNum !== undefined ? effectivePriceNum : calculatedPrice,
    );

    dto.salePrice = rawSalePrice.toFixed(2);
    dto.effectivePrice = rawEffectivePrice.toFixed(2);

    if (rawDiscountPercentage > 0) {
      dto.discount = {
        percentage: rawDiscountPercentage,
        isActive: isDiscountActive,
      };
    } else {
      dto.discount = null;
    }

    dto.category = entity.inventory?.category
      ? PublicCategoryResponseDto.fromEntity(entity.inventory.category)
      : null;

    let details = entity.inventory?.details;
    if (!details || details.length === 0) {
      const fromConfigs = (entity.variantConfigs ?? [])
        .map((vc) => vc.inventoryDetail)
        .filter((d): d is NonNullable<typeof d> => Boolean(d));
      if (fromConfigs.length > 0) {
        details = fromConfigs;
      } else {
        details = details ?? [];
      }
    }

    const invMinStock = details.reduce(
      (sum, detail) => sum + Number(detail.minStock ?? 0),
      0,
    );

    const sortedImages = entity.images
      ? entity.images.sort((a, b) => a.sortOrder - b.sortOrder)
      : [];

    dto.images = sortedImages.map((img, idx) => ({
      url: UrlUtil.resolveImageUrl(img.imageUrl) ?? '',
      isPrimary: idx === 0,
    }));

    dto.tags = entity.tags ? entity.tags.map((t) => t.tag) : [];

    const hasConfigs = (entity.variantConfigs ?? []).length > 0;
    const configByDetailId = new Map(
      (entity.variantConfigs ?? []).map((vc) => [vc.inventoryDetailId, vc]),
    );

    const detailVariantMap = new Map<string, PublicProductDetailVariantDto>();

    for (const detail of details) {
      const config = configByDetailId.get(detail.id);

      if (hasConfigs && !config) {
        continue;
      }

      const variantId = config ? config.id : detail.id;
      const rawStock = Number(detail.stock ?? 0);
      const stock =
        netStockMap &&
        (netStockMap.has(detail.id) || (config && netStockMap.has(config.id)))
          ? Math.max(
              0,
              netStockMap.get(detail.id) ??
                (config ? netStockMap.get(config.id) : undefined) ??
                rawStock,
            )
          : rawStock;

      const hasAttributes =
        detail.size ||
        detail.color ||
        detail.material ||
        detail.colorBase ||
        detail.colorDetail;
      const deduplicationKey = hasAttributes
        ? [
            (detail.size ?? '').trim().toUpperCase(),
            (detail.color ?? '').trim().toUpperCase(),
            (detail.material ?? '').trim().toUpperCase(),
            (detail.colorBase ?? '').trim().toUpperCase(),
            (detail.colorDetail ?? '').trim().toUpperCase(),
          ].join('_')
        : variantId;

      const existing = detailVariantMap.get(deduplicationKey);
      if (existing) {
        existing.stock += stock;
        existing.available = existing.stock > 0;
      } else {
        detailVariantMap.set(deduplicationKey, {
          id: variantId,
          sku: detail.sku ?? null,
          size: detail.size ?? null,
          color: detail.color ?? null,
          material: detail.material ?? null,
          colorBase: detail.colorBase ?? null,
          colorDetail: detail.colorDetail ?? null,
          stock,
          available: stock > 0,
        });
      }
    }

    dto.variants = Array.from(detailVariantMap.values());

    const invStock =
      dto.variants.length > 0
        ? dto.variants.reduce((sum, v) => sum + v.stock, 0)
        : (netStockMap?.get(entity.inventory?.id ?? '') ??
          Number(entity.inventory?.stock ?? 0));

    dto.stockTotal = invStock;
    dto.availability =
      InventoryAvailabilityService.calculateAvailabilityStatus(
        invStock,
        invMinStock,
      );

    return dto;
  }
}
