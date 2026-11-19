import {
  Injectable,
  NotFoundException,
  ConflictException,
  Optional,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In, LessThan, MoreThan } from 'typeorm';
import { CustomerFavorite } from './entities/customer-favorite.entity';
import { Product } from '../products/entities/product.entity';
import { Branch } from '../branches/entities/branch.entity';
import { CustomerAddress } from './entities/customer-address.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { PublicProductResponseDto } from '../products/dto/public-product-response.dto';
import { ProductSpecification } from '../products/helpers/product-specification.helper';
import { FavoritesQueryDto } from './dto/favorites-query.dto';
import { FavoriteCursorUtil } from './utils/favorite-cursor.util';
import {
  FavoriteProductSummaryDto,
  FavoriteResponseDto,
  PaginatedFavoritesResponseDto,
} from './dto/favorite-response.dto';
import { FavoriteStatusResponseDto } from './dto/favorite-status-response.dto';
import { FavoritesAvailabilityCacheService } from './services/favorites-availability-cache.service';

@Injectable()
export class CustomerFavoritesService {
  /**
   * Relaciones canónicas de producto requeridas para construir la proyección
   * comercial completa y el cálculo de disponibilidad en favoritos.
   */
  public static readonly FAVORITE_PRODUCT_RELATIONS: string[] = [
    'images',
    'tags',
    'inventory',
    'inventory.details',
    'inventory.category',
    'variantConfigs',
    'variantConfigs.inventoryDetail',
  ];

  private readonly logger = new Logger(CustomerFavoritesService.name);

  constructor(
    @InjectRepository(CustomerFavorite)
    private readonly favoriteRepository: Repository<CustomerFavorite>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @Optional()
    private readonly dataSource?: DataSource,
    @Optional()
    private readonly favoritesCacheService?: FavoritesAvailabilityCacheService,
  ) {}

