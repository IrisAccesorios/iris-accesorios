import { Product } from '../entities/product.entity';
import { ProductStatus } from '../enums/product-status.enum';
import { InventoryStatus } from '../../inventory/enums/inventory-status.enum';

export class ProductSpecification {
  /**
   * Determina si un descuento se encuentra activo y vigente para una fecha de referencia.
   * La vigencia comprende el intervalo [discountStartsAt, discountEndsAt] inclusivo.
   * Fechas futuras no activan descuento y fechas pasadas lo consideran expirado.
   */
  static isDiscountActive(
    discount?: number | null,
    discountStartsAt?: Date | string | null,
    discountEndsAt?: Date | string | null,
    referenceDate: Date = new Date(),
  ): boolean {
    const disc = Number(discount ?? 0);
    if (disc <= 0) {
      return false;
    }

    const now =
      referenceDate instanceof Date ? referenceDate : new Date(referenceDate);

    if (
      discountStartsAt !== undefined &&
      discountStartsAt !== null &&
      discountStartsAt !== ''
    ) {
      const startsAt = new Date(discountStartsAt);
      if (!isNaN(startsAt.getTime()) && startsAt > now) {
        return false;
      }
    }

    if (
      discountEndsAt !== undefined &&
      discountEndsAt !== null &&
      discountEndsAt !== ''
    ) {
      const endsAt = new Date(discountEndsAt);
      if (!isNaN(endsAt.getTime()) && endsAt < now) {
        return false;
      }
    }

    return true;
  }

  /**
   * Calcula el precio efectivo (effectivePrice) según vigencia del descuento.
   * Si el descuento está activo dentro del rango [discountStartsAt, discountEndsAt],
   * se aplica salePrice * (1 - discount / 100) redondeado a 2 decimales.
   * De lo contrario, se retorna salePrice.
   */
  static calculateEffectivePrice(
    salePrice: number,
    discount?: number | null,
    discountStartsAt?: Date | string | null,
    discountEndsAt?: Date | string | null,
    referenceDate: Date = new Date(),
  ): number {
    const price = Number(salePrice ?? 0);
    const disc = Number(discount ?? 0);

    if (
      !this.isDiscountActive(
        disc,
        discountStartsAt,
        discountEndsAt,
        referenceDate,
      )
    ) {
      return Number(price.toFixed(2));
    }

    const effective = price * (1 - disc / 100);
    return Number(effective.toFixed(2));
  }

  static buildEffectivePriceSql(alias = 'p'): string {
    return `(
      CASE
        WHEN ${alias}.discount IS NOT NULL AND ${alias}.discount > 0
         AND (${alias}.discount_starts_at IS NULL OR ${alias}.discount_starts_at <= NOW())
         AND (${alias}.discount_ends_at IS NULL OR ${alias}.discount_ends_at >= NOW())
        THEN ROUND(${alias}.sale_price * (1 - ${alias}.discount / 100.0), 2)
        ELSE ${alias}.sale_price
      END
    )`;
  }

