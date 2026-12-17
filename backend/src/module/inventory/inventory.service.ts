// src/inventory/inventory.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  InternalServerErrorException,
  ConflictException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In, IsNull } from 'typeorm';
import { isUUID } from 'class-validator';
import { Inventory } from './entities/inventory.entity';
import { InventoryDetail } from './entities/inventory-detail.entity';
import { InventoryMovement } from './entities/inventory-movement.entity';
import { InventoryReservation } from './entities/inventory-reservation.entity';
import { ReservationStatus } from './enums/reservation-status.enum';
import { Product } from '../products/entities/product.entity';
import { ProductStatus } from '../products/enums/product-status.enum';
import { ProductPauseReason } from '../products/enums/product-pause-reason.enum';
import { InventoryStatus } from './enums/inventory-status.enum';
import { AdjustStockDto } from './dto/adjust-stock.dto';
import { QueryMovementsDto } from './dto/query-inventory.dto';
import { MovementType } from './enums/movement-type.enum';
import { MovementChannel } from './enums/movement-channel.enum';
import { InventoryRepository } from './repositories/inventory.repository';
import { InventoryDetailRepository } from './repositories/inventory-detail.repository';
import { InventoryQueryDto } from './dto/inventory-query.dto';
import { PaginatedInventoryResponseDto } from './dto/paginated-inventory-response.dto';
import {
  acquireCanonicalInventoryLocks,
  sortCanonicalLockTargets,
  withDeadlockRetry,
  InventoryLockTarget,
} from './helpers/canonical-inventory-lock.helper';
import { InventoryWithDetailsResponseDto } from './dto/inventory-with-details-response.dto';
import { InventoryDetailDto } from './dto/inventory-detail.dto';
import { LowStockResponseDto } from './dto/low-stock-response.dto';
import { CreateInventoryInternalDto } from './dto/internal/create-inventory-internal.dto';
import { CreateInventoryDetailInternalDto } from './dto/internal/create-inventory-detail-internal.dto';
import { calculateStockStatus } from './helpers/stock.helper';
import { syncInventoryStockAndProduct } from './helpers/sync-inventory-stock.helper';
import { PaginatedMovementsResponseDto } from './dto/paginated-movements-response.dto';
import { MovementResponseDto } from './dto/movement-response.dto';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto';
import { AdjustmentReason } from './enums/adjustment-reason.enum';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';

import { InventoryEventsPublisherService } from './services/inventory-events-publisher.service';
import { InventoryStockEvent } from './events/inventory-stock.event';
import { InventoryAvailabilityUpdatedEvent } from './events/inventory-availability-updated.event';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../notifications/constants/technical-events.constant';

@Injectable()
export class InventoryService {
  private readonly logger = new Logger('InventoryService');

  constructor(
    private readonly inventoryRepo: InventoryRepository,
    private readonly detailRepo: InventoryDetailRepository,
    @InjectRepository(InventoryMovement)
    private readonly movementRepo: Repository<InventoryMovement>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly eventsPublisher?: InventoryEventsPublisherService,
  ) {}