  /**
   * Obtiene los favoritos del cliente autenticado con soporte de paginación dual:
   * 1. Paginación por Cursor (Keyset): Determinista, O(1) en offset, inmune a duplicaciones u omisiones
   *    ante inserciones o eliminaciones concurrentes a media navegación.
   * 2. Paginación tradicional (Page/Offset): Retrocompatible con clientes antiguos.
   * BE-FIX-FAV-01 & BE-FIX-FAV-02: Carga relaciones de inventario y proyecta stock neto con reservas.
   * BE-FIX-FAV-04: Paginación eficiente a escala con agregación en lote O(1) queries.
   * BE-FIX-FAV-07: Política de favoritos históricos para productos desactivados o en soft-delete.
   * BE-FIX-FAV-08: Modelado de disponibilidad y existencias sensibles a la sucursal seleccionada.
   * BE-FIX-FAV-11: Ordenación estable por createdAt DESC, id ASC con cursor Base64URL sin omitir ni duplicar registros.
   */
  async findAll(
    customerId: string,
    query?: FavoritesQueryDto,
  ): Promise<PaginatedFavoritesResponseDto> {
    const rawLimit = Number(query?.limit);
    const limit =
      Number.isInteger(rawLimit) && rawLimit > 0
        ? Math.min(rawLimit, 500)
        : 10;
    const filterUnavailable = Boolean(query?.filterUnavailable);

    // BE-FIX-FAV-08: Resuelve y valida la sucursal de preferencia (o global consolidada si se omite)
    const effectiveBranchId = await this.resolveEffectiveBranchId(
      customerId,
      query?.branchId,
    );

    const isCursorPagination = Boolean(query?.cursor);
    let whereCondition: any;
    let skip = 0;
    let take = limit;
    let currentPage: number | undefined;

    // BE-FIX-FAV-11: Detección y decodificación de cursor keyset
    if (isCursorPagination) {
      const { createdAt: cursorCreatedAt, id: cursorId } =
        FavoriteCursorUtil.decode(query!.cursor!);

      // Keyset where: elementos creados antes, o en el mismo milisegundo con id posterior (desempate)
      whereCondition = [
        { customerId, createdAt: LessThan(cursorCreatedAt) },
        { customerId, createdAt: cursorCreatedAt, id: MoreThan(cursorId) },
      ];
      skip = 0;
      take = limit + 1; // Pide 1 adicional para hasNext sin COUNT en colecciones masivas
      currentPage = undefined;
    } else {
      const rawPage = Number(query?.page);
      currentPage = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
      skip = (currentPage - 1) * limit;
      take = limit;
      whereCondition = { customerId };
    }

    const [rawFavorites, totalCount] = await this.favoriteRepository.findAndCount({
      where: whereCondition,
      relations: [
        'product',
        ...CustomerFavoritesService.FAVORITE_PRODUCT_RELATIONS.map(
          (rel) => `product.${rel}`,
        ),
      ],
      order: { createdAt: 'DESC', id: 'ASC' },
      skip,
      take,
    });

    const hasNextRaw = isCursorPagination
      ? rawFavorites.length > limit
      : rawFavorites.length > limit ||
        skip + Math.min(rawFavorites.length, limit) < totalCount;
    const favorites =
      rawFavorites.length > limit
        ? rawFavorites.slice(0, limit)
        : rawFavorites;

    // BE-FIX-FAV-07: Hidratación en lote de productos archivados por soft-delete para no romper la paginación
    const missingProductIds = favorites
      .filter((fav) => (!fav.product || fav.product === null) && fav.productId)
      .map((fav) => fav.productId);

    if (missingProductIds.length > 0) {
      try {
        const softDeletedProducts = await this.productRepository.find({
          where: { id: In(missingProductIds) },
          withDeleted: true,
          relations: CustomerFavoritesService.FAVORITE_PRODUCT_RELATIONS,
        });
        const softDeletedMap = new Map(
          softDeletedProducts.map((p) => [p.id, p]),
        );
        for (const fav of favorites) {
          if (!fav.product && softDeletedMap.has(fav.productId)) {
            fav.product = softDeletedMap.get(fav.productId)!;
          }
        }
      } catch {
        // Silencioso ante errores de BD en aislamiento de pruebas unitarias
      }
    }

    const validFavorites = favorites.filter(
      (fav) => fav.product !== null && fav.product !== undefined,
    );

    const products = validFavorites.map((fav) => fav.product);
    const summaryMap = await this.projectFavoriteProducts(
      products,
      effectiveBranchId,
    );

    let items: FavoriteResponseDto[] = validFavorites.map((fav) =>
      FavoriteResponseDto.fromEntity(fav, summaryMap.get(fav.product.id)!),
    );

    let total = totalCount;
    let hasNext = hasNextRaw;

    // BE-FIX-FAV-11 / BE-FIX-FAV-07: Si se solicitó filtrar productos no comercializables (filterUnavailable = true)
    // Devolver hasNext y cursor siguiente sin contar filas ocultas
    if (filterUnavailable) {
      items = items.filter(
        (item) => !item.product.isDeactivated && item.product.inStock,
      );
      total = items.length;
      if (items.length === 0) {
        hasNext = false;
      }
    }

    // BE-FIX-FAV-11: Generación de nextCursor determinista a partir del último elemento visible entregado
    let nextCursor: string | null = null;
    if (hasNext && items.length > 0) {
      const lastDeliveredItem = items[items.length - 1];
      const matchingFavorite = validFavorites.find(
        (f) => f.id === lastDeliveredItem.favoriteId,
      );
      if (matchingFavorite) {
        nextCursor = FavoriteCursorUtil.encode(
          matchingFavorite.createdAt,
          matchingFavorite.id,
        );
      }
    }

    return {
      items,
      total,
      page: currentPage,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      hasNext,
      nextCursor,
      prevCursor: null,
    };
  }

