import {
  Injectable,
  UnprocessableEntityException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product } from '../entities/product.entity';
import { ProductStatus } from '../enums/product-status.enum';

export interface PosCartLineInput {
  productId: string;
  variantId?: string;
  quantity: number;
}

export interface ValidatedPosCartLine {
  productId: string;
  variantId?: string;
  sku: string;
  commercialName: string;
  size?: string;
  color?: string;
  quantity: number;
  unitPrice: number;
  effectivePrice: number;
  subtotal: number;
}

export interface PosCartLineValidationResult {
  isValid: boolean;
  validatedLines: ValidatedPosCartLine[];
}

@Injectable()
export class PosCartLineValidator {
  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
  ) {}

  /**
   * Validador pre-checkout en memoria (Lectura pura sin efectos secundarios ni mutaciones de stock).
   * Comprueba vendibilidad de productos, validez de variantes y existencias en vivo.
   * NOTA: La verificación definitiva con bloqueo pesimista se re-ejecutará dentro de la transacción de checkout.
   */
  async validateLines(
    lines: PosCartLineInput[],
  ): Promise<PosCartLineValidationResult> {
    if (!lines || lines.length === 0) {
      return { isValid: true, validatedLines: [] };
    }

    // 1. Validar que las cantidades sean enteros positivos >= 1
    for (const line of lines) {
      if (
        line.quantity === undefined ||
        line.quantity === null ||
        typeof line.quantity !== 'number' ||
        line.quantity < 1 ||
        !Number.isInteger(line.quantity)
      ) {
        throw new UnprocessableEntityException(
          'La cantidad de productos debe ser un número entero mayor o igual a 1',
        );
      }
    }

    // 2. Consolidar cantidades por clave única (productId + variantId)
    const consolidatedMap = new Map<
      string,
      { line: PosCartLineInput; consolidatedQuantity: number }
    >();

    for (const line of lines) {
      const key = `${line.productId}_${line.variantId ?? 'default'}`;
      const existing = consolidatedMap.get(key);
      if (existing) {
        existing.consolidatedQuantity += line.quantity;
      } else {
        consolidatedMap.set(key, {
          line,
          consolidatedQuantity: line.quantity,
        });
      }
    }

    // 3. Extraer IDs únicos de productos para la consulta
    const productIds = Array.from(new Set(lines.map((l) => l.productId)));

    // 4. Consultar existencias e información viva del catálogo
    const products = await this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('p.variantConfigs', 'variant_configs')
      .leftJoinAndSelect('variant_configs.inventoryDetail', 'inventory_detail')
      .where('p.id IN (:...productIds)', { productIds })
      .andWhere('p.deleted_at IS NULL')
      .getMany();

    const productMap = new Map(products.map((p) => [p.id, p]));

    const validatedLines: ValidatedPosCartLine[] = [];

    // 5. Validar cada grupo consolidado
    for (const [_, item] of consolidatedMap.entries()) {
      const { line, consolidatedQuantity } = item;
      const product = productMap.get(line.productId);

      if (!product) {
        throw new NotFoundException(
          `Producto con ID ${line.productId} no encontrado o eliminado lógicamente`,
        );
      }

      // Regla de vendibilidad: productos DISCONTINUED no pueden ser vendidos
      if (product.status === ProductStatus.DISCONTINUED) {
        throw new UnprocessableEntityException(
          `El producto "${product.commercialName}" se encuentra descontinuado y no es vendible`,
        );
      }

      let sku = '';
      let size: string | undefined = undefined;
      let color: string | undefined = undefined;
      let availableStock = 0;

      const variantConfigs = product.variantConfigs || [];
      const inventoryDetails = product.inventory?.details || [];

      if (line.variantId) {
        const matchedConfig = variantConfigs.find(
          (vc) =>
            vc.id === line.variantId || vc.inventoryDetailId === line.variantId,
        );
        const matchedDetail = inventoryDetails.find(
          (d) => d.id === line.variantId,
        );

        if (!matchedConfig && !matchedDetail) {
          throw new UnprocessableEntityException(
            `La variante especificada no pertenece al producto "${product.commercialName}"`,
          );
        }

        const detail = matchedConfig?.inventoryDetail ?? matchedDetail;
        if (!detail) {
          throw new UnprocessableEntityException(
            `Detalle de inventario para la variante no encontrado`,
          );
        }

        sku = detail.sku ?? '';
        size = detail.size ?? undefined;
        color = detail.color ?? undefined;
        availableStock = Number(detail.stock ?? 0);
      } else {
        if (variantConfigs.length > 0) {
          throw new UnprocessableEntityException(
            `Debe especificar una variante para el producto "${product.commercialName}"`,
          );
        }
        sku = inventoryDetails[0]?.sku ?? '';
        availableStock = product.inventory
          ? Number(product.inventory.stock ?? 0)
          : inventoryDetails.reduce((sum, d) => sum + Number(d.stock ?? 0), 0);
      }

      // Validación de existencias vivas
      if (availableStock <= 0) {
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',
          message: `El producto/variante "${product.commercialName}${sku ? ' (' + sku + ')' : ''}" se encuentra agotado (sin stock disponible)`,
        });
      }

      if (consolidatedQuantity > availableStock) {
        throw new ConflictException({
          code: 'INSUFFICIENT_STOCK',
          message: `Stock insuficiente para "${product.commercialName}${sku ? ' (' + sku + ')' : ''}". Disponibles: ${availableStock}, Solicitadas: ${consolidatedQuantity}`,
        });
      }

      const salePrice = Number(product.salePrice ?? 0);
      const effectivePrice = this.calcEffectivePrice(
        salePrice,
        product.discount,
        product.discountStartsAt,
        product.discountEndsAt,
      );

      validatedLines.push({
        productId: product.id,
        variantId: line.variantId,
        sku,
        commercialName: product.commercialName,
        size,
        color,
        quantity: line.quantity,
        unitPrice: salePrice,
        effectivePrice,
        subtotal: Number((effectivePrice * line.quantity).toFixed(2)),
      });
    }

    return {
      isValid: true,
      validatedLines,
    };
  }

  private calcEffectivePrice(
    salePrice: number,
    discount: number | null,
    discountStartsAt?: Date | null,
    discountEndsAt?: Date | null,
  ): number {
    const price = Number(salePrice);
    const disc =
      discount !== null && discount !== undefined ? Number(discount) : 0;
    if (disc === 0) return price;

    const now = new Date();
    if (discountStartsAt && new Date(discountStartsAt) > now) return price;
    if (discountEndsAt && new Date(discountEndsAt) < now) return price;

    const effective = price * (1 - disc / 100);
    return Number(effective.toFixed(2));
  }
}
