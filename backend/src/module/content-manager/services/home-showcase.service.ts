import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Product } from '../../products/entities/product.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { OrderItem } from '../../orders/entities/order-item.entity';
import { Order } from '../../orders/entities/order.entity';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Inventory } from '../../inventory/entities/inventory.entity';
import { InventoryStatus } from '../../inventory/enums/inventory-status.enum';
import { HomeProductCardResponseDto } from '../dto/home-product-card-response.dto';
import {
  DEFAULT_HOME_SHOWCASE_LIMIT,
  MAX_HOME_SHOWCASE_LIMIT,
} from '../constants/home-showcase.constants';
import { UrlUtil } from '../../../common/utils/url.util';

/**
 * DELIMITACIÓN DE ALCANCE Y ARQUITECTURA (Subtareas 19 y 20):
 * 
 * Este servicio implementa la lógica 100% algorítmica y dinámica para los escaparates de Home
 * (Más vendidos, Novedades y Ofertas) sin recurrir a tablas intermedias ni CRUD administrativo CMS.
 * Consume proyecciones optimizadas de los dominios Products, Orders e Inventory previniendo
 * problemas de consultas en bucle (N+1) mediante subqueries y agregaciones directas en SQL.
 */
@Injectable()
export class HomeShowcaseService {
  private readonly logger = new Logger(HomeShowcaseService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Genera un slug seguro y normalizado en minúsculas a partir del nombre comercial del producto.
   */
  private generateSlug(text: string): string {
    if (!text) return '';
    return text
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9 -]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
  }

  /**
   * Mapea un registro raw obtenido por QueryBuilder a la proyección mínima HomeProductCardResponseDto.
   */
  private mapToCardDto(
    raw: any,
    defaultBadge: string | null = null,
  ): HomeProductCardResponseDto {
    const salePrice = Number(raw.salePrice ?? 0);
    const discount =
      raw.discount !== null && raw.discount !== undefined
        ? Number(raw.discount)
        : null;
    const discountStartsAt = raw.discountStartsAt
      ? new Date(raw.discountStartsAt)
      : null;
    const discountEndsAt = raw.discountEndsAt
      ? new Date(raw.discountEndsAt)
      : null;

    const now = new Date();
    let isDiscountActive = false;
    if (discount !== null && discount > 0) {
      if (defaultBadge === null) {
        // getOffers() ya filtró en SQL las fechas de vigencia activas con :now
        isDiscountActive = true;
      } else {
        const isStartsValid =
          !discountStartsAt || discountStartsAt <= now;
        const isEndsValid = !discountEndsAt || discountEndsAt >= now;
        if (isStartsValid && isEndsValid) {
          isDiscountActive = true;
        }
      }
    }

    let finalPrice: number;
    let originalPrice: number | null;
    let discountPercentage: number | null;

    if (isDiscountActive && discount !== null) {
      finalPrice = Number((salePrice * (1 - discount / 100)).toFixed(2));
      originalPrice = salePrice;
      discountPercentage = Math.round(discount);
    } else {
      finalPrice = salePrice;
      originalPrice = null;
      discountPercentage = null;
    }

    const rawImageUrl = raw.productImageUrl || raw.inventoryImageUrl || null;
    const mainImageUrl = UrlUtil.resolveImageUrl(rawImageUrl);

    let badge = defaultBadge;
    if (!badge && discountPercentage !== null) {
      badge = `-${discountPercentage}%`;
    }

    return {
      id: raw.id,
      name: raw.name,
      slug: this.generateSlug(raw.name),
      price: finalPrice,
      originalPrice,
      discountPercentage,
      mainImageUrl,
      badge,
    };
  }

  /**
   * Normaliza y acota el límite N de productos solicitado.
   */
  private sanitizeLimit(limit?: number): number {
    if (!limit || limit < 1) {
      return DEFAULT_HOME_SHOWCASE_LIMIT;
    }
    return Math.min(Math.floor(limit), MAX_HOME_SHOWCASE_LIMIT);
  }

  /**
   * Obtiene los productos más vendidos agregando las unidades de órdenes no canceladas.
   * Criterio determinista: ORDER BY total_sold DESC, product.created_at DESC, product.id ASC.
   */
  async getBestSellers(
    limit: number = DEFAULT_HOME_SHOWCASE_LIMIT,
  ): Promise<HomeProductCardResponseDto[]> {
    const safeLimit = this.sanitizeLimit(limit);

    const qb = this.dataSource
      .createQueryBuilder()
      .select('p.id', 'id')
      .addSelect('p.commercial_name', 'name')
      .addSelect('p.sale_price', 'salePrice')
      .addSelect('p.discount', 'discount')
      .addSelect('p.discount_starts_at', 'discountStartsAt')
      .addSelect('p.discount_ends_at', 'discountEndsAt')
      .addSelect('COALESCE(SUM(oi.quantity), 0)', 'totalSold')
      .addSelect(
        '(SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.created_at ASC LIMIT 1)',
        'productImageUrl',
      )
      .addSelect('inv.main_image_url', 'inventoryImageUrl')
      .from(Product, 'p')
      .innerJoin(OrderItem, 'oi', 'oi."productId" = p.id')
      .innerJoin(
        Order,
        'o',
        'o.id = oi."orderId" AND o.status != :cancelledStatus',
        { cancelledStatus: OrderStatus.CANCELLED },
      )
      .leftJoin(Inventory, 'inv', 'inv.id = p.inventory_id')
      .where('p.deleted_at IS NULL')
      .andWhere('p.status = :activeStatus', {
        activeStatus: ProductStatus.ACTIVE,
      })
      .andWhere('p.is_published = :isPublished', { isPublished: true })
      .andWhere(
        '(inv.id IS NULL OR (inv.status != :outOfStock AND inv.deleted_at IS NULL))',
        { outOfStock: InventoryStatus.OUT_OF_STOCK },
      )
      .groupBy('p.id')
      .addGroupBy('p.commercial_name')
      .addGroupBy('p.sale_price')
      .addGroupBy('p.discount')
      .addGroupBy('p.discount_starts_at')
      .addGroupBy('p.discount_ends_at')
      .addGroupBy('p.created_at')
      .addGroupBy('inv.main_image_url')
      .orderBy('SUM(oi.quantity)', 'DESC')
      .addOrderBy('p.created_at', 'DESC')
      .addOrderBy('p.id', 'ASC')
      .limit(safeLimit);

    const rawResults = await qb.getRawMany();

    return rawResults.map((raw) => this.mapToCardDto(raw, 'MÁS VENDIDO'));
  }