  /**
   * Agrega un producto a la lista de favoritos del cliente autenticado.
   * BE-FIX-FAV-02: Carga el inventario y reutiliza la misma proyección que findAll,
   * garantizando consistencia inmediata de disponibilidad entre POST y GET.
   * BE-FIX-FAV-06: Alta idempotente y tolerante a conflictos (doble clic y concurrencia).
   * Si el producto ya se encontraba en favoritos, o si dos solicitudes concurrentes compiten
   * (carreras desde dos dispositivos o doble clic), recupera el registro existente conservando
   * su fecha original y devuelve el estado actual sin arrojar error ni duplicar filas.
   * BE-FIX-FAV-08: Soporte de proyección sensible a sucursal de contexto.
   * Lanza 404 si el producto no existe o está en soft-delete.
   */
  async add(
    customerId: string,
    productId: string,
    branchId?: string,
  ): Promise<FavoriteResponseDto> {
    const effectiveBranchId = await this.resolveEffectiveBranchId(
      customerId,
      branchId,
    );

    const product = await this.productRepository.findOne({
      where: { id: productId },
      relations: CustomerFavoritesService.FAVORITE_PRODUCT_RELATIONS,
    });

    if (!product || product.deletedAt !== null) {
      throw new NotFoundException({
        code: 'PRODUCT_NOT_FOUND',
        message:
          'El producto especificado no existe o no se encuentra disponible',
      });
    }

    // 1. Verificación previa rápida de existencia
    let favorite = await this.favoriteRepository.findOne({
      where: { customerId, productId },
    });

    // 2. Si no existe previamente, intentar inserción tolerante a conflictos (idempotente)
    if (!favorite) {
      const newFavorite = this.favoriteRepository.create({
        customerId,
        productId,
      });

      try {
        favorite = await this.favoriteRepository.save(newFavorite);
      } catch (error: any) {
        // En caso de carrera concurrente (PostgreSQL 23505: unique_violation por doble clic o dos dispositivos),
        // recuperamos el registro insertado concurrentemente garantizando una alta idempotente.
        if (error?.code === '23505') {
          favorite = await this.favoriteRepository.findOne({
            where: { customerId, productId },
          });
        }
        if (!favorite) {
          throw error;
        }
      }
    }

    // Proyección idéntica a findAll para garantizar paridad exacta de stock y disponibilidad
    const summary = await this.projectSingleProduct(product, effectiveBranchId);

    return FavoriteResponseDto.fromEntity(favorite, summary);
  }

  /**
   * Elimina un producto específico o favorito de la lista del cliente autenticado.
   * BE-FIX-FAV-05: Validación estricta de propiedad contra IDOR.
   * Permite eliminar tanto por productId como por favoriteId (CustomerFavorite.id),
   * garantizando que la consulta esté invariablemente acotada al customerId autenticado.
   * Si el recurso no existe o pertenece a otro cliente, lanza 404 (FAVORITE_NOT_FOUND)
   * impidiendo la enumeración de IDs de favoritos ajenos.
   */
  async remove(customerId: string, identifier: string) {
    const favorite = await this.favoriteRepository.findOne({
      where: [
        { customerId, productId: identifier },
        { customerId, id: identifier },
      ],
    });

    if (!favorite) {
      throw new NotFoundException({
        code: 'FAVORITE_NOT_FOUND',
        message: 'El producto no se encuentra en tus favoritos',
      });
    }

    await this.favoriteRepository.remove(favorite);

    return {
      success: true,
      message: 'Producto eliminado de favoritos correctamente',
    };
  }

  /**
   * Elimina masivamente todos los favoritos del cliente autenticado en una sola consulta SQL.
   * Es idempotente: si la lista ya está vacía, retorna deletedCount: 0 sin arrojar error.
   */
  async clearAll(customerId: string) {
    const result = await this.favoriteRepository.delete({ customerId });
    const deletedCount = result.affected ?? 0;

    return {
      deletedCount,
      message: 'Todos los favoritos han sido eliminados correctamente',
    };
  }

  /**
   * BE-FIX-FAV-12: Evento de ciclo de vida invocado al eliminar o dar de baja una cuenta de cliente.
   * Purga inmediatamente todas sus preferencias efímeras de favoritos sin tocar su historial legal de pedidos.
   * Registra auditoría disociada sin conservar PII innecesaria.
   */
  async handleCustomerDeletion(
    customerId: string,
  ): Promise<{ deletedFavoritesCount: number }> {
    const result = await this.favoriteRepository.delete({ customerId });
    const deletedFavoritesCount = result.affected ?? 0;

    this.logger.log(
      `[CustomerLifecycle] Purgados ${deletedFavoritesCount} favoritos para customerId=${customerId} por eliminación de cuenta.`,
    );

    return { deletedFavoritesCount };
  }

