import {
  Injectable,
  NotFoundException,
  BadRequestException,
  UnprocessableEntityException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import { InventoryDetail } from '../entities/inventory-detail.entity';
import { Inventory } from '../entities/inventory.entity';
import { InventoryReservation } from '../entities/inventory-reservation.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import {
  InventoryAvailabilityQuery,
  InventoryAvailabilityResult,
  CreateStockReservationDto,
  ReservationReleaseResult,
  AmbiguousHistoricalReservationReport,
  ReservationExpirationResult,
  InventoryReconciliationItem,
  InventoryReconciliationResult,
  InventoryDriftReport,
  BatchNetAvailabilityQuery,
  VariantNetAvailabilityResult,
  ProductNetAvailabilityResult,
} from '../interfaces/inventory-availability.interface';
import { InsufficientStockException } from '../exceptions/insufficient-stock.exception';
import { InventoryEventsPublisherService } from './inventory-events-publisher.service';
import { InventoryAvailabilityUpdatedEvent } from '../events/inventory-availability-updated.event';
import { Order } from '../../orders/entities/order.entity';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import { Payment } from '../../payments/entities/payment.entity';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { PaymentAttempt } from '../../payments/entities/payment-attempt.entity';
import { PaymentAttemptStatus } from '../../payments/enums/payment-attempt-status.enum';
import { RESERVATION_CONFIG } from '../config/reservation.config';

@Injectable()
export class InventoryAvailabilityService {
  private readonly logger = new Logger(InventoryAvailabilityService.name);

  constructor(
    @InjectRepository(InventoryDetail)
    private readonly detailRepo: Repository<InventoryDetail>,
    @InjectRepository(InventoryReservation)
    private readonly reservationRepo: Repository<InventoryReservation>,
    @InjectRepository(ProductVariantConfig)
    private readonly variantConfigRepo: Repository<ProductVariantConfig>,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly eventsPublisher?: InventoryEventsPublisherService,
  ) {}

  /**
   * BE-FIX-FAV-03: Centraliza el cálculo de disponibilidad comercial
   * ('IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK') según las reglas del dominio de inventario.
   *
   * Reglas de negocio:
   * - OUT_OF_STOCK: stock <= 0
   * - LOW_STOCK: stock > 0 && stock <= minStock
   * - IN_STOCK: stock > minStock
   *
   * @param stock - Cantidad de stock neto o físico disponible.
   * @param minStock - Umbral de stock mínimo configurado.
   * @throws BadRequestException si stock o minStock son null, undefined o NaN (rechazo de null ambiguos).
   */
  public static calculateAvailabilityStatus(
    stock: number | null | undefined,
    minStock: number | null | undefined,
  ): 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' {
    if (stock === null || stock === undefined || Number.isNaN(Number(stock))) {
      throw new BadRequestException(
        'El campo stock es requerido y no puede ser null, undefined o NaN para calcular availabilityStatus',
      );
    }
    if (
      minStock === null ||
      minStock === undefined ||
      Number.isNaN(Number(minStock))
    ) {
      throw new BadRequestException(
        'El campo minStock es requerido y no puede ser null, undefined o NaN para calcular availabilityStatus',
      );
    }

    const numericStock = Number(stock);
    const numericMinStock = Number(minStock);