  /**
   * Obtiene las novedades ordenadas deterministamente por fecha de creación/ingreso en Inventario.
   * Criterio determinista: ORDER BY inventory.created_at DESC, product.id ASC.
   */
  async getNewArrivals(
    limit: number = DEFAULT_HOME_SHOWCASE_LIMIT,
  ): Promise<HomeProductCardResponseDto[]> {
    const safeLimit = this.sanitizeLimit(limit);

    const qb = this.dataSource
      .createQueryBuilder()
      .select('p.id', 'id')
      .addSelect('p.commercial_name', 'name')
      .addSelect('p.sale_price', 'salePrice')
      .addSelect('p.discount', 'discount')
      .addSelect('p.discount_starts_at', 'discountStartsAt')
      .addSelect('p.discount_ends_at', 'discountEndsAt')
      .addSelect(
        '(SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.created_at ASC LIMIT 1)',
        'productImageUrl',
      )
      .addSelect('inv.main_image_url', 'inventoryImageUrl')
      .addSelect('inv.created_at', 'inventoryCreatedAt')
      .from(Product, 'p')
      .innerJoin(Inventory, 'inv', 'inv.id = p.inventory_id')
      .where('p.deleted_at IS NULL')
      .andWhere('p.status = :activeStatus', {
        activeStatus: ProductStatus.ACTIVE,
      })
      .andWhere('p.is_published = :isPublished', { isPublished: true })
      .andWhere('inv.deleted_at IS NULL')
      .andWhere('inv.status != :outOfStock', {
        outOfStock: InventoryStatus.OUT_OF_STOCK,
      })
      .andWhere('(inv.stock - inv.reserved) > 0')
      .orderBy('inv.created_at', 'DESC')
      .addOrderBy('p.id', 'ASC')
      .limit(safeLimit);

    const rawResults = await qb.getRawMany();

    return rawResults.map((raw) => this.mapToCardDto(raw, 'NUEVO'));
  }

  /**
   * Obtiene los productos con ofertas vigentes ordenados por mayor porcentaje de descuento.
   * Criterio determinista: ORDER BY product.discount DESC, product.id ASC.
   */
  async getOffers(
    limit: number = DEFAULT_HOME_SHOWCASE_LIMIT,
  ): Promise<HomeProductCardResponseDto[]> {
    const safeLimit = this.sanitizeLimit(limit);
    const now = new Date();

    const qb = this.dataSource
      .createQueryBuilder()
      .select('p.id', 'id')
      .addSelect('p.commercial_name', 'name')
      .addSelect('p.sale_price', 'salePrice')
      .addSelect('p.discount', 'discount')
      .addSelect('p.discount_starts_at', 'discountStartsAt')
      .addSelect('p.discount_ends_at', 'discountEndsAt')
      .addSelect(
        '(SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.created_at ASC LIMIT 1)',
        'productImageUrl',
      )
      .addSelect('inv.main_image_url', 'inventoryImageUrl')
      .from(Product, 'p')
      .leftJoin(Inventory, 'inv', 'inv.id = p.inventory_id')
      .where('p.deleted_at IS NULL')
      .andWhere('p.status = :activeStatus', {
        activeStatus: ProductStatus.ACTIVE,
      })
      .andWhere('p.is_published = :isPublished', { isPublished: true })
      .andWhere('p.discount > 0')
      .andWhere(
        '(p.discount_starts_at IS NULL OR p.discount_starts_at <= :now)',
        { now },
      )
      .andWhere('(p.discount_ends_at IS NULL OR p.discount_ends_at >= :now)', {
        now,
      })
      .andWhere(
        '(inv.id IS NULL OR (inv.status != :outOfStock AND inv.deleted_at IS NULL AND (inv.stock - inv.reserved) > 0))',
        { outOfStock: InventoryStatus.OUT_OF_STOCK },
      )
      .orderBy('p.discount', 'DESC')
      .addOrderBy('p.id', 'ASC')
      .limit(safeLimit);

    const rawResults = await qb.getRawMany();

    return rawResults.map((raw) => this.mapToCardDto(raw, null));
  }
}