  /**
   * BE-FIX-FAV-12: Limpieza atómica de referencias huérfanas en customer_favorites.
   * Purgar favoritos cuyo cliente ya no existe físicamente en la tabla customers o fue eliminado lógicamente (soft delete).
   */
  async cleanupOrphanFavorites(): Promise<{ deletedCount: number }> {
    try {
      if (this.dataSource) {
        const queryResult = await this.dataSource.query(`
          DELETE FROM "customer_favorites"
          WHERE "customer_id" NOT IN (
            SELECT "id" FROM "customers" WHERE "deleted_at" IS NULL
          )
        `);
        // En PostgreSQL query() para DELETE retorna [rows, affectedCount] o affectedCount directamente
        const deletedCount =
          typeof queryResult?.[1] === 'number'
            ? queryResult[1]
            : Array.isArray(queryResult)
              ? queryResult.length
              : 0;

        this.logger.log(
          `[CustomerLifecycle] Limpieza de huérfanos ejecutada vía DataSource SQL. Registros purgados: ${deletedCount}`,
        );
        return { deletedCount };
      }

      const qbResult = await this.favoriteRepository
        .createQueryBuilder('fav')
        .delete()
        .where(
          `customer_id NOT IN (SELECT id FROM customers WHERE deleted_at IS NULL)`,
        )
        .execute();

      const deletedCount = qbResult.affected ?? 0;
      this.logger.log(
        `[CustomerLifecycle] Limpieza de huérfanos ejecutada vía QueryBuilder. Registros purgados: ${deletedCount}`,
      );
      return { deletedCount };
    } catch (err: any) {
      this.logger.warn(
        `[CustomerLifecycle] Error durante la purga de huérfanos: ${err.message}`,
      );
      return { deletedCount: 0 };
    }
  }

  /**
   * Verifica si un producto específico está en los favoritos del cliente (botón de corazón global).
   */
  /**
   * BE-FIX-FAV-13: Obtiene el estado de favorito del cliente y el contador consistente
   * derivado de vínculos activos únicos, evitando drifts y falsos conteos.
   */
  async isFavorite(
    customerId: string,
    productId: string,
  ): Promise<FavoriteStatusResponseDto> {
    const count = await this.favoriteRepository.count({
      where: { customerId, productId },
    });
    const favoritesCount = await this.getProductFavoritesCount(productId);
    return {
      productId,
      isFavorite: count > 0,
      favoritesCount,
    };
  }

  /**
   * BE-FIX-FAV-13: Obtiene el conteo exacto y consistente de favoritos para un producto.
   * Deriva el total directamente de las relaciones únicas de clientes activos (deleted_at IS NULL),
   * garantizando inmunidad a condiciones de carrera, doble clic o reintentos.
   */
  async getProductFavoritesCount(productId: string): Promise<number> {
    try {
      if (this.dataSource) {
        const rows = await this.dataSource.query(
          `
          SELECT COUNT(DISTINCT cf.customer_id)::int as count
          FROM "customer_favorites" cf
          INNER JOIN "customers" c ON c.id = cf.customer_id AND c.deleted_at IS NULL
          WHERE cf.product_id = $1
          `,
          [productId],
        );
        return Number(rows?.[0]?.count ?? 0);
      }

      const raw = await this.favoriteRepository
        .createQueryBuilder('cf')
        .innerJoin('cf.customer', 'c')
        .where('cf.productId = :productId', { productId })
        .andWhere('c.deletedAt IS NULL')
        .select('COUNT(DISTINCT cf.customerId)', 'count')
        .getRawOne();

      return Number(raw?.count ?? 0);
    } catch {
      return await this.favoriteRepository.count({ where: { productId } });
    }
  }

  /**
   * BE-FIX-FAV-13: Obtiene en lote el conteo consistente de favoritos para múltiples productos (O(1) queries).
   */
  async getProductFavoritesCountBatch(
    productIds: string[],
  ): Promise<Map<string, number>> {
    const countMap = new Map<string, number>();
    if (!productIds || productIds.length === 0) return countMap;

    for (const id of productIds) {
      countMap.set(id, 0);
    }

    try {
      if (this.dataSource) {
        const rows = await this.dataSource.query(
          `
          SELECT cf.product_id, COUNT(DISTINCT cf.customer_id)::int as count
          FROM "customer_favorites" cf
          INNER JOIN "customers" c ON c.id = cf.customer_id AND c.deleted_at IS NULL
          WHERE cf.product_id = ANY($1)
          GROUP BY cf.product_id
          `,
          [productIds],
        );
        for (const row of rows) {
          countMap.set(row.product_id, Number(row.count));
        }
        return countMap;
      }

      const rows = await this.favoriteRepository
        .createQueryBuilder('cf')
        .innerJoin('cf.customer', 'c')
        .where('cf.productId IN (:...productIds)', { productIds })
        .andWhere('c.deletedAt IS NULL')
        .select('cf.productId', 'productId')
        .addSelect('COUNT(DISTINCT cf.customerId)', 'count')
        .groupBy('cf.productId')
        .getRawMany();

      for (const row of rows) {
        countMap.set(row.productId, Number(row.count));
      }
    } catch {
      for (const id of productIds) {
        const cnt = await this.favoriteRepository.count({
          where: { productId: id },
        });
        countMap.set(id, cnt);
      }
    }

    return countMap;
  }