  static hasMatchingVariant(
    variants: Array<{
      size?: string | null;
      color?: string | null;
      material?: string | null;
      colorBase?: string | null;
      colorDetail?: string | null;
      stock?: number;
    }>,
    sizes?: string[],
    colors?: string[],
    materials?: string[],
    colorBases?: string[],
    colorDetails?: string[],
  ): boolean {
    if (!variants || variants.length === 0) return false;
    const normSizes =
      sizes && sizes.length > 0
        ? sizes.map((s) => s.trim().toUpperCase())
        : null;
    const normColors =
      colors && colors.length > 0
        ? colors.map((c) => c.trim().toUpperCase())
        : null;
    const normMaterials =
      materials && materials.length > 0
        ? materials.map((m) => m.trim().toUpperCase())
        : null;
    const normColorBases =
      colorBases && colorBases.length > 0
        ? colorBases.map((b) => b.trim().toUpperCase())
        : null;
    const normColorDetails =
      colorDetails && colorDetails.length > 0
        ? colorDetails.map((d) => d.trim().toUpperCase())
        : null;

    return variants.some((v) => {
      if (Number(v.stock ?? 0) <= 0) return false;
      const vSize = (v.size || '').trim().toUpperCase();
      const vColor = (v.color || '').trim().toUpperCase();
      const vMaterial = (v.material || '').trim().toUpperCase();
      const vColorBase = (v.colorBase || '').trim().toUpperCase();
      const vColorDetail = (v.colorDetail || '').trim().toUpperCase();

      if (normSizes && !normSizes.includes(vSize)) return false;
      if (normColors && !normColors.includes(vColor)) return false;
      if (normMaterials && !normMaterials.includes(vMaterial)) return false;
      if (normColorBases && !normColorBases.includes(vColorBase)) return false;
      if (normColorDetails && !normColorDetails.includes(vColorDetail))
        return false;
      return true;
    });
  }

  /**
   * Determina si un producto cumple con las 4 condiciones canónicas para ser
   * visible y comercializable en el e-commerce:
   * 1. status === ProductStatus.ACTIVE
   * 2. isPublished === true
   * 3. deletedAt === null
   * 4. stockTotal > 0 (si se proporciona branchId, evalúa existencias específicas para dicha sucursal)
   */
  static isProductPublishableAndSellable(
    product: Product,
    branchId?: string | null,
  ): boolean {
    if (!product) return false;

    // 1. Estado comercial ACTIVE
    if (product.status !== ProductStatus.ACTIVE) {
      return false;
    }

    // 2. Bandera de publicación independiente isPublished = true
    if (!product.isPublished) {
      return false;
    }

    // 3. Registro no eliminado por Soft Delete
    if (product.deletedAt !== null && product.deletedAt !== undefined) {
      return false;
    }

    // 4. Stock disponible en inventario > 0 (BE-FIX-INV-14 & BE-FIX-FAV-08)
    if (product.inventory) {
      if (product.inventory.status === InventoryStatus.OUT_OF_STOCK) {
        return false;
      }
      let physical = 0;

      if (branchId) {
        // Filtrar existencias exclusivamente para la sucursal seleccionada (o sin sucursal asignada)
        if (product.inventory.details && product.inventory.details.length > 0) {
          physical = product.inventory.details
            .filter((d) => d.branchId === branchId || !d.branchId)
            .reduce((sum, d) => sum + Number(d.stock ?? 0), 0);
        } else if (
          product.variantConfigs &&
          product.variantConfigs.length > 0
        ) {
          physical = product.variantConfigs
            .map((vc) => vc.inventoryDetail)
            .filter(
              (d): d is NonNullable<typeof d> =>
                Boolean(d) && (d.branchId === branchId || !d.branchId),
            )
            .reduce((sum, d) => sum + Number(d.stock ?? 0), 0);
        }
      } else {
        physical = Number(product.inventory.stock ?? 0);
        if (physical <= 0) {
          if (
            product.inventory.details &&
            product.inventory.details.length > 0
          ) {
            physical = product.inventory.details.reduce(
              (sum, d) => sum + Number(d.stock ?? 0),
              0,
            );
          } else if (
            product.variantConfigs &&
            product.variantConfigs.length > 0
          ) {
            physical = product.variantConfigs.reduce(
              (sum, vc) => sum + Number(vc.inventoryDetail?.stock ?? 0),
              0,
            );
          }
        }
      }

      if (physical <= 0) {
        return false;
      }

      const reserved = Number(product.inventory.reserved ?? 0);
      const availableStock =
        physical > 0
          ? Math.max(0, physical - reserved)
          : Number(product.inventory.available ?? 0);
      if (availableStock <= 0) {
        return false;
      }
    }

    return true;
  }
}