    if (numericStock <= 0) {
      return 'OUT_OF_STOCK';
    }
    if (numericStock <= numericMinStock) {
      return 'LOW_STOCK';
    }
    return 'IN_STOCK';
  }

  public calculateAvailabilityStatus(
    stock: number | null | undefined,
    minStock: number | null | undefined,
  ): 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' {
    return InventoryAvailabilityService.calculateAvailabilityStatus(
      stock,
      minStock,
    );
  }

  /**
   * Consulta centralizada de disponibilidad neta por variante y sucursal.
   * Fórmula inmutable: disponible = MAX(0, stockFisico - reservasActivasNoConsumidas)
   */
  async getNetAvailability(
    query: InventoryAvailabilityQuery,
    manager?: EntityManager,
    lockForUpdate = false,
  ): Promise<InventoryAvailabilityResult> {
    const { productId, branchId } = query;
    const variantId = query.productVariantId || query.variantId;

    // 1. Validación de identificadores
    if (!productId || !isUUID(productId)) {
      throw new BadRequestException(
        'El productId proporcionado no es un UUID válido',
      );
    }
    if (!variantId || !isUUID(variantId)) {
      throw new UnprocessableEntityException(
        'Se requiere un variantId/productVariantId específico y válido para evaluar la disponibilidad',
      );
    }
    if (branchId && !isUUID(branchId)) {
      throw new BadRequestException(
        'El branchId proporcionado no es un UUID válido',
      );
    }

    const em = manager ?? this.dataSource.manager;

    // 2. Resolver configuración de variante y detalle físico
    const variantConfigQb = em
      .createQueryBuilder(ProductVariantConfig, 'pvc')
      .leftJoinAndSelect('pvc.product', 'prod')
      .leftJoinAndSelect('pvc.inventoryDetail', 'detail')
      .where('pvc.id = :variantId', { variantId })
      .andWhere('pvc.productId = :productId', { productId });

    const variantConfig = await variantConfigQb.getOne();

    if (!variantConfig) {
      throw new NotFoundException(
        `Variante ${variantId} no encontrada para el producto ${productId}`,
      );
    }

    // 3. Validación de estado comercial y bajas lógicas (Soft-delete)
    const product = variantConfig.product;
    if (!product || product.deletedAt !== null) {
      throw new UnprocessableEntityException({
        code: 'PRODUCT_DELETED_OR_INACTIVE',
        message:
          'El producto asociado a la variante ha sido eliminado lógicamente',
        details: { productId, variantId },
      });
    }

    if (product.status !== ProductStatus.ACTIVE) {
      throw new UnprocessableEntityException({
        code: 'PRODUCT_NOT_ACTIVE',
        message:
          'El producto asociado a la variante no se encuentra en estado ACTIVE',
        details: { productId, variantId, status: product.status },
      });
    }

    // 4. Obtener detalle físico con o sin bloqueo pesimista
    let detail = variantConfig.inventoryDetail;
    if (lockForUpdate) {
      const lockedDetail = await em
        .createQueryBuilder(InventoryDetail, 'd')
        .setLock('pessimistic_write')
        .where('d.id = :detailId', {
          detailId: variantConfig.inventoryDetailId,
        })
        .getOne();

      if (!lockedDetail) {
        throw new NotFoundException(
          `Detalle de inventario ${variantConfig.inventoryDetailId} no encontrado para bloqueo`,
        );
      }
      detail = lockedDetail;
    }

    if (!detail) {
      throw new UnprocessableEntityException({
        code: 'INVENTORY_DETAIL_MISSING',
        message:
          'La variante no tiene asignado un registro de inventario físico válido',
        details: { variantId },
      });
    }

    // Si se especifica sucursal y la sucursal del detalle no coincide, stock es 0
    if (branchId && detail.branchId && detail.branchId !== branchId) {
      return {
        productId,
        variantId,
        productVariantId: variantConfig.id,
        inventoryDetailId: detail.id,
        sku: detail.sku,
        size: detail.size ?? '',
        color: detail.color ?? '',
        branchId,
        physicalStock: 0,
        reservedStock: 0,
        availableStock: 0,
        isAvailable: false,
        status: 'OUT_OF_STOCK',
        asOf: new Date().toISOString(),
      };
    }

    // 5. Consolidación estricta de reservas comprometidas:
    // Solo activas y vigentes: status = 'ACTIVE' AND expires_at > NOW(), excluyendo ambiguas
    const now = new Date();
    const reservationQb = em
      .createQueryBuilder(InventoryReservation, 'res')
      .select('COALESCE(SUM(res.quantity), 0)', 'totalReserved')
      .where(
        '(res.inventoryDetailId = :detailId OR res.productVariantId = :variantId OR (res.inventoryDetailId IS NULL AND res.variantId = :variantId))',
        {
          detailId: detail.id,
          variantId: variantConfig.id,
        },
      )
      .andWhere('res.status = :activeStatus', {
        activeStatus: ReservationStatus.ACTIVE,
      })
      .andWhere('res.isAmbiguous = false')
      .andWhere('res.expiresAt > :now', { now });

    if (branchId) {
      reservationQb.andWhere(
        '(res.branchId = :branchId OR res.branchId IS NULL)',
        {
          branchId,
        },
      );
    }

    const rawReservations = await reservationQb.getRawOne();
    const reservedStock = Math.max(
      0,
      parseInt(String(rawReservations?.totalReserved ?? '0'), 10) || 0,
    );

    // 6. Aplicar fórmula canónica de disponibilidad neta
    const physicalStock = Number(detail.stock ?? 0);
    // Si el stock físico es negativo (heredado), la disponibilidad es 0 sin permitir nuevas reservas
    const availableStock = Math.max(0, physicalStock - reservedStock);
    const isAvailable = availableStock > 0;

    const status = InventoryAvailabilityService.calculateAvailabilityStatus(
      availableStock,
      Number(detail.minStock ?? 5),
    );

    return {
      productId,
      variantId: variantConfig.id,
      productVariantId: variantConfig.id,
      inventoryDetailId: detail.id,
      sku: detail.sku,
      size: detail.size ?? '',
      color: detail.color ?? '',
      branchId: branchId ?? detail.branchId ?? null,
      physicalStock,
      reservedStock,
      availableStock,
      isAvailable,
      status,
      asOf: now.toISOString(),
    };
  }

  /**
   * BE-FIX-INV-14: Consulta masiva y agregada en una sola query por lotes (sin N+1).
   * Calcula para cada variante: netStock = MAX(0, physicalStock - activeReservations)
   */
  async getBatchNetAvailability(
    query: BatchNetAvailabilityQuery,
  ): Promise<Map<string, VariantNetAvailabilityResult>> {
    const variantIds = query.variantIds || query.productVariantIds || [];
    const productIds = query.productIds || [];
    const branchId = query.branchId || null;

    if (variantIds.length === 0 && productIds.length === 0) {
      return new Map();
    }

    const qb = this.dataSource
      .createQueryBuilder()
      .select('pvc.id', 'variantId')
      .addSelect('pvc.productId', 'productId')
      .addSelect('detail.id', 'inventoryDetailId')
      .addSelect('detail.sku', 'sku')
      .addSelect('COALESCE(detail.branchId, inv.branchId)', 'branchId')
      .addSelect('COALESCE(detail.stock, 0)', 'physicalStock')
      .addSelect('COALESCE(pvc.minStock, detail.minStock, 0)', 'minStock')
      .addSelect('COALESCE(res.total_reserved, 0)', 'activeReservations')
      .addSelect(
        'GREATEST(0, COALESCE(detail.stock, 0) - COALESCE(res.total_reserved, 0))',
        'netStock',
      )
      .from(ProductVariantConfig, 'pvc')
      .innerJoin(InventoryDetail, 'detail', 'detail.id = pvc.inventoryDetailId')
      .innerJoin(Inventory, 'inv', 'inv.id = detail.inventoryId')
      .leftJoin(
        (subQuery) =>
          subQuery
            .select('r.inventoryDetailId', 'inventory_detail_id')
            .addSelect('SUM(r.quantity)', 'total_reserved')
            .from(InventoryReservation, 'r')
            .where('r.status = :activeStatus', {
              activeStatus: ReservationStatus.ACTIVE,
            })
            .andWhere('r.expiresAt > NOW()')
            .groupBy('r.inventoryDetailId'),
        'res',
        'res.inventory_detail_id = detail.id',
      );

    if (variantIds.length > 0) {
      qb.andWhere('pvc.id IN (:...variantIds)', { variantIds });
    }
    if (productIds.length > 0) {
      qb.andWhere('pvc.productId IN (:...productIds)', { productIds });
    }
    if (branchId) {
      qb.andWhere('(detail.branchId = :branchId OR inv.branchId = :branchId)', {
        branchId,
      });
    }

    const rawRows = await qb.getRawMany();
    const resultMap = new Map<string, VariantNetAvailabilityResult>();

    for (const row of rawRows) {
      const physicalStock = Number(row.physicalStock || 0);
      const minStock = Number(row.minStock || 0);
      const activeReservations = Number(row.activeReservations || 0);
      const netStock = Math.max(0, physicalStock - activeReservations);
      const isAvailable = netStock > 0;
      const stockStatus =
        InventoryAvailabilityService.calculateAvailabilityStatus(
          netStock,
          minStock,
        );

      resultMap.set(row.variantId, {
        variantId: row.variantId,
        productId: row.productId,
        inventoryDetailId: row.inventoryDetailId,
        sku: row.sku,
        branchId: row.branchId || null,
        physicalStock,
        minStock,
        activeReservations,
        netStock,
        isAvailable,
        stockStatus,
      });
    }

    return resultMap;
  }

  /**
   * BE-FIX-INV-14: Calcula la disponibilidad agregada de productos completos
   * donde totalNetStock = SUM(variant.netStock) de sus variantes activas.
   */
  async getBatchProductAvailability(
    productIds: string[],
    branchId?: string | null,
  ): Promise<Map<string, ProductNetAvailabilityResult>> {
    if (!productIds || productIds.length === 0) {
      return new Map();
    }

    const variantAvailabilityMap = await this.getBatchNetAvailability({
      productIds,
      branchId,
    });

    const productMap = new Map<string, ProductNetAvailabilityResult>();

    for (const pId of productIds) {
      productMap.set(pId, {
        productId: pId,
        branchId: branchId || null,
        totalNetStock: 0,
        totalPhysicalStock: 0,
        totalActiveReservations: 0,
        inStock: false,
        availability: 'OUT_OF_STOCK',
        variants: [],
      });
    }

    for (const variant of variantAvailabilityMap.values()) {
      const prodResult = productMap.get(variant.productId);
      if (prodResult) {
        prodResult.variants.push(variant);
        prodResult.totalNetStock += variant.netStock;
        prodResult.totalPhysicalStock += variant.physicalStock;
        prodResult.totalActiveReservations += variant.activeReservations;
      }
    }

    for (const prodResult of productMap.values()) {
      prodResult.inStock = prodResult.totalNetStock > 0;
      const totalMin = prodResult.variants.reduce(
        (acc, v) => acc + v.minStock,
        0,
      );
      prodResult.availability =
        InventoryAvailabilityService.calculateAvailabilityStatus(
          prodResult.totalNetStock,
          totalMin,
        );
    }

    return productMap;
  }

  /**
   * Crea una reserva atómica con aislamiento estricto por variante y bloqueo pesimista.
   * BE-FIX-INV-02: Bloquea intentos de crear reservas sin variante cuando el producto tiene variantes registradas.
   */
  async reserveStock(
    dto: CreateStockReservationDto,
    manager?: EntityManager,
  ): Promise<InventoryReservation> {
    const { orderId, orderItemId, productId, quantity, expiresAt, branchId } =
      dto;
    const variantId = dto.productVariantId || dto.variantId;

    if (!quantity || quantity <= 0) {
      throw new BadRequestException(
        'La cantidad a reservar debe ser un entero positivo',
      );
    }
    if (!orderId || !isUUID(orderId)) {
      throw new BadRequestException('El orderId debe ser un UUID v4 válido');
    }
    if (!productId || !isUUID(productId)) {
      throw new BadRequestException('El productId debe ser un UUID v4 válido');
    }

    let availabilityEventToPublish: InventoryAvailabilityUpdatedEvent | null =
      null;

    const runInTransaction = async (tx: EntityManager) => {
      // 1. BE-FIX-INV-02: Bloqueo de reservas genéricas sobre productos multivariante
      if (!variantId || !isUUID(variantId)) {
        const variantCount = await tx.count(ProductVariantConfig, {
          where: { productId },
        });

        if (variantCount > 0) {
          throw new UnprocessableEntityException({
            code: 'VARIANT_REQUIRED_FOR_MULTIVARIANT_PRODUCT',
            message:
              'No es posible crear una reserva genérica a nivel de producto cuando este dispone de variantes registradas',
            details: { productId, variantCount },
          });
        }

        throw new UnprocessableEntityException(
          'Se requiere una variante específica válida (productVariantId) para reservar stock',
        );
      }

      // 2. Obtener disponibilidad neta con SELECT FOR UPDATE sobre el detalle de la variante
      const availability = await this.getNetAvailability(
        { productId, variantId, productVariantId: variantId, branchId },
        tx,
        true, // Bloqueo pesimista exclusivo
      );

      // 3. Validar que la disponibilidad neta soporte la reserva solicitada
      if (availability.availableStock < quantity) {
        throw new InsufficientStockException(
          `Stock insuficiente para la variante "${availability.sku}". Disponibles: ${availability.availableStock}, Solicitadas: ${quantity}`,
          {
            variantId,
            productVariantId: availability.productVariantId,
            sku: availability.sku,
            requestedQuantity: quantity,
            availableStock: availability.availableStock,
            physicalStock: availability.physicalStock,
            reservedStock: availability.reservedStock,
          },
        );
      }

      // 4. Crear el registro persistido de reserva vinculado a la variante exacta
      const reservation = tx.create(InventoryReservation, {
        orderId,
        orderItemId: orderItemId ?? null,
        productId,
        productVariantId: availability.productVariantId,
        variantId: availability.productVariantId,
        inventoryDetailId: availability.inventoryDetailId,
        branchId: availability.branchId,
        sku: availability.sku,
        quantity,
        status: ReservationStatus.ACTIVE,
        expiresAt,
        isAmbiguous: false,
        inventoryId: (
          await tx.findOneOrFail(InventoryDetail, {
            where: { id: availability.inventoryDetailId },
            select: ['inventoryId'],
          })
        ).inventoryId,
      });

      const savedReservation = await tx.save(InventoryReservation, reservation);

      // 5. Adquirir bloqueo pesimista ordenado sobre la tabla padre inventories y sincronizar contador
      let parentInventory: Inventory | null = null;
      try {
        const invQb = tx.createQueryBuilder
          ? tx.createQueryBuilder(Inventory, 'inv')
          : null;
        if (invQb && typeof invQb.setLock === 'function') {
          parentInventory = await invQb
            .setLock('pessimistic_write')
            .where('inv.id = :id', { id: savedReservation.inventoryId })
            .getOne();
        } else if (typeof tx.findOne === 'function') {
          parentInventory = await tx.findOne(Inventory, {
            where: { id: savedReservation.inventoryId },
          });
        }
      } catch {
        if (typeof tx.findOne === 'function') {
          parentInventory = await tx.findOne(Inventory, {
            where: { id: savedReservation.inventoryId },
          });
        }
      }

      if (parentInventory) {
        parentInventory.reserved = Math.max(
          0,
          Number(parentInventory.reserved || 0) + quantity,
        );
        await tx.save(Inventory, parentInventory);
      }

      availabilityEventToPublish = new InventoryAvailabilityUpdatedEvent({
        inventoryId: savedReservation.inventoryId,
        productId: savedReservation.productId,
        productVariantId:
          savedReservation.productVariantId ||
          savedReservation.variantId ||
          null,
        branchId: savedReservation.branchId || null,
        quantity: savedReservation.quantity,
        reservedStock: parentInventory?.reserved ?? savedReservation.quantity,
        reason: 'RESERVATION_CREATED',
      });

      return savedReservation;
    };

    const result = manager
      ? await runInTransaction(manager)
      : await this.dataSource.transaction(runInTransaction);

    if (availabilityEventToPublish) {
      this.eventsPublisher?.publishAvailabilityUpdated(
        availabilityEventToPublish,
      );
    }

    return result;
  }

  /**
   * BE-FIX-INV-03: Método canónico transaccional y atómico con bloqueo pesimista ordenado
   * (SELECT FOR UPDATE) para blindar la reserva de stock ante condiciones de carrera en checkout (PAY_AT_STORE).
   */
  async reserveVariantStock(
    dto: CreateStockReservationDto,
    manager?: EntityManager,
  ): Promise<InventoryReservation> {
    return this.reserveStock(dto, manager);
  }

  /**
   * BE-FIX-INV-03: Reserva atómica de múltiples variantes con orden determinista ascendente
   * de IDs de variante/detalle para prevenir deadlocks en PostgreSQL.
   */
  async reserveMultipleVariantStocks(
    dtos: CreateStockReservationDto[],
    manager?: EntityManager,
  ): Promise<InventoryReservation[]> {
    if (!dtos || dtos.length === 0) {
      return [];
    }

    // Ordenamiento determinista ascendente por identificador de variante para erradicar deadlocks
    const sortedDtos = [...dtos].sort((a, b) => {
      const idA = String(a.productVariantId || a.variantId || '');
      const idB = String(b.productVariantId || b.variantId || '');
      return idA.localeCompare(idB);
    });

    const runInTransaction = async (tx: EntityManager) => {
      const results: InventoryReservation[] = [];
      for (const itemDto of sortedDtos) {
        const reservation = await this.reserveVariantStock(itemDto, tx);
        results.push(reservation);
      }
      return results;
    };

    if (manager) {
      return runInTransaction(manager);
    }
    return this.dataSource.transaction(runInTransaction);
  }

  /**
   * Libera una reserva de manera estrictamente idempotente y segura (BE-FIX-INV-05).
   */
  async releaseReservation(
    reservationId: string,
    manager?: EntityManager,
  ): Promise<ReservationReleaseResult> {
    if (!reservationId || !isUUID(reservationId)) {
      throw new BadRequestException('El reservationId debe ser un UUID válido');
    }

    let availabilityEventToPublish: InventoryAvailabilityUpdatedEvent | null =
      null;

    const runInTransaction = async (tx: EntityManager) => {
      // 1. Bloqueo pesimista sobre InventoryReservation
      let res: InventoryReservation | null = null;
      try {
        const resQb = tx.createQueryBuilder
          ? tx.createQueryBuilder(InventoryReservation, 'res')
          : null;
        if (resQb && typeof resQb.setLock === 'function') {
          res = await resQb
            .setLock('pessimistic_write')
            .where('res.id = :id', { id: reservationId })
            .getOne();
        } else if (typeof tx.findOne === 'function') {
          res = await tx.findOne(InventoryReservation, {
            where: { id: reservationId },
          });
        }
      } catch {
        if (typeof tx.findOne === 'function') {
          res = await tx.findOne(InventoryReservation, {
            where: { id: reservationId },
          });
        }
      }

      if (!res) {
        throw new NotFoundException(`Reserva ${reservationId} no encontrada`);
      }

      if (res.status === ReservationStatus.RELEASED) {
        return {
          released: true,
          reservationId: res.id,
          releasedQuantity: 0,
          status: ReservationStatus.RELEASED,
        };
      }

      // Guarda de negocio: impedir liberar reservas en status CONSUMED (409 Conflict)
      if (res.status === ReservationStatus.CONSUMED) {
        throw new ConflictException(
          `La reserva ${reservationId} ya fue consumida y no puede ser liberada`,
        );
      }

      // 2. Bloqueo pesimista sobre InventoryDetail si existe
      if (res.inventoryDetailId) {
        try {
          const detQb = tx.createQueryBuilder
            ? tx.createQueryBuilder(InventoryDetail, 'det')
            : null;
          if (detQb && typeof detQb.setLock === 'function') {
            await detQb
              .setLock('pessimistic_write')
              .where('det.id = :id', { id: res.inventoryDetailId })
              .getOne();
          }
        } catch (err) {
          void err;
        }
      }

      // 3. Decrementar reserva en inventario padre de forma atómica y no negativa (reserved >= 0)
      let newReserved = 0;
      if (res.inventoryId) {
        let parent: Inventory | null = null;
        try {
          const invQb = tx.createQueryBuilder
            ? tx.createQueryBuilder(Inventory, 'inv')
            : null;
          if (invQb && typeof invQb.setLock === 'function') {
            parent = await invQb
              .setLock('pessimistic_write')
              .where('inv.id = :id', { id: res.inventoryId })
              .getOne();
          } else if (typeof tx.findOne === 'function') {
            parent = await tx.findOne(Inventory, {
              where: { id: res.inventoryId },
            });
          }
        } catch {
          if (typeof tx.findOne === 'function') {
            parent = await tx.findOne(Inventory, {
              where: { id: res.inventoryId },
            });
          }
        }

        if (parent) {
          parent.reserved = Math.max(
            0,
            Number(parent.reserved || 0) - res.quantity,
          );
          newReserved = parent.reserved;
          await tx.save(Inventory, parent);
        }
      }

      res.status = ReservationStatus.RELEASED;
      await tx.save(InventoryReservation, res);

      availabilityEventToPublish = new InventoryAvailabilityUpdatedEvent({
        inventoryId: res.inventoryId,
        productId: res.productId,
        productVariantId: res.productVariantId || res.variantId || null,
        branchId: res.branchId || null,
        quantity: res.quantity,
        reservedStock: newReserved,
        reason: 'RESERVATION_RELEASED',
      });

      return {
        released: true,
        reservationId: res.id,
        releasedQuantity: res.quantity,
        status: ReservationStatus.RELEASED,
      };
    };

    const result = manager
      ? await runInTransaction(manager)
      : await this.dataSource.transaction(runInTransaction);

    // 4. Publicar evento tras commit exitoso
    if (availabilityEventToPublish) {
      this.eventsPublisher?.publishAvailabilityUpdated(
        availabilityEventToPublish,
      );
    }

    return result;
  }

  /**
   * Consume definitivamente una reserva cuando la venta o cobro se ha perfeccionado.
   */
  async consumeReservation(
    reservationId: string,
    manager?: EntityManager,
  ): Promise<InventoryReservation> {
    const em = manager ?? this.dataSource.manager;
    const res = await em.findOne(InventoryReservation, {
      where: { id: reservationId },
    });
    if (!res) {
      throw new NotFoundException(`Reserva ${reservationId} no encontrada`);
    }

    if (res.status === ReservationStatus.CONSUMED) {
      return res;
    }

    res.status = ReservationStatus.CONSUMED;
    const saved = await em.save(InventoryReservation, res);

    this.eventsPublisher?.publishAvailabilityUpdated(
      new InventoryAvailabilityUpdatedEvent({
        inventoryId: res.inventoryId,
        productId: res.productId,
        productVariantId: res.productVariantId || res.variantId || null,
        branchId: res.branchId || null,
        quantity: res.quantity,
        reservedStock: 0,
        reason: 'RESERVATION_CONSUMED',
      }),
    );

    return saved;
  }

  /**
   * Reporte de auditoría de reservas históricas ambiguas detectadas e identificadas (BE-FIX-INV-02).
   */
  async getAmbiguousHistoricalReservationsReport(): Promise<AmbiguousHistoricalReservationReport> {
    const ambiguousRows = await this.reservationRepo.find({
      where: { isAmbiguous: true },
      order: { createdAt: 'DESC' },
    });

    const backfilledCount = await this.reservationRepo
      .createQueryBuilder('res')
      .where('res.productVariantId IS NOT NULL')
      .getCount();

    return {
      totalAmbiguous: ambiguousRows.length,
      totalBackfilled: backfilledCount,
      ambiguousReservations: ambiguousRows.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        productId: r.productId,
        quantity: r.quantity,
        status: r.status,
        reason:
          r.auditNotes ||
          'Reserva histórica sin variante específica en producto multivariante',
      })),
    };
  }

  /**
   * Expira de forma atómica, segura e idempotente reservas de stock vencidas o abandonadas (BE-FIX-INV-06).
   * - Procesa en lotes acotados con bloqueo pesimista `SELECT ... FOR UPDATE SKIP LOCKED`.
   * - Transiciona el estado de la reserva de ACTIVE a EXPIRED.
   * - Reduce el contador de `reserved` en el inventario padre sin mutar el stock físico (`physicalQuantity` o `stock`).
   * - Omite reservas asociadas a órdenes que ya hayan transicionado a estados terminales o de entrega (DELIVERED, CONSUMED).
   * - Emite eventos de disponibilidad para los SKUs/variantes liberados tras el commit.
   */
  async expireAbandonedReservations(options?: {
    batchSize?: number;
    now?: Date;
    manager?: EntityManager;
  }): Promise<ReservationExpirationResult> {
    const startTime = Date.now();
    const effectiveNow = options?.now ?? new Date();
    const batchSize =
      options?.batchSize ?? RESERVATION_CONFIG.DEFAULT_BATCH_SIZE;

    const eventsToPublish: InventoryAvailabilityUpdatedEvent[] = [];

    const runInTransaction = async (
      tx: EntityManager,
    ): Promise<ReservationExpirationResult> => {
      // 1. Consulta por lotes con SELECT FOR UPDATE SKIP LOCKED
      const qb = tx
        .createQueryBuilder(InventoryReservation, 'res')
        .where('res.status = :status', { status: ReservationStatus.ACTIVE })
        .andWhere('res.expiresAt <= :now', { now: effectiveNow })
        .orderBy('res.id', 'ASC')
        .limit(batchSize);

      if (typeof qb.setLock === 'function') {
        qb.setLock('pessimistic_write');
      }
      if (typeof (qb as any).setOnLocked === 'function') {
        (qb as any).setOnLocked('skip_locked');
      }

      const expiredCandidates = await qb.getMany();

      const evaluatedCount = expiredCandidates.length;
      let expiredCount = 0;
      let skippedCount = 0;
      let releasedReservedTotal = 0;

      for (const res of expiredCandidates) {
        // Guarda de exclusión: no expirar si la reserva ya está consumida
        if (res.status === ReservationStatus.CONSUMED) {
          skippedCount++;
          continue;
        }

        // Guarda de exclusión: omitir reservas vinculadas a órdenes entregadas o pagos WOMPI aprobados/en conciliación
        if (res.orderId && typeof tx.findOne === 'function') {
          const linkedOrder = await tx.findOne(Order, {
            where: { id: res.orderId },
          });
          if (linkedOrder && linkedOrder.status === OrderStatus.DELIVERED) {
            skippedCount++;
            continue;
          }

          const linkedPayment = await tx.findOne(Payment, {
            where: { orderId: res.orderId },
          });
          if (linkedPayment?.paymentMethod === PaymentMethod.WOMPI) {
            if (linkedPayment.status === PaymentStatus.APPROVED) {
              skippedCount++;
              continue;
            }
            if (linkedPayment.id && typeof tx.find === 'function') {
              const attempts = await tx.find(PaymentAttempt, {
                where: { paymentId: linkedPayment.id },
              });
              const hasActiveOrUncertainReconciliation =
                Array.isArray(attempts) &&
                attempts.some(
                  (a) =>
                    a.status === PaymentAttemptStatus.APPROVED ||
                    a.status === PaymentAttemptStatus.UNKNOWN ||
                    (a.nextReconcileAt !== null &&
                      a.nextReconcileAt !== undefined &&
                      (a.status === PaymentAttemptStatus.CREATING ||
                        a.status === PaymentAttemptStatus.ACTIVE)),
                );
              if (hasActiveOrUncertainReconciliation) {
                skippedCount++;
                continue;
              }
            }
          }
        }

        // Transición de estado a EXPIRED
        res.status = ReservationStatus.EXPIRED;
        await tx.save(InventoryReservation, res);

        // Decrementar el contador de unidades reservadas en inventario padre
        if (res.inventoryId) {
          let parentInv: Inventory | null = null;
          if (typeof tx.createQueryBuilder === 'function') {
            const invQb = tx
              .createQueryBuilder(Inventory, 'inv')
              .where('inv.id = :id', { id: res.inventoryId });

            if (typeof invQb.setLock === 'function') {
              invQb.setLock('pessimistic_write');
            }
            if (typeof invQb.getOne === 'function') {
              parentInv = await invQb.getOne();
            }
          }

          if (!parentInv) {
            parentInv = await tx.findOne(Inventory, {
              where: { id: res.inventoryId },
            });
          }

          if (parentInv) {
            const currentReserved = Number(parentInv.reserved || 0);
            const newReserved = Math.max(0, currentReserved - res.quantity);
            parentInv.reserved = newReserved;
            await tx.save(Inventory, parentInv);
          }
        }

        expiredCount++;
        releasedReservedTotal += res.quantity;

        // Registrar evento para actualizar disponibilidad tras el commit
        eventsToPublish.push(
          new InventoryAvailabilityUpdatedEvent({
            inventoryId: res.inventoryId,
            productId: res.productId,
            productVariantId: res.productVariantId || res.variantId || null,
            quantity: res.quantity,
            reservedStock: 0,
            reason: 'RESERVATION_EXPIRED',
          }),
        );
      }

      return {
        evaluatedCount,
        expiredCount,
        skippedCount,
        releasedReservedTotal,
        durationMs: Date.now() - startTime,
        batchCount: evaluatedCount > 0 ? 1 : 0,
      };
    };

    const result = options?.manager
      ? await runInTransaction(options.manager)
      : await this.dataSource.transaction(runInTransaction);

    // Publicar eventos tras el commit exitoso
    for (const evt of eventsToPublish) {
      this.eventsPublisher?.publishAvailabilityUpdated(evt);
    }

    this.logger.log(
      `[BE-FIX-INV-06] Expiración de reservas completada: evaluadas=${result.evaluatedCount}, expiradas=${result.expiredCount}, omitidas=${result.skippedCount}, liberadas=${result.releasedReservedTotal}, duración=${result.durationMs}ms`,
    );

    return result;
  }

  /**
   * Reconcilia de forma atómica y determinista el contador agregado Inventory.reserved
   * con la suma exacta de reservas ACTIVE y vigentes (BE-FIX-INV-07).
   */
  async reconcileReservedStock(options?: {
    inventoryId?: string;
    branchId?: string;
    now?: Date;
    manager?: EntityManager;
  }): Promise<InventoryReconciliationResult> {
    if (options?.inventoryId && !isUUID(options.inventoryId)) {
      throw new BadRequestException('El inventoryId debe ser un UUID válido');
    }

    const startTime = Date.now();
    const effectiveNow = options?.now ?? new Date();

    const runInTransaction = async (
      tx: EntityManager,
    ): Promise<InventoryReconciliationResult> => {
      let inventories: Inventory[] = [];

      if (options?.inventoryId) {
        let inv: Inventory | null = null;
        if (typeof tx.createQueryBuilder === 'function') {
          const qb = tx
            .createQueryBuilder(Inventory, 'inv')
            .where('inv.id = :id', { id: options.inventoryId });

          if (typeof qb.setLock === 'function') {
            qb.setLock('pessimistic_write');
          }
          inv = await qb.getOne();
        }
        if (!inv) {
          inv = await tx.findOne(Inventory, {
            where: { id: options.inventoryId },
          });
        }
        if (!inv) {
          throw new NotFoundException(
            `Inventario ${options.inventoryId} no encontrado para reconciliación`,
          );
        }
        inventories = [inv];
      } else {
        const qb = tx.createQueryBuilder(Inventory, 'inv');
        if (typeof qb.setLock === 'function') {
          qb.setLock('pessimistic_write');
        }
        inventories = await qb.getMany();
      }

      let totalReconciled = 0;
      let totalDriftDetected = 0;
      const items: InventoryReconciliationItem[] = [];

      for (const inventory of inventories) {
        const resQb = tx
          .createQueryBuilder(InventoryReservation, 'res')
          .select('COALESCE(SUM(res.quantity), 0)', 'totalReserved')
          .where('res.inventoryId = :invId', { invId: inventory.id })
          .andWhere('res.status = :activeStatus', {
            activeStatus: ReservationStatus.ACTIVE,
          })
          .andWhere('res.isAmbiguous = false')
          .andWhere('res.expiresAt > :now', { now: effectiveNow });

        if (options?.branchId) {
          resQb.andWhere('(res.branchId = :branchId OR res.branchId IS NULL)', {
            branchId: options.branchId,
          });
        }

        const raw = await resQb.getRawOne();
        const expectedReserved = Math.max(
          0,
          parseInt(String(raw?.totalReserved ?? '0'), 10) || 0,
        );
        const previousReserved = Number(inventory.reserved || 0);
        const drift = expectedReserved - previousReserved;

        if (previousReserved !== expectedReserved) {
          totalDriftDetected++;
          inventory.reserved = expectedReserved;
          await tx.save(Inventory, inventory);
          totalReconciled++;

          this.logger.warn(
            `[BE-FIX-INV-07] DRIFT_DETECTED: inventoryId=${inventory.id} productId=${inventory.productId} previousReserved=${previousReserved} expectedReserved=${expectedReserved} drift=${drift}`,
          );

          items.push({
            inventoryId: inventory.id,
            productId: inventory.productId,
            previousReserved,
            expectedReserved,
            drift,
            reconciled: true,
          });
        } else {
          items.push({
            inventoryId: inventory.id,
            productId: inventory.productId,
            previousReserved,
            expectedReserved,
            drift: 0,
            reconciled: false,
          });
        }
      }

      return {
        totalEvaluated: inventories.length,
        totalReconciled,
        totalDriftDetected,
        items,
        durationMs: Date.now() - startTime,
      };
    };

    return options?.manager
      ? await runInTransaction(options.manager)
      : await this.dataSource.transaction(runInTransaction);
  }

  /**
   * Detecta divergencias (drift) entre el contador agregado de Inventory.reserved
   * y las reservas reales sin mutar el estado (solo lectura / reporte).
   */
  async detectReservedStockDrift(options?: {
    inventoryId?: string;
    branchId?: string;
    now?: Date;
    manager?: EntityManager;
  }): Promise<InventoryDriftReport> {
    if (options?.inventoryId && !isUUID(options.inventoryId)) {
      throw new BadRequestException('El inventoryId debe ser un UUID válido');
    }

    const effectiveNow = options?.now ?? new Date();

    const runWithEntityManager = async (
      em: EntityManager,
    ): Promise<InventoryDriftReport> => {
      let inventories: Inventory[] = [];
      if (options?.inventoryId) {
        let inv: Inventory | null = null;
        if (typeof em.createQueryBuilder === 'function') {
          inv = await em
            .createQueryBuilder(Inventory, 'inv')
            .where('inv.id = :id', { id: options.inventoryId })
            .getOne();
        }
        if (!inv && typeof em.findOne === 'function') {
          inv = await em.findOne(Inventory, {
            where: { id: options.inventoryId },
          });
        }
        if (!inv) {
          throw new NotFoundException(
            `Inventario ${options.inventoryId} no encontrado`,
          );
        }
        inventories = [inv];
      } else {
        if (typeof em.createQueryBuilder === 'function') {
          inventories = await em.createQueryBuilder(Inventory, 'inv').getMany();
        } else if (typeof em.find === 'function') {
          inventories = await em.find(Inventory);
        }
      }

      const divergentInventories: Array<{
        inventoryId: string;
        actualReserved: number;
        expectedReserved: number;
        drift: number;
      }> = [];
      let totalDrift = 0;

      for (const inventory of inventories) {
        const resQb = em
          .createQueryBuilder(InventoryReservation, 'res')
          .select('COALESCE(SUM(res.quantity), 0)', 'totalReserved')
          .where('res.inventoryId = :invId', { invId: inventory.id })
          .andWhere('res.status = :activeStatus', {
            activeStatus: ReservationStatus.ACTIVE,
          })
          .andWhere('res.isAmbiguous = false')
          .andWhere('res.expiresAt > :now', { now: effectiveNow });

        if (options?.branchId) {
          resQb.andWhere('(res.branchId = :branchId OR res.branchId IS NULL)', {
            branchId: options.branchId,
          });
        }

        const raw = await resQb.getRawOne();
        const expectedReserved = Math.max(
          0,
          parseInt(String(raw?.totalReserved ?? '0'), 10) || 0,
        );
        const actualReserved = Number(inventory.reserved || 0);
        const drift = expectedReserved - actualReserved;

        if (actualReserved !== expectedReserved) {
          divergentInventories.push({
            inventoryId: inventory.id,
            actualReserved,
            expectedReserved,
            drift,
          });
          totalDrift += Math.abs(drift);
        }
      }

      return {
        hasDrift: divergentInventories.length > 0,
        totalDrift,
        evaluatedInventories: inventories.length,
        divergentInventories,
      };
    };

    return options?.manager
      ? await runWithEntityManager(options.manager)
      : await this.dataSource.transaction(runWithEntityManager);
  }
}

export const calculateAvailabilityStatus =
  InventoryAvailabilityService.calculateAvailabilityStatus;