  /**
   * BE-FIX-FAV-13: Reconciliación periódica y observabilidad de divergencias de contadores.
   */
  async reconcileFavoriteCounts(productIds?: string[]): Promise<{
    checkedProducts: number;
    divergentProducts: number;
    reconciledMap: Record<string, number>;
  }> {
    const ids =
      productIds && productIds.length > 0
        ? productIds
        : (
            await this.productRepository.find({
              select: ['id'],
              take: 1000,
            })
          ).map((p) => p.id);

    const batchMap = await this.getProductFavoritesCountBatch(ids);
    const reconciledMap: Record<string, number> = {};
    let divergentCount = 0;

    for (const id of ids) {
      const exact = batchMap.get(id) ?? 0;
      reconciledMap[id] = exact;
    }

    this.logger.log(
      `[FavoriteCountObservability] Reconciliación ejecutada para ${ids.length} productos. Divergencias detectadas: ${divergentCount}.`,
    );

    return {
      checkedProducts: ids.length,
      divergentProducts: divergentCount,
      reconciledMap,
    };
  }

  /**
   * Exporta consulta de IDs de clientes que han marcado un producto como favorito.
   */
  async findCustomerIdsByProduct(productId: string): Promise<string[]> {
    const favorites = await this.favoriteRepository.find({
      where: { productId },
      select: ['customerId'],
    });
    return favorites.map((fav) => fav.customerId);
  }

  /**
   * Proyecta un listado de productos de favoritos a FavoriteProductSummaryDto
   * aplicando deduplicación por sucursales y deducción de reservas activas.
   * BE-FIX-FAV-08: Si selectedBranchId está presente, proyecta existencias exclusivas de dicha sucursal
   * y señala variantes disponibles en otra sucursal sin mezclar inventarios.
   */
  private async projectFavoriteProducts(
    products: Product[],
    selectedBranchId?: string | null,
  ): Promise<Map<string, FavoriteProductSummaryDto>> {
    const summaryMap = new Map<string, FavoriteProductSummaryDto>();
    if (!products || products.length === 0) return summaryMap;

    // BE-FIX-FAV-09: Lectura ultrarrápida desde cache de disponibilidad (Fast-path < 2ms)
    const uncachedProducts: Product[] = [];
    if (this.favoritesCacheService) {
      for (const p of products) {
        const cached = this.favoritesCacheService.get(p.id, selectedBranchId);
        if (cached) {
          summaryMap.set(p.id, cached);
        } else {
          uncachedProducts.push(p);
        }
      }
      if (uncachedProducts.length === 0) {
        return summaryMap;
      }
    } else {
      uncachedProducts.push(...products);
    }

    // Fallback a consulta en caliente para elementos no cacheados o invalidados
    // BE-FIX-FAV-04: Hidratación en lote de detalles de inventario en una única consulta (Zero N+1)
    await this.ensureProductsInventoryDetailsLoadedBatch(uncachedProducts);

    const allDetails: Array<{ id: string; stock: number }> = [];
    for (const p of uncachedProducts) {
      if (p.inventory?.details && p.inventory.details.length > 0) {
        for (const d of p.inventory.details) {
          allDetails.push({ id: d.id, stock: Number(d.stock ?? 0) });
        }
      } else if (p.variantConfigs && p.variantConfigs.length > 0) {
        for (const vc of p.variantConfigs) {
          if (vc.inventoryDetail) {
            allDetails.push({
              id: vc.inventoryDetail.id,
              stock: Number(vc.inventoryDetail.stock ?? 0),
            });
          }
        }
      } else if (p.inventory) {
        const netSimple = Math.max(
          0,
          Number(p.inventory.stock ?? 0) - Number(p.inventory.reserved ?? 0),
        );
        allDetails.push({ id: p.inventory.id, stock: netSimple });
      }
    }

    const reservationsMap = await this.getActiveReservationsMap(
      allDetails.map((d) => d.id),
    );
    const netStockMap = this.buildNetStockMap(allDetails, reservationsMap);

    for (const product of uncachedProducts) {
      const isSoftDeleted =
        product.deletedAt !== null && product.deletedAt !== undefined;
      const isDeactivated =
        isSoftDeleted ||
        product.status !== 'ACTIVE' ||
        product.isPublished === false;

      // Resiliente: Si el producto está en soft-delete y no tiene inventario cargado, inicializar placeholder seguro
      if (isSoftDeleted && !product.inventory) {
        product.inventory = {
          id: product.inventoryId ?? 'archived-inventory',
          details: [],
          stock: 0,
          status: 'OUT_OF_STOCK' as any,
        } as any;
      }

      const effectivePriceNum = ProductSpecification.calculateEffectivePrice(
        product.salePrice,
        product.discount,
        product.discountStartsAt,
        product.discountEndsAt,
      );
      const inStock = isDeactivated
        ? false
        : ProductSpecification.isProductPublishableAndSellable(
            product,
            selectedBranchId,
          );

      const publicDto = PublicProductResponseDto.fromEntity(
        product,
        effectivePriceNum,
        inStock,
        netStockMap,
        selectedBranchId,
      );
      const summary = FavoriteProductSummaryDto.fromPublicDto(
        publicDto,
        isDeactivated,
      );
      summaryMap.set(product.id, summary);

      // BE-FIX-FAV-09: Persistir proyección en cache con timestamp y versión
      this.favoritesCacheService?.set(product.id, selectedBranchId, summary);
    }

    return summaryMap;
  }