  /**
   * Emite eventos de stock bajo o stock agotado si corresponde.
   */
  checkAndEmitStockEvents(inventory: Inventory): void {
    if (!this.eventsPublisher || !inventory) return;

    const currentStock = Number(inventory.stock ?? 0);
    const minStock = Number((inventory as any).minStock ?? 5);

    if (currentStock <= 0) {
      this.eventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: inventory.productId || inventory.id,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK,
        }),
      );
    } else if (currentStock <= minStock) {
      this.eventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: inventory.productId || inventory.id,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_LOW_STOCK,
        }),
      );
    }
  }

  /**
   * Hook: pausa automáticamente productos ACTIVE asociados a un inventario
   * cuando éste pasa a OUT_OF_STOCK. Se ejecuta dentro de la misma transacción.
   */
  async checkAndPauseProductsOnOutOfStock(
    inventoryId: string,
    newStatus: InventoryStatus,
    manager: EntityManager,
  ): Promise<void> {
    if (newStatus !== InventoryStatus.OUT_OF_STOCK) return;

    const result = await manager
      .createQueryBuilder()
      .update(Product)
      .set({
        status: ProductStatus.PAUSED,
        isPublished: false,
        pauseReason: ProductPauseReason.OUT_OF_STOCK,
      })
      .where('inventory_id = :inventoryId', { inventoryId })
      .andWhere('status = :activeStatus', {
        activeStatus: ProductStatus.ACTIVE,
      })
      .andWhere('deleted_at IS NULL')
      .execute();

    if (result?.affected && result.affected > 0) {
      this.logger.log(
        `Productos pausados por OUT_OF_STOCK en inventario ${inventoryId}`,
      );
    }
  }

  private async reactivateProductsAfterRestock(
    inventoryId: string,
    newStatus: InventoryStatus,
    manager: EntityManager,
  ): Promise<void> {
    if (newStatus === InventoryStatus.OUT_OF_STOCK) return;

    const result = await manager
      .createQueryBuilder()
      .update(Product)
      .set({
        status: ProductStatus.ACTIVE,
        isPublished: true,
        pauseReason: null,
      })
      .where('inventory_id = :inventoryId', { inventoryId })
      .andWhere('status = :pausedStatus', {
        pausedStatus: ProductStatus.PAUSED,
      })
      .andWhere('pause_reason = :pauseReason', {
        pauseReason: ProductPauseReason.OUT_OF_STOCK,
      })
      .andWhere('deleted_at IS NULL')
      .execute();

    if (result?.affected && result.affected > 0) {
      this.logger.log(
        `Productos reactivados tras reabastecimiento en inventario ${inventoryId}`,
      );
    }
  }

  // ── Listado paginado ─────────────────────────────────────────────────────

  private computePublicationFlags(
    inv: Inventory,
    totalStock: number,
    resolvedCatalogProductId: string | null,
  ): {
    isPublished: boolean;
    canPublish: boolean;
    catalogProductId: string | null;
  } {
    const catalogProductId = resolvedCatalogProductId ?? null;
    const isPublished = catalogProductId !== null;
    const canPublish =
      !isPublished &&
      inv.status !== InventoryStatus.OUT_OF_STOCK &&
      Number(totalStock) > 0;

    return {
      isPublished,
      canPublish,
      catalogProductId,
    };
  }

  private extractInlineCatalogProductId(
    inv: Inventory,
  ): string | null | undefined {
    if (inv.catalogProductId !== undefined) {
      return inv.catalogProductId ?? null;
    }
    if (inv.product !== undefined) {
      if (
        inv.product &&
        !inv.product.deletedAt &&
        inv.product.status !== ProductStatus.DISCONTINUED
      ) {
        return inv.product.id;
      }
      return null;
    }
    return undefined;
  }

  async findAll(
    query: InventoryQueryDto = {},
  ): Promise<PaginatedInventoryResponseDto> {
    try {
      const page = query.page ?? 1;
      const limit = query.limit ?? 20;

      query.page = page;
      query.limit = limit;

      this.logger.log(`findAll query: ${JSON.stringify(query)}`);

      const [inventories, total] =
        await this.inventoryRepo.findAllPaginated(query);
      const totalPages = Math.ceil(total / limit);

      const fallbackCatalogMap = new Map<string, string>();
      const unresolvedIds = inventories
        .filter((inv) => this.extractInlineCatalogProductId(inv) === undefined)
        .map((inv) => inv.id);

      if (
        unresolvedIds.length > 0 &&
        typeof this.productRepo?.find === 'function'
      ) {
        const linkedProducts = await this.productRepo.find({
          where: {
            inventoryId: In(unresolvedIds),
            deletedAt: IsNull(),
          },
          select: ['id', 'inventoryId', 'status'],
        });
        for (const prod of linkedProducts || []) {
          if (prod.inventoryId && prod.status !== ProductStatus.DISCONTINUED) {
            fallbackCatalogMap.set(prod.inventoryId, prod.id);
          }
        }
      }

      const data = inventories.map((inv) => {
        const totalStock = inv.totalStock ?? 0;
        const inlineId = this.extractInlineCatalogProductId(inv);
        const resolvedCatalogId =
          inlineId !== undefined
            ? inlineId
            : (fallbackCatalogMap.get(inv.id) ?? null);
        const publicationFlags = this.computePublicationFlags(
          inv,
          totalStock,
          resolvedCatalogId,
        );

        return {
          id: inv.id,
          productName: inv.productName,
          brand: inv.brand,
          mainImageUrl: inv.mainImageUrl,
          status: inv.status,
          totalStock,
          totalVariants: inv.totalVariants ?? 0,
          totalInventoryCost: inv.totalInventoryCost ?? 0,
          ...publicationFlags,
          createdAt: inv.createdAt ? inv.createdAt.toISOString() : null,
          category: inv.category
            ? {
                id: inv.category.id,
                name:
                  (inv.category as any).nombre ??
                  (inv.category as any).name ??
                  '',
              }
            : null,
          supplier: inv.supplier
            ? { id: inv.supplier.id, name: (inv.supplier as any).name ?? '' }
            : null,
        };
      }) as any;

      return { data, meta: { total, page, limit, totalPages } };
    } catch (error: any) {
      this.logger.error(`Error en findAll: ${error.message}`, error.stack);
      throw new InternalServerErrorException(
        'Ocurrió un error interno al consultar el inventario',
      );
    }
  }

  // ── Detalle de un inventario con variantes ───────────────────────────────

  async findOne(id: string): Promise<InventoryWithDetailsResponseDto> {
    this.logger.log(`findOne inventario: ${id}`);

    const inventory = await this.inventoryRepo.findOneWithDetails(id);
    if (!inventory) {
      throw new NotFoundException(`Inventario con ID ${id} no encontrado`);
    }

    const details = inventory.details ?? [];
    const totalStock = details.reduce((s, d) => s + Number(d.stock), 0);
    const totalVariants = details.length;
    const totalInventoryCost = Number(
      details
        .reduce((s, d) => s + Number(d.stock) * Number(d.unitCost), 0)
        .toFixed(2),
    );

    let resolvedCatalogId = this.extractInlineCatalogProductId(inventory);
    if (
      resolvedCatalogId === undefined &&
      typeof this.productRepo?.findOne === 'function'
    ) {
      const linkedProduct = await this.productRepo.findOne({
        where: { inventoryId: inventory.id, deletedAt: IsNull() },
        select: ['id', 'inventoryId', 'status'],
      });
      resolvedCatalogId =
        linkedProduct && linkedProduct.status !== ProductStatus.DISCONTINUED
          ? linkedProduct.id
          : null;
    }
    const publicationFlags = this.computePublicationFlags(
      inventory,
      totalStock,
      resolvedCatalogId ?? null,
    );

    const mappedInventory = {
      id: inventory.id,
      productName: inventory.productName,
      brand: inventory.brand,
      mainImageUrl: inventory.mainImageUrl,
      status: inventory.status,
      totalStock,
      totalVariants,
      totalInventoryCost,
      ...publicationFlags,
      createdAt: inventory.createdAt ? inventory.createdAt.toISOString() : null,
      category: inventory.category
        ? {
            id: inventory.category.id,
            name:
              (inventory.category as any).nombre ??
              (inventory.category as any).name ??
              '',
          }
        : null,
      supplier: inventory.supplier
        ? {
            id: inventory.supplier.id,
            name: (inventory.supplier as any).name ?? '',
          }
        : null,
    } as any;

    const mappedDetails = details.map((d) => ({
      id: d.id,
      sku: d.sku,
      size: d.size ?? null,
      color: d.color ?? null,
      material: d.material ?? null,
      colorBase: d.colorBase ?? null,
      colorDetail: d.colorDetail ?? null,
      stock: d.stock,
      unitCost: Number(d.unitCost),
      minStock: d.minStock,
      stockStatus: calculateStockStatus(d.stock, d.minStock),
    }));

    return { ...mappedInventory, details: mappedDetails };
  }

  // ── Variantes de un inventario ───────────────────────────────────────────

  async findDetails(inventoryId: string): Promise<InventoryDetailDto[]> {
    this.logger.log(`findDetails inventario: ${inventoryId}`);

    const inventory = await this.inventoryRepo.findOne({
      where: { id: inventoryId },
    });
    if (!inventory) {
      throw new NotFoundException(
        `Inventario con ID ${inventoryId} no encontrado`,
      );
    }

    const details = await this.detailRepo.findByInventoryId(inventoryId);

    return details.map((d) => ({
      id: d.id,
      sku: d.sku,
      size: d.size ?? null,
      color: d.color ?? null,
      material: d.material ?? null,
      colorBase: d.colorBase ?? null,
      colorDetail: d.colorDetail ?? null,
      stock: d.stock,
      unitCost: Number(d.unitCost),
      minStock: d.minStock,
      stockStatus: calculateStockStatus(d.stock, d.minStock),
    }));
  }

  // ── Stock bajo ───────────────────────────────────────────────────────────

  async findLowStock(
    page?: number,
    limit?: number,
  ): Promise<{
    data: LowStockResponseDto[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const pageNumber = page ?? 1;
    const limitNumber = limit ?? 20;

    this.logger.log(`findLowStock page: ${pageNumber}, limit: ${limitNumber}`);

    const [details, total] = await this.detailRepo.findLowStock(
      pageNumber,
      limitNumber,
    );
    const totalPages = Math.ceil(total / limitNumber);

    const data: LowStockResponseDto[] = details.map((d) => ({
      id: d.id,
      sku: d.sku,
      size: d.size ?? null,
      color: d.color ?? null,
      material: d.material ?? null,
      colorBase: d.colorBase ?? null,
      colorDetail: d.colorDetail ?? null,
      stock: d.stock,
      unitCost: Number(d.unitCost),
      minStock: d.minStock,
      inventoryName: d.inventory?.productName ?? '',
      stockStatus: calculateStockStatus(d.stock, d.minStock),
    }));

    return {
      data,
      meta: { total, page: pageNumber, limit: limitNumber, totalPages },
    };
  }

  async findByProduct(productId: string): Promise<Inventory> {
    const inventory = await this.inventoryRepo.findOne({
      where: { productId },
    });
    if (!inventory) {
      throw new NotFoundException(
        `Inventario para producto ${productId} no encontrado`,
      );
    }
    return inventory;
  }

  // ── Movimientos ──────────────────────────────────────────────────────────

  async findMovements(
    query: QueryMovementsDto,
  ): Promise<PaginatedMovementsResponseDto> {
    const {
      search,
      dateFrom,
      dateTo,
      startDate,
      endDate,
      channel,
      responsibleUserId,
      productId,
      inventoryDetailId,
      productVariantId,
      branchId,
      referenceType,
      referenceId,
      type,
      movementType,
      page = 1,
      limit = 20,
    } = query;

    const effectiveDateFrom = startDate || dateFrom;
    const effectiveDateTo = endDate || dateTo;

    if (effectiveDateFrom && effectiveDateTo) {
      const from = new Date(effectiveDateFrom);
      const to = new Date(effectiveDateTo);
      if (isNaN(from.getTime()) || isNaN(to.getTime())) {
        throw new BadRequestException(
          'Formato de fecha inválido en filtros de fecha',
        );
      }
      if (from > to) {
        throw new BadRequestException(
          'La fecha inicial no puede ser posterior a la fecha final',
        );
      }
    }

    const skip = (page - 1) * limit;

    const qb = this.movementRepo
      .createQueryBuilder('m')
      .leftJoinAndSelect('m.product', 'product')
      .leftJoinAndSelect('m.createdBy', 'createdBy')
      .leftJoinAndSelect('m.inventoryDetail', 'inventoryDetail')
      // FIX: join siempre presente para poder resolver productName cuando
      // product es null (compra física sin producto publicado en e-commerce).
      .leftJoinAndSelect('inventoryDetail.inventory', 'inventory')
      .orderBy('m.createdAt', 'DESC');

    // FIX: búsqueda unificada usando el alias 'inventory' del join anterior.
    // Antes se añadía el join solo dentro del bloque if → alias 'inv' solo
    // estaba disponible cuando había búsqueda, lo que hacía imposible resolver
    // productName en el mapper para todos los movimientos.
    if (search?.trim()) {
      qb.andWhere(
        '(product.commercialName ILIKE :search OR inventory.productName ILIKE :search)',
        { search: `%${search.trim()}%` },
      );
    }

    if (effectiveDateFrom) {
      const from = effectiveDateFrom.includes('T')
        ? new Date(effectiveDateFrom)
        : new Date(`${effectiveDateFrom}T00:00:00.000Z`);
      qb.andWhere('m.createdAt >= :dateFrom', { dateFrom: from });
    }

    if (effectiveDateTo) {
      const to = effectiveDateTo.includes('T')
        ? new Date(effectiveDateTo)
        : new Date(`${effectiveDateTo}T23:59:59.999Z`);
      qb.andWhere('m.createdAt <= :dateTo', { dateTo: to });
    }

    if (channel) qb.andWhere('m.channel = :channel', { channel });
    if (responsibleUserId)
      qb.andWhere('m.createdById = :responsibleUserId', { responsibleUserId });
    if (productId) qb.andWhere('m.productId = :productId', { productId });
    if (inventoryDetailId)
      qb.andWhere('m.inventoryDetailId = :inventoryDetailId', {
        inventoryDetailId,
      });
    if (productVariantId)
      qb.andWhere('m.productVariantId = :productVariantId', {
        productVariantId,
      });
    if (branchId) qb.andWhere('m.branchId = :branchId', { branchId });
    if (referenceType)
      qb.andWhere('m.referenceType = :referenceType', { referenceType });
    if (referenceId)
      qb.andWhere('m.referenceId = :referenceId', { referenceId });

    const effectiveType = movementType || type;
    if (effectiveType) qb.andWhere('m.type = :type', { type: effectiveType });

    qb.skip(skip).take(limit);

    const [movements, total] = await qb.getManyAndCount();

    const data: MovementResponseDto[] = movements.map((m) => {
      // FIX: resolución de productName como campo estable de primer nivel.
      // Regla: usar product.commercialName cuando existe la relación product;
      // si product es null, usar inventoryDetail → inventory → productName.
      // Esto garantiza que ningún movimiento de compra muestre "—" en la tabla.
      const productName: string | null = m.product
        ? ((m.product as any).commercialName ?? null)
        : (m.inventoryDetail?.inventory?.productName ?? null);

      return {
        id: m.id,
        productName, // ← campo estable de primer nivel
        type: m.type,
        quantity: Number(m.quantity),
        stockBefore: Number(m.stockBefore),
        stockAfter: Number(m.stockAfter),
        beforeQuantity: Number(m.stockBefore),
        afterQuantity: Number(m.stockAfter),
        notes: m.notes,
        referenceId: m.referenceId,
        referenceType: m.referenceType ?? null,
        productVariantId: m.productVariantId ?? null,
        branchId: m.branchId ?? null,
        idempotencyKey: m.idempotencyKey ?? null,
        channel: m.channel,
        createdAt: m.createdAt
          ? m.createdAt.toISOString()
          : new Date().toISOString(),
        product: m.product
          ? {
              id: m.product.id,
              commercialName: (m.product as any).commercialName ?? '',
            }
          : null,
        createdBy: m.createdBy
          ? {
              id: m.createdBy.id,
              firstName: m.createdBy.firstName,
              lastName: m.createdBy.lastName,
            }
          : null,
        inventoryDetail: m.inventoryDetail
          ? {
              id: m.inventoryDetail.id,
              sku: m.inventoryDetail.sku,
              size: m.inventoryDetail.size ?? null,
              color: m.inventoryDetail.color ?? null,
              material: m.inventoryDetail.material ?? null,
              colorBase: m.inventoryDetail.colorBase ?? null,
              colorDetail: m.inventoryDetail.colorDetail ?? null,
            }
          : null,
      };
    });

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  // ── Ajuste manual de stock ───────────────────────────────────────────────

  /**
   * BE-FIX-INV-11: Ajuste manual de existencias blindado con aislamiento por sucursal,
   * motivos catalogados obligatorios, protección de stock comprometido en reservas
   * y control/aprobación por umbral configurable.
   */
  async adjustInventory(
    dto: AdjustInventoryDto,
    currentUser?: any,
  ): Promise<{
    status: 'APPLIED' | 'PENDING_APPROVAL';
    movement: InventoryMovement;
    requiresApproval?: boolean;
  }> {
    // 1. Validaciones previas de formato y obligatoriedad de catálogo
    if (!dto.reason || !Object.values(AdjustmentReason).includes(dto.reason)) {
      throw new BadRequestException(
        'El motivo del ajuste debe pertenecer al catálogo oficial (DAMAGED, SHRINKAGE, COUNT_CORRECTION, FOUND, EXPIRED, INTERNAL_USE)',
      );
    }

    if (
      !dto.notes ||
      typeof dto.notes !== 'string' ||
      dto.notes.trim().length < 5
    ) {
      throw new BadRequestException(
        'La justificación del ajuste es obligatoria y debe contener al menos 5 caracteres',
      );
    }

    if (
      !dto.quantity ||
      !Number.isInteger(dto.quantity) ||
      dto.quantity === 0
    ) {
      throw new BadRequestException(
        'La cantidad del ajuste debe ser un número entero diferente de cero (0)',
      );
    }

    if (!dto.inventoryDetailId && !dto.productVariantId && !dto.productId) {
      throw new BadRequestException(
        'Debe especificar un inventoryDetailId, productVariantId o productId para el ajuste',
      );
    }

    // 2. Comprobar idempotencia previa
    const idempotencyKey = dto.idempotencyKey?.trim();
    if (idempotencyKey) {
      const existing = await this.dataSource.manager.findOne(
        InventoryMovement,
        {
          where: { idempotencyKey },
        },
      );
      if (existing) {
        return {
          status: 'APPLIED',
          movement: existing,
        };
      }
    }

    // 3. Resolución de la entidad de inventario / detalle
    let detailId = dto.inventoryDetailId;
    let detail: InventoryDetail | null = null;
    let inventory: Inventory | null = null;

    if (!detailId && dto.productVariantId) {
      const variantConfig = await this.dataSource.manager.findOne(
        ProductVariantConfig,
        {
          where: { id: dto.productVariantId },
          relations: ['inventoryDetail'],
        },
      );
      if (variantConfig) {
        detailId = variantConfig.inventoryDetailId;
        detail = variantConfig.inventoryDetail;
      }
    }

    if (detailId) {
      if (!detail) {
        detail = await this.dataSource.manager.findOne(InventoryDetail, {
          where: { id: detailId },
          relations: ['inventory'],
        });
      }
      if (
        !detail &&
        typeof this.dataSource.manager.createQueryBuilder === 'function'
      ) {
        detail = await this.dataSource.manager
          .createQueryBuilder(InventoryDetail, 'd')
          .where('d.id = :id', { id: detailId })
          .getOne();
      }
    } else if (dto.productId) {
      inventory = await this.dataSource.manager.findOne(Inventory, {
        where: { productId: dto.productId },
        relations: ['details'],
      });
      if (inventory?.details?.length === 1) {
        detail = inventory.details[0];
        detailId = detail.id;
      }
    }

    if (!detail && !inventory) {
      throw new NotFoundException(
        `Variante o inventario con ID ${dto.inventoryDetailId || dto.productVariantId || dto.productId} no encontrado`,
      );
    }

    if (detail && !inventory) {
      inventory =
        detail.inventory ??
        (await this.dataSource.manager.findOne(Inventory, {
          where: { id: detail.inventoryId },
        }));
    }

    // 4. Aislamiento Estricto Multi-Sucursal (Tenant Isolation)
    const targetBranchId = detail?.branchId ?? dto.branchId ?? null;
    const userBranchId =
      currentUser?.branchId || currentUser?.assignedBranchId || null;
    const userRoles: string[] =
      currentUser?.roles || [currentUser?.rol].filter(Boolean) || [];
    const userPermissions: string[] = currentUser?.permissions || [];

    const isGlobalAdmin =
      userRoles.includes('ADMIN') ||
      userRoles.includes('SUPERADMIN') ||
      userPermissions.includes('*') ||
      userPermissions.includes('inventory:adjust:all-branches');

    if (
      !isGlobalAdmin &&
      userBranchId &&
      targetBranchId &&
      userBranchId !== targetBranchId
    ) {
      throw new ForbiddenException(
        `Acceso denegado: no tiene permisos para ajustar el inventario de la sucursal "${targetBranchId}" ajena a su asignación ("${userBranchId}")`,
      );
    }

    // 5. Regla de Umbral de Aprobación (Threshold Rule)
    const DEFAULT_THRESHOLD = 50;
    const isSupervisor =
      isGlobalAdmin ||
      userRoles.includes('SUPERVISOR') ||
      userPermissions.includes('inventory:adjust:supervisor') ||
      userPermissions.includes('inventory:adjust:approve') ||
      Boolean(dto.supervisorApprovedById);

    if (Math.abs(dto.quantity) > DEFAULT_THRESHOLD && !isSupervisor) {
      // Registrar solicitud pendiente de aprobación sin alterar existencias físicas
      const pendingMovement = this.dataSource.manager.create(
        InventoryMovement,
        {
          productId: inventory?.productId ?? dto.productId ?? null,
          inventoryDetailId: detail?.id ?? null,
          productVariantId: dto.productVariantId ?? null,
          type: MovementType.ADJUST,
          quantity: dto.quantity,
          stockBefore: detail
            ? Number(detail.stock)
            : Number(inventory?.stock ?? 0),
          stockAfter: detail
            ? Number(detail.stock)
            : Number(inventory?.stock ?? 0),
          notes: `[PENDING_APPROVAL] [MOTIVO: ${dto.reason}] ${dto.notes}`,
          channel: MovementChannel.TIENDA_FISICA,
          createdById: currentUser?.userId || currentUser?.id || null,
          branchId: targetBranchId,
          idempotencyKey: idempotencyKey ?? null,
        },
      );

      const savedPending = await this.dataSource.manager.save(
        InventoryMovement,
        pendingMovement,
      );

      return {
        status: 'PENDING_APPROVAL',
        movement: savedPending,
        requiresApproval: true,
      };
    }

    // 6. Ejecución transaccional atómica bajo orden canónico y protección de reservas
    return withDeadlockRetry(async () => {
      return this.dataSource.transaction(async (tx) => {
        // Bloqueo pesimista ordenado según jerarquía canónica
        const lockTargets: InventoryLockTarget[] = [
          {
            branchId: targetBranchId,
            inventoryId: inventory!.id,
            inventoryDetailId: detail?.id ?? null,
          },
        ];

        const { inventories: lockedInvs, details: lockedDetails } =
          await acquireCanonicalInventoryLocks(tx, lockTargets);

        const lockedInv = lockedInvs.get(inventory!.id) ?? inventory!;
        const lockedDetail = detail
          ? (lockedDetails.get(detail.id) ?? detail)
          : null;

        // 7. Protección de Reservas Activas ante Ajustes Negativos
        if (dto.quantity < 0 && lockedDetail) {
          const requestedReduction = Math.abs(dto.quantity);
          const now = new Date();
          let activeReserved = 0;

          try {
            const resQb = tx.createQueryBuilder(InventoryReservation, 'res');
            if (typeof resQb?.select === 'function') {
              const raw = await resQb
                .select('COALESCE(SUM(res.quantity), 0)', 'totalReserved')
                .where(
                  '(res.inventoryDetailId = :detailId OR (res.inventoryDetailId IS NULL AND res.variantId = :variantId))',
                  {
                    detailId: lockedDetail.id,
                    variantId: dto.productVariantId || lockedDetail.id,
                  },
                )
                .andWhere('res.status = :status', {
                  status: ReservationStatus.ACTIVE,
                })
                .andWhere('res.expiresAt > :now', { now })
                .getRawOne();
              activeReserved = Math.max(
                0,
                parseInt(String(raw?.totalReserved ?? '0'), 10) || 0,
              );
            }
          } catch {
            activeReserved = 0;
          }

          const currentStock = Number(lockedDetail.stock ?? 0);
          const availableStock = currentStock - activeReserved;

          const hasOverridePermission =
            userPermissions.includes('*') ||
            userPermissions.includes('inventory:override-reservations') ||
            userPermissions.includes('inventory:admin:cancel-reservations');

          if (requestedReduction > availableStock && !hasOverridePermission) {
            throw new ConflictException({
              code: 'INSUFFICIENT_UNCOMMITTED_STOCK',
              message: `El ajuste negativo de ${requestedReduction} unidades supera el stock disponible sin comprometer (${availableStock}). Existen ${activeReserved} unidades comprometidas en reservas activas.`,
              details: {
                currentStock,
                activeReserved,
                availableStock,
                requestedReduction,
              },
            });
          }
        }

        let stockBefore = 0;
        let stockAfter = 0;

        if (lockedDetail) {
          stockBefore = Number(lockedDetail.stock ?? 0);
          stockAfter = stockBefore + dto.quantity;
          if (stockAfter < 0) {
            throw new BadRequestException(
              `Stock insuficiente en variante ${lockedDetail.sku}. Disponible: ${stockBefore}, solicitado: ${dto.quantity}`,
            );
          }
          lockedDetail.stock = stockAfter;
          await tx.save(InventoryDetail, lockedDetail);

          // Sincronizar inventario padre
          await syncInventoryStockAndProduct(lockedInv.id, tx);
        } else {
          stockBefore = Number(lockedInv.stock ?? 0);
          stockAfter = stockBefore + dto.quantity;
          if (stockAfter < 0) {
            throw new BadRequestException(
              `Stock insuficiente en producto ${lockedInv.productName}. Disponible: ${stockBefore}, solicitado: ${dto.quantity}`,
            );
          }
          lockedInv.stock = stockAfter;
          if (lockedInv.stock <= 0) {
            lockedInv.status = InventoryStatus.OUT_OF_STOCK;
          }
          await tx.save(Inventory, lockedInv);
        }

        // 8. Registro inmutable en el ledger (InventoryMovement)
        const movement = tx.create(InventoryMovement, {
          productId: lockedInv.productId ?? dto.productId ?? null,
          inventoryDetailId: lockedDetail?.id ?? null,
          productVariantId: dto.productVariantId ?? null,
          type: MovementType.ADJUST,
          quantity: dto.quantity,
          stockBefore,
          stockAfter,
          notes: `[MOTIVO: ${dto.reason}] ${dto.notes}`,
          channel: MovementChannel.TIENDA_FISICA,
          createdById: currentUser?.userId || currentUser?.id || null,
          branchId: targetBranchId,
          idempotencyKey: idempotencyKey ?? null,
        });

        const savedMovement = await tx.save(InventoryMovement, movement);

        if (this.eventsPublisher && lockedInv) {
          this.eventsPublisher.publishAvailabilityUpdated(
            new InventoryAvailabilityUpdatedEvent({
              inventoryId: lockedInv.id,
              productId: lockedInv.productId ?? dto.productId ?? null,
              productVariantId: lockedDetail?.id || null,
              branchId: targetBranchId,
              quantity: Math.abs(dto.quantity),
              reservedStock: Number(lockedInv.reserved || 0),
              reason: 'STOCK_ADJUSTED',
            }),
          );
        }

        return {
          status: 'APPLIED',
          movement: savedMovement,
        };
      });
    });
  }

  async adjust(
    dto: AdjustStockDto,
    userId: string,
  ): Promise<InventoryMovement> {
    // BE-FIX-INV-07: Bloqueo de mutaciones manuales no auditadas en existencias reservadas
    if ((dto as any).reserved !== undefined) {
      throw new BadRequestException(
        'Modificación manual no permitida: el contador de reservas está blindado y solo puede alterarse mediante reservas trazables asociadas a órdenes.',
      );
    }

    // Se debe proporcionar al menos uno de los dos identificadores
    if (!dto.productId && !dto.inventoryDetailId) {
      throw new BadRequestException(
        'Debe proporcionar productId o inventoryDetailId para realizar un ajuste',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      let inventory: Inventory | null = null;

      // ── CORREGIDO: si viene productId, buscar por él; si no, buscar por detail ─
      if (dto.productId) {
        inventory = await manager
          .createQueryBuilder(Inventory, 'inv')
          .setLock('pessimistic_write')
          .where('inv.productId = :productId', { productId: dto.productId })
          .getOne();

        if (!inventory) {
          throw new NotFoundException(
            `Inventario para producto ${dto.productId} no encontrado`,
          );
        }
        const stockBefore = Number(inventory.stock);
        const stockAfter = stockBefore + Number(dto.quantity);

        if (stockAfter < 0) {
          throw new BadRequestException(
            `Stock insuficiente. Disponible: ${stockBefore}, solicitado: ${dto.quantity}`,
          );
        }
        (inventory as any)._stockBeforeAdjust = stockBefore;
      }

      if (dto.inventoryDetailId) {
        const detail = await manager
          .createQueryBuilder(InventoryDetail, 'd')
          .setLock('pessimistic_write')
          .where('d.id = :id', { id: dto.inventoryDetailId })
          .getOne();

        if (!detail) {
          throw new NotFoundException(
            `Variante con ID ${dto.inventoryDetailId} no encontrada`,
          );
        }

        const detailBefore = Number(detail.stock);
        const detailAfter = detailBefore + Number(dto.quantity);

        if (detailAfter < 0) {
          throw new BadRequestException(
            `Stock insuficiente en variante ${detail.sku}. Disponible: ${detailBefore}, solicitado: ${dto.quantity}`,
          );
        }

        detail.stock = detailAfter;
        await manager.save(InventoryDetail, detail);

        // Si no se resolvió el inventario por productId, buscarlo por el detail
        if (!inventory) {
          inventory = await manager.findOne(Inventory, {
            where: { id: detail.inventoryId },
          });
        }
      }

      // Recalcular stock del inventario principal
      if (inventory) {
        if (dto.inventoryDetailId) {
          await this.recalcAndSaveInventoryStock(inventory.id, manager);
          inventory =
            (await manager.findOne(Inventory, {
              where: { id: inventory.id },
            })) ?? inventory;
        } else {
          inventory.stock = Number(inventory.stock) + Number(dto.quantity);
          inventory.status =
            inventory.stock <= 0
              ? InventoryStatus.OUT_OF_STOCK
              : InventoryStatus.ACTIVE;
          await manager.save(Inventory, inventory);
        }

        if (inventory.status === InventoryStatus.OUT_OF_STOCK) {
          await this.checkAndPauseProductsOnOutOfStock(
            inventory.id,
            InventoryStatus.OUT_OF_STOCK,
            manager,
          );
        }

        this.checkAndEmitStockEvents(inventory);
      }

      // Registrar movimiento
      const movement = manager.create(InventoryMovement, {
        // ── CORREGIDO: productId es nullable ─────────────────────────────────
        productId: dto.productId ?? null,
        inventoryDetailId: dto.inventoryDetailId ?? null,
        type: dto.type,
        quantity: dto.quantity,
        stockBefore: inventory
          ? Number((inventory as any)._stockBeforeAdjust ?? inventory.stock)
          : 0,
        stockAfter: inventory ? Number(inventory.stock) : 0,
        notes: dto.notes ?? null,
        referenceId: dto.referenceId ?? null,
        channel: dto.channel ?? MovementChannel.TIENDA_FISICA,
        createdById: userId,
      });

      const saved = await manager.save(InventoryMovement, movement);

      if (this.eventsPublisher && inventory) {
        this.eventsPublisher.publishAvailabilityUpdated(
          new InventoryAvailabilityUpdatedEvent({
            inventoryId: inventory.id,
            productId: inventory.productId ?? dto.productId ?? null,
            productVariantId: dto.inventoryDetailId || null,
            quantity: Math.abs(dto.quantity),
            reservedStock: Number(inventory.reserved || 0),
            reason: 'STOCK_ADJUSTED',
          }),
        );
      }

      return saved;
    });
  }

  // ── Recepción de compras (método legacy, mantener por compatibilidad) ─────

  async applyPurchaseReceipt(
    items: {
      productId: string;
      quantity: number;
      inventoryDetailId?: string;
    }[],
    purchaseId: string,
    userId: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // Optimización N1-04: Batch lookup y guardado en lote masivo
      const productIds = items.map((i) => i.productId);
      const existingInventories = manager.find
        ? await manager.find(Inventory, {
            where: { productId: In(productIds) },
          })
        : ((
            await Promise.all(
              productIds.map((pId) =>
                manager.findOne(Inventory, { where: { productId: pId } }),
              ),
            )
          ).filter(Boolean) as Inventory[]);
      const inventoryMap = new Map(
        existingInventories.map((inv) => [inv.productId, inv]),
      );

      const inventoriesToSave: Inventory[] = [];
      const movementsToSave: InventoryMovement[] = [];

      for (const item of items) {
        let inventory = inventoryMap.get(item.productId);

        if (!inventory) {
          inventory = manager.create(Inventory, {
            productId: item.productId,
            stock: 0,
            reserved: 0,
          });
          inventoryMap.set(item.productId, inventory);
        }

        const stockBefore = Number(inventory.stock);
        const stockAfter = stockBefore + Number(item.quantity);

        inventory.stock = stockAfter;
        inventoriesToSave.push(inventory);

        const movement = manager.create(InventoryMovement, {
          productId: item.productId,
          inventoryDetailId: item.inventoryDetailId ?? null,
          type: MovementType.IN,
          quantity: item.quantity,
          stockBefore,
          stockAfter,
          notes: 'Recepción de orden de compra',
          referenceId: purchaseId,
          channel: MovementChannel.TIENDA_FISICA,
          createdById: userId,
        });

        movementsToSave.push(movement);
      }

      if (inventoriesToSave.length > 0) {
        await manager.save(Inventory, inventoriesToSave);
      }
      if (movementsToSave.length > 0) {
        await manager.save(InventoryMovement, movementsToSave);
      }
    });
  }

  // ── Inicializar inventario para un producto nuevo ─────────────────────────

  async initForProduct(productId: string): Promise<Inventory> {
    const existing = await this.inventoryRepo.findOne({ where: { productId } });
    if (existing) return existing;

    const inventory = this.inventoryRepo.create({
      productId,
      stock: 0,
      reserved: 0,
    });
    return this.inventoryRepo.save(inventory);
  }

  // ── Métodos internos para PurchasesModule ────────────────────────────────

  /**
   * Crea y persiste un nuevo inventario dentro de la transacción proporcionada.
   * Uso exclusivo del PurchasesModule.
   */
  async createInventory(
    data: CreateInventoryInternalDto,
    manager: EntityManager,
  ): Promise<Inventory> {
    this.logger.log(`createInventory interno para: ${data.productName}`);

    if (data.purchaseId && !isUUID(data.purchaseId)) {
      throw new BadRequestException('purchase_id debe ser un UUID válido');
    }
    if (data.supplierId && !isUUID(data.supplierId)) {
      throw new BadRequestException('supplier_id debe ser un UUID válido');
    }

    const inventory = manager.create(Inventory, data);
    return manager.save(Inventory, inventory);
  }

  /**
   * Crea y persiste una variante dentro de la transacción proporcionada.
   * Uso exclusivo del PurchasesModule.
   */
  async createInventoryDetail(
    inventoryId: string,
    data: CreateInventoryDetailInternalDto,
    manager: EntityManager,
  ): Promise<InventoryDetail> {
    this.logger.log(
      `createInventoryDetail SKU: ${data.sku} para inventario: ${inventoryId}`,
    );

    if (data.purchaseItemId && !isUUID(data.purchaseItemId)) {
      throw new BadRequestException('purchase_item_id debe ser un UUID válido');
    }

    // RN-I-008: unicidad de SKU
    const existingSku = await manager.findOne(InventoryDetail, {
      where: { sku: data.sku },
    });
    if (existingSku) {
      this.logger.warn(`[RN-I-008] SKU duplicado: ${data.sku}`);
      throw new ConflictException(`El SKU ${data.sku} ya está registrado`);
    }

    const detail = manager.create(InventoryDetail, { ...data, inventoryId });
    return manager.save(InventoryDetail, detail);
  }

  /**
   * Actualiza el stock de una variante dentro de una transacción.
   * Aplica RN-I-003 con bloqueo pesimista para evitar stock negativo.
   * Uso exclusivo del PurchasesModule.
   */
  async updateStock(
    inventoryDetailId: string,
    delta: number,
    manager: EntityManager,
  ): Promise<void> {
    if (delta > 0) {
      this.logger.log(`+${delta} stock para variante ${inventoryDetailId}`);
      await manager.increment(
        InventoryDetail,
        { id: inventoryDetailId },
        'stock',
        delta,
      );
      return;
    }

    if (delta < 0) {
      this.logger.log(`${delta} stock para variante ${inventoryDetailId}`);

      const detail = await manager
        .createQueryBuilder(InventoryDetail, 'detail')
        .setLock('pessimistic_write')
        .where('detail.id = :id', { id: inventoryDetailId })
        .getOne();

      if (!detail) {
        throw new NotFoundException(
          `Detalle de inventario con ID ${inventoryDetailId} no encontrado`,
        );
      }

      const newStock = Number(detail.stock) + delta;

      // RN-I-003
      if (newStock < 0) {
        this.logger.warn(
          `[RN-I-003] Stock insuficiente para variante ${inventoryDetailId}. Actual: ${detail.stock}, delta: ${delta}`,
        );
        throw new ConflictException(
          'Stock insuficiente para ejecutar esta operación',
        );
      }

      detail.stock = newStock;
      await manager.save(InventoryDetail, detail);

      if (detail.inventoryId) {
        // Recalcular y pausar si queda sin stock
        await this.recalcAndSaveInventoryStock(detail.inventoryId, manager);
        const inventory = await manager.findOne(Inventory, {
          where: { id: detail.inventoryId },
        });
        if (inventory?.status === InventoryStatus.OUT_OF_STOCK) {
          await this.checkAndPauseProductsOnOutOfStock(
            inventory.id,
            InventoryStatus.OUT_OF_STOCK,
            manager,
          );
        }
      }
    }
  }

  // ── Helpers privados ─────────────────────────────────────────────────────

  /**
   * Sincroniza stock, mínimo, estado del inventario y disponibilidad del producto.
   * La implementación es compartida con PurchasesService.
   */
  private async recalcAndSaveInventoryStock(
    inventoryId: string,
    manager: EntityManager,
  ): Promise<void> {
    await syncInventoryStockAndProduct(inventoryId, manager);
  }

  async releaseOrderReservations(
    orderId: string,
    manager?: EntityManager,
  ): Promise<{ releasedCount: number }> {
    const em = manager ?? this.dataSource.manager;

    return withDeadlockRetry(async () => {
      return em.transaction(async (tx) => {
        // Buscar reservas de la orden en orden determinista por id
        const reservations = await tx
          .createQueryBuilder(InventoryReservation, 'res')
          .setLock('pessimistic_write')
          .where('res.orderId = :orderId', { orderId })
          .orderBy('res.id', 'ASC')
          .getMany();

        if (!reservations || reservations.length === 0) {
          return { releasedCount: 0 };
        }

        let releasedCount = 0;

        // BE-FIX-INV-10: Pre-bloquear inventarios padre en orden determinista ASC por id
        const distinctInvIds = [
          ...new Set(
            reservations
              .filter(
                (r) => r.status === ReservationStatus.ACTIVE && r.inventoryId,
              )
              .map((r) => r.inventoryId),
          ),
        ].sort();

        const invMap = new Map<string, Inventory>();
        for (const invId of distinctInvIds) {
          let inv: Inventory | null = null;
          if (typeof tx.createQueryBuilder === 'function') {
            inv = await tx
              .createQueryBuilder(Inventory, 'inv')
              .setLock('pessimistic_write')
              .where('inv.id = :id', { id: invId })
              .getOne();
          } else if (typeof tx.findOne === 'function') {
            inv = await tx.findOne(Inventory, { where: { id: invId } });
          }
          if (inv) invMap.set(inv.id, inv);
        }

        for (const res of reservations) {
          if (res.status === ReservationStatus.RELEASED) {
            // Idempotencia: Si ya fue liberada, no realizar cambios adicionales
            continue;
          }

          if (res.status === ReservationStatus.CONSUMED) {
            // Si ya fue consumida definitivamente, impedir su liberación
            throw new BadRequestException(
              `La reserva ${res.id} ya fue consumida y no puede ser liberada`,
            );
          }

          if (res.status === ReservationStatus.ACTIVE) {
            const inventory = res.inventoryId
              ? invMap.get(res.inventoryId)
              : null;

            if (inventory) {
              const currentReserved = Number(inventory.reserved || 0);
              inventory.reserved = Math.max(0, currentReserved - res.quantity);
              await tx.save(Inventory, inventory);
            }

            res.status = ReservationStatus.RELEASED;
            await tx.save(InventoryReservation, res);
            releasedCount++;

            // Registrar movimiento Kardex de liberación de reserva
            const movement = tx.create(InventoryMovement, {
              type: MovementType.IN,
              quantity: res.quantity,
              stockBefore: inventory ? Number(inventory.stock) : 0,
              stockAfter: inventory ? Number(inventory.stock) : 0,
              notes: `Liberación idempotente de reserva para orden ${orderId}`,
              referenceId: orderId,
              channel: MovementChannel.ECOMMERCE,
              productId: res.productId,
            });
            await tx.save(InventoryMovement, movement);
          }
        }

        return { releasedCount };
      });
    });
  }
}