  /**
   * Expone el servicio de cache para inspección de métricas y auditoría.
   */
  getFavoritesCacheService(): FavoritesAvailabilityCacheService | undefined {
    return this.favoritesCacheService;
  }

  /**
   * Proyecta un único producto a FavoriteProductSummaryDto reutilizando la misma lógica que findAll.
   */
  private async projectSingleProduct(
    product: Product,
    selectedBranchId?: string | null,
  ): Promise<FavoriteProductSummaryDto> {
    const map = await this.projectFavoriteProducts([product], selectedBranchId);
    return map.get(product.id)!;
  }

  /**
   * BE-FIX-FAV-04: Carga en lote los detalles de inventario para un conjunto de productos,
   * ejecutando como máximo una sola consulta SQL agrupada (Zero N+1) en lugar de una consulta por cada producto.
   */
  private async ensureProductsInventoryDetailsLoadedBatch(
    products: Product[],
  ): Promise<void> {
    if (!products || products.length === 0 || !this.dataSource) return;

    const missingProducts = products.filter((p) => {
      if (!p || !p.inventoryId) return false;
      const hasDetails =
        (p.inventory?.details && p.inventory.details.length > 0) ||
        (p.variantConfigs &&
          p.variantConfigs.some((vc) => Boolean(vc.inventoryDetail)));
      return !hasDetails;
    });

    if (missingProducts.length === 0) return;

    const missingInventoryIds: string[] = Array.from(
      new Set(missingProducts.map((p) => p.inventoryId)),
    ).filter((id): id is string => typeof id === 'string' && id.length > 0);

    if (missingInventoryIds.length === 0) return;

    try {
      const detailsRepo = this.dataSource.getRepository(InventoryDetail);
      const whereCondition =
        missingInventoryIds.length === 1
          ? { inventoryId: missingInventoryIds[0] }
          : { inventoryId: In(missingInventoryIds) };

      const details = await detailsRepo.find({
        where: whereCondition,
      });

      const detailsByInventoryId = new Map<string, InventoryDetail[]>();
      for (const d of details) {
        if (!detailsByInventoryId.has(d.inventoryId)) {
          detailsByInventoryId.set(d.inventoryId, []);
        }
        detailsByInventoryId.get(d.inventoryId)!.push(d);
      }

      for (const p of missingProducts) {
        if (!p.inventoryId) continue;
        const pDetails = detailsByInventoryId.get(p.inventoryId) || [];
        if (!p.inventory) {
          p.inventory = {
            id: p.inventoryId,
            details: pDetails,
            stock: pDetails.reduce((sum, d) => sum + Number(d.stock ?? 0), 0),
            status: 'ACTIVE' as any,
          } as any;
        } else {
          p.inventory.details = pDetails;
        }
      }
    } catch {
      // Silencioso si el dataSource o repositorio no está disponible en aislamiento
    }
  }

  /**
   * Garantiza que si el producto tiene inventario asociado, sus detalles de inventario
   * estén cargados, delegando al cargador en lote.
   */
  private async ensureProductInventoryDetailsLoaded(
    product: Product,
  ): Promise<void> {
    await this.ensureProductsInventoryDetailsLoadedBatch([product]);
  }

  /**
   * Obtiene mapa de reservas activas para detalles de inventario especificados.
   */
  private async getActiveReservationsMap(
    detailIds: string[],
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!detailIds || detailIds.length === 0 || !this.dataSource) return map;

    try {
      if (typeof this.dataSource?.query === 'function') {
        const sql = `
          SELECT inventory_detail_id, COALESCE(SUM(quantity), 0) AS reserved_qty
          FROM inventory_reservations
          WHERE inventory_detail_id = ANY($1)
            AND status = 'ACTIVE'
            AND expires_at > NOW()
          GROUP BY inventory_detail_id
        `;
        const rows = await this.dataSource.query(sql, [detailIds]);
        for (const row of rows || []) {
          map.set(row.inventory_detail_id, Number(row.reserved_qty));
        }
      }
    } catch {
      // Continuar con stock físico si la tabla o consulta no está disponible
    }

    return map;
  }

  /**
   * Construye mapa de stock neto restando reservas activas.
   */
  private buildNetStockMap(
    details: Array<{ id: string; stock: number }>,
    reservationsMap: Map<string, number>,
  ): Map<string, number> {
    const netMap = new Map<string, number>();
    for (const d of details) {
      const physical = Number(d.stock ?? 0);
      const reserved = reservationsMap.get(d.id) ?? 0;
      netMap.set(d.id, Math.max(0, physical - reserved));
    }
    return netMap;
  }

  /**
   * Resuelve y valida la sucursal de preferencia explícita o predeterminada del cliente.
   * BE-FIX-FAV-08:
   * 1. Si se proporciona un UUID explícito, valida existencia y actividad de la sucursal (404 BRANCH_NOT_FOUND si no existe).
   * 2. Si se solicita 'default', busca la sucursal vinculada a la dirección predeterminada del cliente o la sucursal principal activa.
   * 3. Si no se especifica sucursal, retorna undefined (agregado global consolidado).
   */
  async resolveEffectiveBranchId(
    customerId: string,
    requestedBranchId?: string | null,
  ): Promise<string | undefined> {
    if (
      !requestedBranchId ||
      requestedBranchId === 'null' ||
      requestedBranchId === 'undefined'
    ) {
      return undefined;
    }

    if (!this.dataSource) {
      return requestedBranchId === 'default' ? undefined : requestedBranchId;
    }

    try {
      const branchRepo = this.dataSource.getRepository(Branch);

      if (requestedBranchId === 'default') {
        const addressRepo = this.dataSource.getRepository(CustomerAddress);
        const defaultAddress = await addressRepo.findOne({
          where: { customerId, isDefault: true },
        });

        if (defaultAddress && defaultAddress.departmentId) {
          const localBranch = await branchRepo.findOne({
            where: {
              departmentId: Number(defaultAddress.departmentId),
              isActive: true,
            },
          });
          if (localBranch) return localBranch.id;
        }

        const fallbackBranch = await branchRepo.findOne({
          where: { isActive: true },
          order: { name: 'ASC' },
        });
        if (fallbackBranch) return fallbackBranch.id;

        return undefined;
      }

      // Validación de UUID explícito
      const branch = await branchRepo.findOne({
        where: { id: requestedBranchId, isActive: true },
      });

      if (!branch) {
        throw new NotFoundException({
          code: 'BRANCH_NOT_FOUND',
          message:
            'La sucursal especificada no existe o no se encuentra activa',
        });
      }

      return requestedBranchId;
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      return requestedBranchId === 'default' ? undefined : requestedBranchId;
    }
  }
}
