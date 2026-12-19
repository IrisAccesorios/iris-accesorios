// src/purchases/purchases.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, QueryRunner } from 'typeorm';
import { randomUUID } from 'crypto';
import { NeonStorageService } from '../storage/neon-storage.service';
import { syncInventoryStockAndProduct } from '../inventory/helpers/sync-inventory-stock.helper';

import { SupplierPurchase } from './entities/supplier-purchase.entity';
import { SupplierPurchaseItem } from './entities/supplier-purchase-item.entity';
import { CreateNewProductPurchaseDto } from './dto/create-new-product-purchase.dto';
import { CreateRestockPurchaseDto } from './dto/create-restock-purchase.dto';
import { QueryPurchaseDto } from './dto/query-purchase.dto';
import { UpdatePurchaseMetadataDto } from './dto/update-purchase-metadata.dto';
import { PurchaseStatus } from './enums/purchase-status.enum';
import { PurchaseType } from './enums/purchase-type.enum';
import { PurchaseReversalConflictException } from './exceptions/purchase-reversal-conflict.exception';
import { ReversePurchaseDto } from './dto/reverse-purchase.dto';
import { withDeadlockRetry } from '../inventory/helpers/canonical-inventory-lock.helper';
import {
  PurchaseResponseDto,
  PurchaseItemResponseDto,
  SupplierSummaryDto,
  UserSummaryDto,
  PaginatedPurchaseResponseDto,
} from './dto/purchase-response.dto';

@Injectable()
export class PurchasesService {
  constructor(
    @InjectRepository(SupplierPurchase)
    private readonly purchaseRepo: Repository<SupplierPurchase>,
    @InjectRepository(SupplierPurchaseItem)
    private readonly itemRepo: Repository<SupplierPurchaseItem>,
    private readonly dataSource: DataSource,
    private readonly neonStorage: NeonStorageService,
  ) {}

  // ── Mapa snake_case → camelCase para orderBy ─────────────────────────────
  private readonly SORT_FIELD_MAP: Record<string, string> = {
    created_at: 'createdAt',
    total_amount: 'totalAmount',
    product_name: 'productName',
  };

  // ── Listado con filtros, relaciones y paginación ─────────────────────────
  async findAll(
    query: QueryPurchaseDto,
  ): Promise<PaginatedPurchaseResponseDto> {
    const {
      type,
      supplierId,
      dateFrom,
      dateTo,
      search,
      sortBy = 'created_at',
      order = 'DESC',
      includeDeleted = false,
      page = 1,
      limit = 20,
    } = query;

    const skip = (page - 1) * limit;
    const sortField = this.SORT_FIELD_MAP[sortBy] ?? 'createdAt';

    const qb = this.purchaseRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.items', 'items')
      .leftJoinAndSelect('p.supplier', 'supplier')
      .leftJoinAndSelect('p.createdByUser', 'createdByUser')
      .orderBy(`p.${sortField}`, order)
      .skip(skip)
      .take(limit);

    if (includeDeleted) qb.withDeleted();
    if (type) qb.andWhere('p.type = :type', { type });
    if (supplierId) qb.andWhere('p.supplierId = :supplierId', { supplierId });

    if (search) {
      qb.andWhere(
        '(p.productName ILIKE :search OR p.reference ILIKE :search OR supplier.name ILIKE :search)',
        { search: `%${search}%` },
      );
    }

    if (dateFrom) qb.andWhere('p.purchaseDate >= :dateFrom', { dateFrom });
    if (dateTo) qb.andWhere('p.purchaseDate <= :dateTo', { dateTo });

    const [purchases, total] = await qb.getManyAndCount();

    return {
      data: purchases.map((p) => this.mapToResponseDto(p)),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // ── Detalle de una compra ─────────────────────────────────────────────────
  async findOne(id: string): Promise<SupplierPurchase> {
    const purchase = await this.purchaseRepo.findOne({
      where: { id },
      relations: ['items', 'supplier', 'createdByUser'],
    });
    if (!purchase) throw new NotFoundException(`Compra ${id} no encontrada`);
    return purchase;
  }

  // ── Detalle mapeado a contrato ────────────────────────────────────────────
  async findOneDto(id: string): Promise<PurchaseResponseDto> {
    return this.mapToResponseDto(await this.findOne(id));
  }

  // ── Historial de compras por inventario ───────────────────────────────────
  async findByInventory(
    inventoryId: string,
    query: QueryPurchaseDto,
  ): Promise<PaginatedPurchaseResponseDto> {
    const [inventory] = await this.dataSource.query(
      `SELECT id FROM inventories WHERE id = $1 AND deleted_at IS NULL`,
      [inventoryId],
    );
    if (!inventory)
      throw new NotFoundException(`Inventario ${inventoryId} no encontrado`);

    const { page = 1, limit = 20, order = 'DESC' } = query;
    const skip = (page - 1) * limit;

    const qb = this.purchaseRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.items', 'items')
      .leftJoinAndSelect('p.supplier', 'supplier')
      .leftJoinAndSelect('p.createdByUser', 'createdByUser')
      .where('p.inventoryId = :inventoryId', { inventoryId })
      .orderBy('p.createdAt', order)
      .skip(skip)
      .take(limit);

    const [purchases, total] = await qb.getManyAndCount();

    return {
      data: purchases.map((p) => this.mapToResponseDto(p)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  // ── Selector de inventarios para formulario de reabastecimiento ──────────
  async getInventoryOptions(search?: string) {
    const param = search ? `%${search}%` : '%';
    const rows = await this.dataSource.query(
      `SELECT i.id, i.product_name AS "productName", d.sku
       FROM inventories i
       LEFT JOIN LATERAL (
         SELECT sku FROM inventory_details
         WHERE inventory_id = i.id
         ORDER BY created_at ASC LIMIT 1
       ) d ON TRUE
       WHERE i.deleted_at IS NULL
         AND (i.product_name ILIKE $1)
       ORDER BY i.product_name ASC
       LIMIT 50`,
      [param],
    );
    return { statusCode: 200, data: rows };
  }

  // ── Vista previa para formulario de reabastecimiento ─────────────────────
  async getRestockPreview(inventoryId: string) {
    const [inventory] = await this.dataSource.query(
      `SELECT i.id, i.product_name AS "productName", i.brand,
              c.id AS "categoryId", c.nombre AS "categoryName"
       FROM inventories i
       LEFT JOIN categories c ON c.id = i.category_id
       WHERE i.id = $1 AND i.deleted_at IS NULL`,
      [inventoryId],
    );
    if (!inventory)
      throw new NotFoundException(`Inventario ${inventoryId} no encontrado`);

    const details = await this.dataSource.query(
      `SELECT id.id AS "inventoryDetailId",
              id.sku,
              id.size,
              id.color,
              id.material,
              id.color_base AS "colorBase",
              id.color_detail AS "colorDetail",
              id.stock AS "physicalStock",
              id.stock AS "currentStock",
              id.unit_cost AS "currentUnitCost",
              COALESCE(res.total_reserved, 0) AS "reservedStock",
              GREATEST(0, id.stock - COALESCE(res.total_reserved, 0)) AS "availableStock"
       FROM inventory_details id
       LEFT JOIN (
         SELECT inventory_detail_id, SUM(quantity) AS total_reserved
         FROM inventory_reservations
         WHERE status = 'ACTIVE' AND expires_at > NOW()
         GROUP BY inventory_detail_id
       ) res ON res.inventory_detail_id = id.id
       WHERE id.inventory_id = $1
       ORDER BY id.sku ASC`,
      [inventoryId],
    );

    return {
      statusCode: 200,
      data: {
        inventory: {
          id: inventory.id,
          productName: inventory.productName,
          brand: inventory.brand,
          category: {
            id: inventory.categoryId,
            name: inventory.categoryName,
          },
        },
        details: details.map((d: any) => {
          const physical = Number(d.physicalStock ?? d.currentStock ?? 0);
          const reserved = Number(d.reservedStock ?? 0);
          const available = Number(
            d.availableStock !== undefined
              ? d.availableStock
              : Math.max(0, physical - reserved),
          );
          return {
            inventoryDetailId: d.inventoryDetailId,
            sku: d.sku,
            size: d.size ?? null,
            color: d.color ?? null,
            material: d.material ?? null,
            colorBase: d.colorBase ?? null,
            colorDetail: d.colorDetail ?? null,
            currentStock: physical,
            physicalStock: physical,
            reservedStock: reserved,
            availableStock: available,
            currentUnitCost: Number(d.currentUnitCost ?? 0),
          };
        }),
      },
    };
  }

  // ── Upload de factura ─────────────────────────────────────────────────────
  // Guarda la factura en el bucket Neon y expone una URL /uploads estable.
  async uploadInvoice(file: Express.Multer.File) {
    const ALLOWED_MIME = ['image/png', 'image/jpeg', 'application/pdf'];
    const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — RN-021

    if (!file) {
      throw new BadRequestException('Se requiere un archivo');
    }
    if (!ALLOWED_MIME.includes(file.mimetype)) {
      throw new UnprocessableEntityException(
        'Archivo de factura no permitido. Use PNG, JPG o PDF.',
      );
    }
    if (file.size > MAX_BYTES) {
      throw new UnprocessableEntityException(
        'El archivo excede el tamaño máximo de 10 MB.',
      );
    }

    if (!file.buffer?.length) {
      throw new BadRequestException('El archivo de factura está vacío');
    }
    const ext =
      file.mimetype === 'application/pdf'
        ? '.pdf'
        : file.mimetype === 'image/png'
          ? '.png'
          : '.jpg';
    const filename = `${randomUUID()}${ext}`;

    const invoiceUrl = await this.neonStorage.upload(
      file.buffer,
      `invoices/${filename}`,
      file.mimetype,
    );

    return {
      statusCode: 201,
      data: {
        invoiceUrl,
        fileName: file.originalname,
        mimeType: file.mimetype,
        sizeBytes: file.size,
      },
    };
  }

  // ── T1: Crear compra NUEVO_PRODUCTO ───────────────────────────────────────
  async createNuevoProducto(
    dto: CreateNewProductPurchaseDto,
    userId: string,
  ): Promise<PurchaseResponseDto> {
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();

    try {
      await this.validateActiveSupplier(qr, dto.supplierId);
      await this.validateCategory(qr, dto.categoryId);
      this.validateCatalogAttributes(dto);
      this.validateDuplicateVariants(dto.variants, dto.catalogContext);

      const totalQuantity = dto.variants.reduce(
        (s, v) => s + Number(v.quantity),
        0,
      );
      const totalAmount = Number(
        dto.variants
          .reduce((s, v) => s + Number(v.quantity) * Number(v.unitCost), 0)
          .toFixed(2),
      );

      await this.checkDuplicatePurchase(
        qr,
        userId,
        dto.supplierId,
        totalAmount,
      );

      const skus = await this.generateSkusForVariants(
        qr,
        dto.productName,
        dto.variants.length,
      );
      const reference = await this.generateReference(qr);

      // ── Paso 1: INSERT supplier_purchases ──────────────────────────────────
      const purchase = qr.manager.create(SupplierPurchase, {
        reference,
        supplierId: dto.supplierId,
        purchaseDate: dto.purchaseDate,
        type: PurchaseType.NUEVO_PRODUCTO,
        productName: dto.productName,
        brand: dto.brand,
        categoryId: dto.categoryId,
        gender: dto.gender ?? null,
        totalAmount,
        totalQuantity,
        invoiceUrl: dto.invoiceUrl ?? null,
        status: PurchaseStatus.COMPLETED,
        inventoryId: null,
        createdBy: userId,
      });
      const savedPurchase = await qr.manager.save(SupplierPurchase, purchase);

      // ── Paso 2: INSERT supplier_purchase_items ─────────────────────────────
      const items = dto.variants.map((v, i) => {
        const qty = Number(v.quantity);
        const cost = Number(v.unitCost);
        return qr.manager.create(SupplierPurchaseItem, {
          purchaseId: savedPurchase.id,
          sku: skus[i],
          size: v.size ?? null,
          color: v.color ?? null,
          material: v.material ?? null,
          colorBase: v.colorBase ?? null,
          colorDetail: v.colorDetail ?? null,
          quantity: qty,
          unitCost: cost,
          subtotal: Number((qty * cost).toFixed(2)),
          inventoryDetailId: null,
        });
      });
      const savedItems = await qr.manager.save(SupplierPurchaseItem, items);

      // ── Paso 3: INSERT inventories ─────────────────────────────────────────
      const [inventory] = await qr.query(
        `INSERT INTO inventories
           (product_name, category_id, brand, gender, main_image_url,
            supplier_id, purchase_id, created_by, stock)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0)
         RETURNING *`,
        [
          dto.productName,
          dto.categoryId,
          dto.brand,
          dto.gender ?? null,
          dto.mainImageUrl ?? null,
          dto.supplierId,
          savedPurchase.id,
          userId,
        ],
      );

      // ── Paso 4: INSERT inventory_details ──────────────────────────────────
      const inventoryDetailIds: string[] = [];

      for (let i = 0; i < dto.variants.length; i++) {
        const v = dto.variants[i];
        const qty = Number(v.quantity);
        const cost = Number(v.unitCost);

        const [detail] = await qr.query(
          `INSERT INTO inventory_details
             (inventory_id, purchase_item_id, sku, size, color, material, color_base, color_detail, stock, unit_cost, min_stock)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0)
           RETURNING *`,
          [
            inventory.id,
            savedItems[i].id,
            skus[i],
            v.size ?? null,
            v.color ?? null,
            v.material ?? null,
            v.colorBase ?? null,
            v.colorDetail ?? null,
            qty,
            cost,
          ],
        );
        inventoryDetailIds.push(detail.id);

        await qr.query(
          `INSERT INTO inventory_movements
             (inventory_detail_id, type, quantity,
              stock_before, stock_after,
              notes, reference_id, channel, created_by)
           VALUES ($1,'Entrada',$2, 0,$3,
                   'Ingreso por compra de producto nuevo',
                   $4,'TIENDA_FISICA',$5)`,
          [detail.id, qty, qty, savedPurchase.id, userId],
        );
      }

      // ── Paso 5: sincronizar stock, estado y disponibilidad ────────────────
      await syncInventoryStockAndProduct(inventory.id, qr.manager);

      // ── Paso 6: enlazar purchase_item ↔ inventory_detail ──────────────────
      for (let i = 0; i < savedItems.length; i++) {
        await qr.manager.update(SupplierPurchaseItem, savedItems[i].id, {
          inventoryDetailId: inventoryDetailIds[i],
        });
      }

      // Recalcular totalQuantity y totalAmount desde las filas persistidas
      const [persistedTotals] =
        (await qr.query(
          `SELECT
           COALESCE(SUM(quantity), 0)            AS total_quantity,
           COALESCE(SUM(quantity * unit_cost), 0) AS total_amount
         FROM supplier_purchase_items
         WHERE purchase_id = $1`,
          [savedPurchase.id],
        )) ?? [];
      const finalQuantity = Number(
        persistedTotals?.total_quantity ?? totalQuantity,
      );
      const finalAmount = Number(
        Number(persistedTotals?.total_amount ?? totalAmount).toFixed(2),
      );
      await qr.query(
        `UPDATE supplier_purchases
         SET total_quantity = $1, total_amount = $2
         WHERE id = $3`,
        [finalQuantity, finalAmount, savedPurchase.id],
      );

      // ── Paso 7: actualizar purchase con inventoryId ────────────────────────
      await qr.manager.update(SupplierPurchase, savedPurchase.id, {
        inventoryId: inventory.id,
      });

      await qr.commitTransaction();
      return this.findOneDto(savedPurchase.id);
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }

  // ── T2: Crear compra REABASTECIMIENTO ─────────────────────────────────────
  async createReabastecimiento(
    dto: CreateRestockPurchaseDto,
    userId: string,
  ): Promise<PurchaseResponseDto> {
    const existingVariants = dto.existingVariants ?? [];
    const newVariants = dto.newVariants ?? [];

    if (existingVariants.length === 0 && newVariants.length === 0) {
      throw new UnprocessableEntityException(
        'Debe enviar al menos una variante en existingVariants o newVariants',
      );
    }

    const seenExisting = new Set<string>();
    for (const v of existingVariants) {
      if (!v.inventoryDetailId) {
        throw new UnprocessableEntityException(
          'Cada variante existente debe incluir inventoryDetailId',
        );
      }
      if (seenExisting.has(v.inventoryDetailId)) {
        throw new UnprocessableEntityException(
          `Detalle de inventario duplicado en el payload: ${v.inventoryDetailId}`,
        );
      }
      seenExisting.add(v.inventoryDetailId);
      if (!Number.isInteger(Number(v.quantity)) || Number(v.quantity) <= 0) {
        throw new UnprocessableEntityException(
          `La cantidad debe ser un entero positivo mayor a 0 (recibido: ${v.quantity})`,
        );
      }
      if (Number(v.unitCost) < 0 || isNaN(Number(v.unitCost))) {
        throw new UnprocessableEntityException(
          `El costo unitario no puede ser negativo (recibido: ${v.unitCost})`,
        );
      }
    }

    if (newVariants.length > 0) {
      if (dto.allowNewVariants === false) {
        throw new BadRequestException(
          'La creación de nuevas variantes no está permitida en este reabastecimiento',
        );
      }
      this.validateDuplicateVariants(newVariants, dto.catalogContext);
    }

    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();

    try {
      await this.validateActiveSupplier(qr, dto.supplierId);

      const [inventory] = await qr.query(
        `SELECT * FROM inventories WHERE id = $1 AND deleted_at IS NULL`,
        [dto.inventoryId],
      );
      if (!inventory) {
        throw new NotFoundException(
          `Inventario ${dto.inventoryId} no encontrado o inactivo`,
        );
      }

      const totalQuantity =
        existingVariants.reduce((s, v) => s + Number(v.quantity), 0) +
        newVariants.reduce((s, v) => s + Number(v.quantity), 0);
      const totalAmount = Number(
        (
          existingVariants.reduce(
            (s, v) => s + Number(v.quantity) * Number(v.unitCost),
            0,
          ) +
          newVariants.reduce(
            (s, v) => s + Number(v.quantity) * Number(v.unitCost),
            0,
          )
        ).toFixed(2),
      );

      await this.checkDuplicatePurchase(
        qr,
        userId,
        dto.supplierId,
        totalAmount,
      );

      const existingDetailIds = existingVariants.map(
        (v) => v.inventoryDetailId,
      );
      const lockedDetails =
        existingDetailIds.length > 0
          ? await this.validateAndLockInventoryDetails(
              qr,
              dto.inventoryId,
              existingDetailIds,
            )
          : [];

      if (newVariants.length > 0) {
        await this.validateNewVariantsDontExist(
          qr,
          dto.inventoryId,
          newVariants,
        );
      }

      const reference = await this.generateReference(qr);

      // ── Paso 1: INSERT supplier_purchases ──────────────────────────────────
      const purchase = qr.manager.create(SupplierPurchase, {
        reference,
        supplierId: dto.supplierId,
        purchaseDate: dto.purchaseDate,
        type: PurchaseType.REABASTECIMIENTO,
        productName: inventory.product_name,
        brand: inventory.brand,
        categoryId: inventory.category_id,
        gender: inventory.gender ?? null,
        totalAmount,
        totalQuantity,
        invoiceUrl: dto.invoiceUrl ?? null,
        status: PurchaseStatus.COMPLETED,
        inventoryId: dto.inventoryId,
        createdBy: userId,
      });
      const savedPurchase = await qr.manager.save(SupplierPurchase, purchase);

      // ── Paso 2a: variantes EXISTENTES ─────────────────────────────────────
      for (const v of existingVariants) {
        const detail = lockedDetails.find((d) => d.id === v.inventoryDetailId)!;
        const stockBefore = Number(detail.stock);
        const stockAfter = stockBefore + Number(v.quantity);
        const subtotal = Number(
          (Number(v.quantity) * Number(v.unitCost)).toFixed(2),
        );

        await qr.query(
          `UPDATE inventory_details
           SET stock = $1, unit_cost = $2
           WHERE id = $3`,
          [stockAfter, v.unitCost, v.inventoryDetailId],
        );

        await qr.query(
          `INSERT INTO supplier_purchase_items
             (purchase_id, sku, size, color, material, color_base, color_detail, quantity, unit_cost, subtotal, inventory_detail_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
           RETURNING *`,
          [
            savedPurchase.id,
            detail.sku,
            detail.size ?? null,
            detail.color ?? null,
            detail.material ?? null,
            detail.color_base ?? null,
            detail.color_detail ?? null,
            v.quantity,
            v.unitCost,
            subtotal,
            v.inventoryDetailId,
          ],
        );

        await qr.query(
          `INSERT INTO inventory_movements
             (inventory_detail_id, type, quantity,
              stock_before, stock_after,
              notes, reference_id, channel, created_by)
           VALUES ($1,'Entrada',$2,$3,$4,
                   'Ingreso por reabastecimiento',
                   $5,'TIENDA_FISICA',$6)`,
          [
            v.inventoryDetailId,
            v.quantity,
            stockBefore,
            stockAfter,
            savedPurchase.id,
            userId,
          ],
        );
      }

      // ── Paso 2b: variantes NUEVAS ─────────────────────────────────────────
      if (newVariants.length > 0) {
        const skus = await this.generateSkusForVariants(
          qr,
          inventory.product_name,
          newVariants.length,
        );

        for (let i = 0; i < newVariants.length; i++) {
          const v = newVariants[i];
          const subtotal = Number(
            (Number(v.quantity) * Number(v.unitCost)).toFixed(2),
          );

          const [detail] = await qr.query(
            `INSERT INTO inventory_details
               (inventory_id, sku, size, color, material, color_base, color_detail, stock, unit_cost, min_stock)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0)
             RETURNING *`,
            [
              dto.inventoryId,
              skus[i],
              v.size ?? null,
              v.color ?? null,
              v.material ?? null,
              v.colorBase ?? null,
              v.colorDetail ?? null,
              v.quantity,
              v.unitCost,
            ],
          );

          await qr.query(
            `INSERT INTO supplier_purchase_items
               (purchase_id, sku, size, color, material, color_base, color_detail, quantity, unit_cost, subtotal, inventory_detail_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              savedPurchase.id,
              skus[i],
              v.size ?? null,
              v.color ?? null,
              v.material ?? null,
              v.colorBase ?? null,
              v.colorDetail ?? null,
              v.quantity,
              v.unitCost,
              subtotal,
              detail.id,
            ],
          );

          await qr.query(
            `UPDATE inventory_details SET purchase_item_id = (
               SELECT id FROM supplier_purchase_items
               WHERE purchase_id = $1 AND sku = $2 LIMIT 1
             ) WHERE id = $3`,
            [savedPurchase.id, skus[i], detail.id],
          );

          await qr.query(
            `INSERT INTO inventory_movements
               (inventory_detail_id, type, quantity,
                stock_before, stock_after,
                notes, reference_id, channel, created_by)
             VALUES ($1,'Entrada',$2, 0,$3,
                     'Ingreso por reabastecimiento - nueva variante',
                     $4,'TIENDA_FISICA',$5)`,
            [detail.id, v.quantity, v.quantity, savedPurchase.id, userId],
          );
        }
      }

      // ── Paso 3: sincronizar variantes públicas + stock/estado ─────────────
      await this.ensureProductVariantConfigs(qr, dto.inventoryId);
      await syncInventoryStockAndProduct(dto.inventoryId, qr.manager);

      // Recalcular totalQuantity y totalAmount desde las filas persistidas
      const [persistedTotals] =
        (await qr.query(
          `SELECT
           COALESCE(SUM(quantity), 0)            AS total_quantity,
           COALESCE(SUM(quantity * unit_cost), 0) AS total_amount
         FROM supplier_purchase_items
         WHERE purchase_id = $1`,
          [savedPurchase.id],
        )) ?? [];
      const finalQuantity = Number(
        persistedTotals?.total_quantity ?? totalQuantity,
      );
      const finalAmount = Number(
        Number(persistedTotals?.total_amount ?? totalAmount).toFixed(2),
      );
      await qr.query(
        `UPDATE supplier_purchases
         SET total_quantity = $1, total_amount = $2
         WHERE id = $3`,
        [finalQuantity, finalAmount, savedPurchase.id],
      );

      await qr.commitTransaction();
      return this.findOneDto(savedPurchase.id);
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }

  // ── T3: Soft delete y reversión segura de compras (BE-FIX-INV-13) ─────────
  async softDelete(id: string, userId: string): Promise<void> {
    await this.reversePurchase(id, undefined, userId);
  }

  /**
   * Reversión transaccional segura de compra (total o parcial con nota de crédito)
   * Valida estrictamente por (branchId, productVariantId) bajo bloqueo pesimista canónico
   * que physicalQuantity - cantidadReversión >= activeReservations (cero déficit/stock negativo).
   */
  async reversePurchase(
    id: string,
    dto?: ReversePurchaseDto,
    userId?: string,
  ): Promise<{
    purchaseId: string;
    status: PurchaseStatus;
    isPartial: boolean;
    reversedItems: Array<{
      inventoryDetailId: string;
      sku: string;
      quantity: number;
    }>;
  }> {
    const purchase = await this.findOne(id);
    if (!purchase) {
      throw new NotFoundException(`Compra ${id} no encontrada`);
    }

    // Idempotencia: si la compra ya fue revertida/cancelada, no volver a deducir
    if (
      purchase.deletedAt ||
      purchase.status === PurchaseStatus.REVERSED ||
      purchase.status === PurchaseStatus.CANCELLED
    ) {
      return {
        purchaseId: purchase.id,
        status: purchase.status,
        isPartial: false,
        reversedItems: [],
      };
    }

    const isPartial = Boolean(dto?.items && dto.items.length > 0);
    const itemsToReverse: Array<{
      inventoryDetailId: string;
      sku: string;
      quantity: number;
      reason?: string;
    }> = [];

    if (isPartial && dto?.items) {
      for (const itemDto of dto.items) {
        const matchedItem = purchase.items.find(
          (pi) =>
            (itemDto.supplierPurchaseItemId &&
              pi.id === itemDto.supplierPurchaseItemId) ||
            (itemDto.inventoryDetailId &&
              pi.inventoryDetailId === itemDto.inventoryDetailId),
        );
        if (!matchedItem || !matchedItem.inventoryDetailId) {
          throw new BadRequestException(
            'Línea de compra inválida o no asociada a esta compra',
          );
        }
        if (itemDto.quantity <= 0 || itemDto.quantity > matchedItem.quantity) {
          throw new BadRequestException(
            `La cantidad a revertir para SKU ${matchedItem.sku} debe ser mayor a 0 y menor o igual a ${matchedItem.quantity}`,
          );
        }
        itemsToReverse.push({
          inventoryDetailId: matchedItem.inventoryDetailId,
          sku: matchedItem.sku,
          quantity: itemDto.quantity,
          reason: itemDto.reason,
        });
      }
    } else {
      for (const item of purchase.items) {
        if (!item.inventoryDetailId) continue;
        itemsToReverse.push({
          inventoryDetailId: item.inventoryDetailId,
          sku: item.sku,
          quantity: item.quantity,
        });
      }
    }

    if (itemsToReverse.length === 0) {
      if (!isPartial) {
        await this.purchaseRepo.softDelete(id);
        await this.purchaseRepo.update(id, { status: PurchaseStatus.REVERSED });
        purchase.status = PurchaseStatus.REVERSED;
        purchase.deletedAt = new Date();
      }
      return {
        purchaseId: id,
        status: purchase.status,
        isPartial,
        reversedItems: [],
      };
    }

    return withDeadlockRetry(async () => {
      const qr = this.dataSource.createQueryRunner();
      await qr.connect();
      await qr.startTransaction();

      try {
        const detailIds = itemsToReverse.map((i) => i.inventoryDetailId);

        // Bloqueo pesimista canónico en orden branch -> inventory -> detail
        const lockedDetails = await qr.query(
          `SELECT id, stock, branch_id, inventory_id, sku
           FROM inventory_details
           WHERE id = ANY($1)
           ORDER BY branch_id ASC, inventory_id ASC, id ASC
           FOR UPDATE`,
          [detailIds],
        );

        const lockedMap = new Map<string, any>(
          (lockedDetails as any[]).map((d) => [d.id, d]),
        );

        // 1. Validación atómica previa: disponibilidad neta contra reservas activas
        for (const item of itemsToReverse) {
          const detail = lockedMap.get(item.inventoryDetailId);
          const physicalStock = detail ? Number(detail.stock) : 0;

          const reservedResult = await qr.query(
            `SELECT COALESCE(SUM(quantity), 0) AS total_reserved
             FROM inventory_reservations
             WHERE inventory_detail_id = $1
               AND status = 'ACTIVE'
               AND expires_at > NOW()`,
            [item.inventoryDetailId],
          );

          const reservedStock = Number(reservedResult[0]?.total_reserved || 0);
          const availableStock = physicalStock - reservedStock;

          // Regla inquebrantable: physicalStock - cantidadARevertir >= reservedStock
          if (physicalStock - item.quantity < reservedStock) {
            throw new PurchaseReversalConflictException({
              sku: detail?.sku || item.sku,
              inventoryDetailId: item.inventoryDetailId,
              branchId: detail?.branch_id || null,
              reversalQuantity: item.quantity,
              physicalStock,
              reservedStock,
              availableStock,
              deficit: item.quantity - availableStock,
            });
          }
        }

        // 2. Aplicar descuentos de existencias y registrar movimientos compensatorios inmutables
        for (const item of itemsToReverse) {
          const detail = lockedMap.get(item.inventoryDetailId);
          const physicalStock = Number(detail.stock);
          const stockAfter = physicalStock - item.quantity;

          await qr.query(
            `UPDATE inventory_details SET stock = $1, updated_at = NOW() WHERE id = $2`,
            [stockAfter, item.inventoryDetailId],
          );

          const notes = `[BE-FIX-INV-13] Reversión de compra ${purchase.reference || purchase.id}${item.reason || dto?.reason ? ': ' + (item.reason || dto?.reason) : ''}`;

          await qr.query(
            `INSERT INTO inventory_movements
             (inventory_detail_id, branch_id, type, quantity,
              stock_before, stock_after,
              notes, reference_id, reference_type, channel, created_by, idempotency_key)
           VALUES ($1, $2, 'Salida', $3, $4, $5, $6, $7, 'PURCHASE_REVERSAL', 'TIENDA_FISICA', $8, $9)`,
            [
              item.inventoryDetailId,
              detail?.branch_id || null,
              item.quantity,
              physicalStock,
              stockAfter,
              notes,
              id,
              userId || null,
              dto?.idempotencyKey
                ? `${dto.idempotencyKey}-${item.inventoryDetailId}`
                : null,
            ],
          );
        }

        if (purchase.inventoryId) {
          await syncInventoryStockAndProduct(purchase.inventoryId, qr.manager);
        }

        if (!isPartial) {
          await qr.manager.softDelete(SupplierPurchase, id);
          await qr.manager.update(SupplierPurchase, id, {
            status: PurchaseStatus.REVERSED,
          });
          purchase.status = PurchaseStatus.REVERSED;
          purchase.deletedAt = new Date();
        }

        await qr.commitTransaction();

        return {
          purchaseId: id,
          status: purchase.status,
          isPartial,
          reversedItems: itemsToReverse,
        };
      } catch (err) {
        await qr.rollbackTransaction();
        throw err;
      } finally {
        await qr.release();
      }
    });
  }

  // ── T4: Edición completa de compra ────────────────────────────────────────
  /**
   * Actualiza metadatos y variantes de una compra dentro de una única
   * transacción atómica. Si algún paso falla se hace rollback completo.
   *
   * Campos editables: supplierId, purchaseDate, productName, categoryId,
   *   brand, gender, invoiceUrl, variants (quantity, unitCost, size, color).
   *
   * Campos inmutables: type, reference, status, sku (RN-005).
   *
   * Regla de movimientos:
   *   diferencia > 0 → Entrada (reposición)
   *   diferencia < 0 → Ajuste con cantidad negativa (corrección)
   *   diferencia = 0 → solo actualiza unitCost / talla / color, sin movimiento
   *
   * Variantes SIN id → se tratan como variantes nuevas y se persisten.
   * No permite que el stock de ninguna variante quede negativo.
   */
  async updatePurchase(
    id: string,
    dto: UpdatePurchaseMetadataDto,
    userId: string,
  ): Promise<PurchaseResponseDto> {
    // ── 0. Validar inmutabilidad y existencia ─────────────────────────────
    const anyDto = dto as any;
    if (
      anyDto.type !== undefined ||
      anyDto.reference !== undefined ||
      anyDto.status !== undefined
    ) {
      throw new BadRequestException(
        'Los campos type, reference y status son inmutables y no pueden modificarse',
      );
    }
    if (
      anyDto.destination !== undefined ||
      anyDto.invoiceNumber !== undefined ||
      anyDto.expirationDate !== undefined
    ) {
      throw new UnprocessableEntityException(
        'Atributos no aprobados (destino, N.º factura o vencimiento) no están permitidos',
      );
    }

    const existing = await this.purchaseRepo.findOne({
      where: { id },
      relations: ['items'],
    });
    if (!existing) throw new NotFoundException(`Compra ${id} no encontrada`);

    if (dto.variants) {
      for (const v of dto.variants) {
        const anyV = v as any;
        if (
          anyV.destination !== undefined ||
          anyV.invoiceNumber !== undefined ||
          anyV.expirationDate !== undefined
        ) {
          throw new UnprocessableEntityException(
            'Atributos no aprobados (destino, N.º factura o vencimiento) no están permitidos',
          );
        }
        if (v.id) {
          const item = existing.items.find((i) => i.id === v.id);
          if (item && anyV.sku !== undefined && anyV.sku !== item.sku) {
            throw new BadRequestException(
              `El SKU es inmutable (SKU original: ${item.sku})`,
            );
          }
        }
      }
    }

    const explicitRemovalIds = new Set<string>(dto.removedItemIds ?? []);
    if (dto.variants) {
      for (const v of dto.variants) {
        if (v.id && v.remove) {
          explicitRemovalIds.add(v.id);
        }
      }
    }

    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();

    try {
      if (existing.inventoryId) {
        await qr.query(`SELECT id FROM inventories WHERE id = $1 FOR UPDATE`, [
          existing.inventoryId,
        ]);
      }

      // ── 1. Validar proveedor si cambia ──────────────────────────────────
      if (dto.supplierId && dto.supplierId !== existing.supplierId) {
        const [supplier] = await qr.query(
          `SELECT id, deleted_at FROM suppliers WHERE id = $1`,
          [dto.supplierId],
        );
        if (!supplier)
          throw new NotFoundException(
            `Proveedor ${dto.supplierId} no encontrado`,
          );
        if (supplier.deleted_at)
          throw new NotFoundException('El proveedor ya no está activo');
      }

      // ── 2. Validar categoría si cambia ──────────────────────────────────
      if (dto.categoryId !== undefined) {
        const [cat] = await qr.query(
          `SELECT id FROM categories WHERE id = $1`,
          [dto.categoryId],
        );
        if (!cat)
          throw new NotFoundException(
            `Categoría ${dto.categoryId} no encontrada`,
          );
      }

      // ── 3. Validar variantes y reservas ─────────────────────────────────
      if (dto.variants && dto.variants.length > 0) {
        // 3a. Duplicados entre variantes que no se retiran
        const activeVariants = dto.variants.filter(
          (v) => !v.id || !explicitRemovalIds.has(v.id),
        );
        const hasCatalogBAttrs = activeVariants.some((v) => {
          const item = v.id ? existing.items.find((i) => i.id === v.id) : null;
          return Boolean(
            v.material ??
            v.colorBase ??
            v.colorDetail ??
            item?.material ??
            item?.colorBase ??
            item?.colorDetail,
          );
        });
        this.validateDuplicateVariants(
          activeVariants.map((v) => {
            const item = v.id
              ? existing.items.find((i) => i.id === v.id)
              : null;
            return {
              size: v.size ?? item?.size ?? undefined,
              color: v.color ?? item?.color ?? undefined,
              material: v.material ?? item?.material ?? undefined,
              colorBase: v.colorBase ?? item?.colorBase ?? undefined,
              colorDetail: v.colorDetail ?? item?.colorDetail ?? undefined,
            };
          }),
          hasCatalogBAttrs ? 'b' : 'a',
        );

        // 3b. Variantes con id deben pertenecer a la compra
        for (const v of dto.variants) {
          if (!v.id) continue;
          const belongs = existing.items.some((i) => i.id === v.id);
          if (!belongs) {
            throw new ConflictException(
              `La variante ${v.id} no pertenece a la compra ${id}`,
            );
          }
        }

        // 3c. Variantes nuevas requieren campos básicos
        const newVariants = dto.variants.filter((v) => !v.id && !v.remove);
        for (const v of newVariants) {
          const hasApparelAttrs = Boolean(v.size && v.color);
          const hasIrisAttrs = Boolean(
            v.material || v.colorBase || v.colorDetail,
          );
          if (
            (!hasApparelAttrs && !hasIrisAttrs) ||
            v.quantity === undefined ||
            v.unitCost === undefined
          ) {
            throw new UnprocessableEntityException(
              'Las variantes nuevas deben incluir talla/color o atributos de material/colorBase, además de quantity y unitCost',
            );
          }
        }

        // 3d. Pre-validar reducciones de stock y reservas activas (QA-10)
        for (const v of dto.variants) {
          if (!v.id || v.quantity === undefined || explicitRemovalIds.has(v.id))
            continue;

          const item = existing.items.find((i) => i.id === v.id)!;
          if (!item.inventoryDetailId) continue;

          const diff = Number(v.quantity) - Number(item.quantity);
          if (diff < 0) {
            const [detail] = await qr.query(
              `SELECT stock FROM inventory_details WHERE id = $1 FOR UPDATE`,
              [item.inventoryDetailId],
            );
            if (detail) {
              const physicalStock = Number(detail.stock);
              const stockAfter = physicalStock + diff;
              const [resRow] = await qr.query(
                `SELECT COALESCE(SUM(quantity), 0) AS total_reserved
                 FROM inventory_reservations
                 WHERE inventory_detail_id = $1
                   AND status = 'ACTIVE'
                   AND expires_at > NOW()`,
                [item.inventoryDetailId],
              );
              const reservedStock = Number(resRow?.total_reserved ?? 0);
              if (stockAfter < 0 || stockAfter < reservedStock) {
                throw new ConflictException(
                  `No se puede reducir la cantidad de la variante SKU ${item.sku}: ` +
                    `stock físico resultante (${stockAfter}) menor a 0 o compromete las reservas activas (${reservedStock}).`,
                );
              }
            }
          }
        }
      }

      // Validar reservas para retiros explícitos (QA-10)
      for (const removeId of explicitRemovalIds) {
        const item = existing.items.find((i) => i.id === removeId);
        if (!item) {
          throw new ConflictException(
            `La variante ${removeId} no pertenece a la compra ${id}`,
          );
        }
        if (item.inventoryDetailId) {
          const [detail] = await qr.query(
            `SELECT stock FROM inventory_details WHERE id = $1 FOR UPDATE`,
            [item.inventoryDetailId],
          );
          if (detail) {
            const physicalStock = Number(detail.stock);
            const stockAfter = physicalStock - Number(item.quantity);
            const [resRow] = await qr.query(
              `SELECT COALESCE(SUM(quantity), 0) AS total_reserved
               FROM inventory_reservations
               WHERE inventory_detail_id = $1
                 AND status = 'ACTIVE'
                 AND expires_at > NOW()`,
              [item.inventoryDetailId],
            );
            const reservedStock = Number(resRow?.total_reserved ?? 0);
            if (stockAfter < 0 || stockAfter < reservedStock) {
              throw new ConflictException(
                `No se puede retirar la variante SKU ${item.sku}: ` +
                  `stock físico resultante (${stockAfter}) menor a 0 o compromete las reservas activas (${reservedStock}).`,
              );
            }
          }
        }
      }

      // ── 4. Actualizar supplier_purchases (QA-12) ─────────────────────────
      const purchaseChanges: Record<string, unknown> = {};
      if (dto.supplierId !== undefined)
        purchaseChanges['supplier_id'] = dto.supplierId;
      if (dto.purchaseDate !== undefined)
        purchaseChanges['purchase_date'] = dto.purchaseDate;
      if (dto.productName !== undefined)
        purchaseChanges['product_name'] = dto.productName;
      if (dto.categoryId !== undefined)
        purchaseChanges['category_id'] = dto.categoryId;
      if (dto.brand !== undefined) purchaseChanges['brand'] = dto.brand;
      if (dto.gender !== undefined) purchaseChanges['gender'] = dto.gender;
      if (dto.invoiceUrl !== undefined) {
        purchaseChanges['invoice_url'] = dto.invoiceUrl;
      }

      if (Object.keys(purchaseChanges).length > 0) {
        const setClauses = Object.keys(purchaseChanges)
          .map((col, i) => `${col} = $${i + 2}`)
          .join(', ');
        await qr.query(
          `UPDATE supplier_purchases SET ${setClauses} WHERE id = $1`,
          [id, ...Object.values(purchaseChanges)],
        );
      }

      // ── 5. Actualizar inventories si hay campos denormalizados ──────────
      const inventoryId = existing.inventoryId;
      if (inventoryId) {
        const invChanges: Record<string, unknown> = {};
        if (dto.productName !== undefined)
          invChanges['product_name'] = dto.productName;
        if (dto.categoryId !== undefined)
          invChanges['category_id'] = dto.categoryId;
        if (dto.brand !== undefined) invChanges['brand'] = dto.brand;
        if (dto.gender !== undefined) invChanges['gender'] = dto.gender;
        if (dto.supplierId !== undefined)
          invChanges['supplier_id'] = dto.supplierId;

        if (Object.keys(invChanges).length > 0) {
          const setClauses = Object.keys(invChanges)
            .map((col, i) => `${col} = $${i + 2}`)
            .join(', ');
          await qr.query(`UPDATE inventories SET ${setClauses} WHERE id = $1`, [
            inventoryId,
            ...Object.values(invChanges),
          ]);
        }
      }

      // ── 6. Procesar retiros explícitos ──────────────────────────────────
      for (const removeId of explicitRemovalIds) {
        const item = existing.items.find((i) => i.id === removeId)!;
        if (item.inventoryDetailId) {
          const [detail] = await qr.query(
            `SELECT stock FROM inventory_details WHERE id = $1 FOR UPDATE`,
            [item.inventoryDetailId],
          );
          if (detail) {
            const physicalStock = Number(detail.stock);
            const stockAfter = physicalStock - Number(item.quantity);

            await qr.query(
              `UPDATE inventory_details SET stock = $1 WHERE id = $2`,
              [stockAfter, item.inventoryDetailId],
            );

            await qr.query(
              `INSERT INTO inventory_movements
                 (inventory_detail_id, type, quantity,
                  stock_before, stock_after,
                  notes, reference_id, channel, created_by)
               VALUES ($1,'Ajuste',$2,$3,$4,
                       'Ajuste por retiro explícito de variante en edición de compra',
                       $5,'TIENDA_FISICA',$6)`,
              [
                item.inventoryDetailId,
                Number(item.quantity),
                physicalStock,
                stockAfter,
                id,
                userId,
              ],
            );
          }
        }
        await qr.query(`DELETE FROM supplier_purchase_items WHERE id = $1`, [
          item.id,
        ]);
      }

      // ── 7. Procesar variantes ────────────────────────────────────────────
      if (dto.variants && dto.variants.length > 0) {
        // ── 7a. Variantes EXISTENTES (con id y no retiradas) ───────────────
        for (const v of dto.variants) {
          if (!v.id || explicitRemovalIds.has(v.id)) continue;

          const item = existing.items.find((i) => i.id === v.id)!;

          const newQty =
            v.quantity !== undefined
              ? Number(v.quantity)
              : Number(item.quantity);
          const newUnitCost =
            v.unitCost !== undefined
              ? Number(v.unitCost)
              : Number(item.unitCost);
          const newSubtotal = Number((newQty * newUnitCost).toFixed(2));

          const hasExplicitAttrChange =
            v.size !== undefined ||
            v.color !== undefined ||
            v.material !== undefined ||
            v.colorBase !== undefined ||
            v.colorDetail !== undefined;

          if (!hasExplicitAttrChange) {
            await qr.query(
              `UPDATE supplier_purchase_items
               SET quantity = $1, unit_cost = $2, subtotal = $3
               WHERE id = $4`,
              [newQty, newUnitCost, newSubtotal, v.id],
            );

            if (item.inventoryDetailId) {
              const [detail] = await qr.query(
                `SELECT stock FROM inventory_details WHERE id = $1 FOR UPDATE`,
                [item.inventoryDetailId],
              );
              if (detail) {
                const stockBefore = Number(detail.stock);
                const diff = newQty - Number(item.quantity);
                const stockAfter = stockBefore + diff;

                await qr.query(
                  `UPDATE inventory_details
                   SET unit_cost = $1, stock = $2
                   WHERE id = $3`,
                  [newUnitCost, stockAfter, item.inventoryDetailId],
                );

                if (diff !== 0) {
                  const movType = diff > 0 ? 'Entrada' : 'Ajuste';
                  const movQty = Math.abs(diff);
                  const movNotes =
                    diff > 0
                      ? 'Ajuste por edición de compra — aumento de cantidad'
                      : 'Ajuste por edición de compra — reducción de cantidad';

                  await qr.query(
                    `INSERT INTO inventory_movements
                       (inventory_detail_id, type, quantity,
                        stock_before, stock_after,
                        notes, reference_id, channel, created_by)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,'TIENDA_FISICA',$8)`,
                    [
                      item.inventoryDetailId,
                      movType,
                      movQty,
                      stockBefore,
                      stockAfter,
                      movNotes,
                      id,
                      userId,
                    ],
                  );
                }
              }
            }
            continue;
          }

          let lockedDetail: any = null;
          if (item.inventoryDetailId) {
            const [detailRow] = await qr.query(
              `SELECT stock, size, color, material, color_base, color_detail
               FROM inventory_details WHERE id = $1 FOR UPDATE`,
              [item.inventoryDetailId],
            );
            lockedDetail = detailRow ?? null;
          }

          const currentSize = lockedDetail
            ? (lockedDetail.size ?? null)
            : (item.size ?? null);
          const currentColor = lockedDetail
            ? (lockedDetail.color ?? null)
            : (item.color ?? null);
          const currentMaterial = lockedDetail
            ? (lockedDetail.material ?? null)
            : (item.material ?? null);
          const currentColorBase = lockedDetail
            ? (lockedDetail.color_base ?? null)
            : (item.colorBase ?? null);
          const currentColorDetail = lockedDetail
            ? (lockedDetail.color_detail ?? null)
            : (item.colorDetail ?? null);

          const newSize = v.size !== undefined ? v.size : currentSize;
          const newColor = v.color !== undefined ? v.color : currentColor;
          const newMaterial =
            v.material !== undefined ? v.material : currentMaterial;
          const newColorBase =
            v.colorBase !== undefined ? v.colorBase : currentColorBase;
          const newColorDetail =
            v.colorDetail !== undefined ? v.colorDetail : currentColorDetail;

          if (
            inventoryId &&
            item.inventoryDetailId &&
            (newSize !== currentSize ||
              newColor !== currentColor ||
              newMaterial !== currentMaterial ||
              newColorBase !== currentColorBase ||
              newColorDetail !== currentColorDetail)
          ) {
            const [collision] = await qr.query(
              `SELECT id FROM inventory_details
               WHERE inventory_id = $1
                 AND id != $2
                 AND LOWER(TRIM(COALESCE(size, ''))) = LOWER(TRIM(COALESCE($3, '')))
                 AND LOWER(TRIM(COALESCE(color, ''))) = LOWER(TRIM(COALESCE($4, '')))
                 AND LOWER(TRIM(COALESCE(material, ''))) = LOWER(TRIM(COALESCE($5, '')))
                 AND LOWER(TRIM(COALESCE(color_base, ''))) = LOWER(TRIM(COALESCE($6, '')))
                 AND LOWER(TRIM(COALESCE(color_detail, ''))) = LOWER(TRIM(COALESCE($7, '')))
               LIMIT 1`,
              [
                inventoryId,
                item.inventoryDetailId,
                newSize ?? '',
                newColor ?? '',
                newMaterial ?? '',
                newColorBase ?? '',
                newColorDetail ?? '',
              ],
            );
            if (collision) {
              throw new ConflictException(
                `Ya existe una variante con esos atributos en este inventario`,
              );
            }
          }

          await qr.query(
            `UPDATE supplier_purchase_items
             SET size = $1, color = $2, material = $3, color_base = $4, color_detail = $5,
                 quantity = $6, unit_cost = $7, subtotal = $8
             WHERE id = $9`,
            [
              newSize,
              newColor,
              newMaterial,
              newColorBase,
              newColorDetail,
              newQty,
              newUnitCost,
              newSubtotal,
              v.id,
            ],
          );

          if (item.inventoryDetailId && lockedDetail) {
            const stockBefore = Number(lockedDetail.stock);
            const diff = newQty - Number(item.quantity);
            const stockAfter = stockBefore + diff;

            await qr.query(
              `UPDATE inventory_details
               SET size = $1, color = $2, material = $3, color_base = $4, color_detail = $5,
                   unit_cost = $6, stock = $7
               WHERE id = $8`,
              [
                newSize,
                newColor,
                newMaterial,
                newColorBase,
                newColorDetail,
                newUnitCost,
                stockAfter,
                item.inventoryDetailId,
              ],
            );

            // QA-09 & QA-11: solo insertar movimiento si la cantidad cambió (diff !== 0)
            if (diff !== 0) {
              const movType = diff > 0 ? 'Entrada' : 'Ajuste';
              const movQty = Math.abs(diff); // Cantidad = delta (ej. +3, no 13)
              const movNotes =
                diff > 0
                  ? 'Ajuste por edición de compra — aumento de cantidad'
                  : 'Ajuste por edición de compra — reducción de cantidad';

              await qr.query(
                `INSERT INTO inventory_movements
                   (inventory_detail_id, type, quantity,
                    stock_before, stock_after,
                    notes, reference_id, channel, created_by)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,'TIENDA_FISICA',$8)`,
                [
                  item.inventoryDetailId,
                  movType,
                  movQty,
                  stockBefore,
                  stockAfter,
                  movNotes,
                  id,
                  userId,
                ],
              );
            }
          }
        }

        // ── 7b. Variantes NUEVAS (sin id y no retiradas) ───────────────────
        const newVariants = dto.variants.filter((v) => !v.id && !v.remove);

        if (newVariants.length > 0 && inventoryId) {
          await this.validateNewVariantsDontExist(qr, inventoryId, newVariants);
          const skus = await this.generateSkusForVariants(
            qr,
            existing.productName,
            newVariants.length,
          );

          for (let i = 0; i < newVariants.length; i++) {
            const v = newVariants[i];
            const qty = Number(v.quantity);
            const cost = Number(v.unitCost);
            const subtotal = Number((qty * cost).toFixed(2));

            // INSERT supplier_purchase_item
            const [newItem] = await qr.query(
              `INSERT INTO supplier_purchase_items
                 (purchase_id, sku, size, color, material, color_base, color_detail, quantity, unit_cost, subtotal, inventory_detail_id)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NULL)
               RETURNING *`,
              [
                id,
                skus[i],
                v.size ?? null,
                v.color ?? null,
                v.material ?? null,
                v.colorBase ?? null,
                v.colorDetail ?? null,
                qty,
                cost,
                subtotal,
              ],
            );

            // INSERT inventory_detail vinculado al inventario
            const [newDetail] = await qr.query(
              `INSERT INTO inventory_details
                 (inventory_id, purchase_item_id, sku, size, color, material, color_base, color_detail, stock, unit_cost, min_stock)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0)
               RETURNING *`,
              [
                inventoryId,
                newItem.id,
                skus[i],
                v.size ?? null,
                v.color ?? null,
                v.material ?? null,
                v.colorBase ?? null,
                v.colorDetail ?? null,
                qty,
                cost,
              ],
            );

            // Enlazar item ↔ detail
            await qr.query(
              `UPDATE supplier_purchase_items SET inventory_detail_id = $1 WHERE id = $2`,
              [newDetail.id, newItem.id],
            );

            // Movimiento Entrada
            await qr.query(
              `INSERT INTO inventory_movements
                 (inventory_detail_id, type, quantity,
                  stock_before, stock_after,
                  notes, reference_id, channel, created_by)
               VALUES ($1,'Entrada',$2, 0,$3,
                       'Ingreso por edición de compra — variante nueva',
                       $4,'TIENDA_FISICA',$5)`,
              [newDetail.id, qty, qty, id, userId],
            );
          }
        }
      }

      // ── 8. Sincronizar variantes públicas + stock/estado ─────────────────
      if (inventoryId) {
        await this.ensureProductVariantConfigs(qr, inventoryId);
        await syncInventoryStockAndProduct(inventoryId, qr.manager);
      }

      // ── 9. Recalcular totalAmount y totalQuantity de la compra ───────────
      const totalRows = await qr.query(
        `SELECT
           COALESCE(SUM(quantity), 0)            AS total_quantity,
           COALESCE(SUM(quantity * unit_cost), 0) AS total_amount
         FROM supplier_purchase_items
         WHERE purchase_id = $1`,
        [id],
      );
      const totals = totalRows?.[0] ?? { total_quantity: 0, total_amount: 0 };
      const totalQuantity = Number(totals.total_quantity ?? 0);
      const roundedAmount = Number(Number(totals.total_amount ?? 0).toFixed(2));
      await qr.query(
        `UPDATE supplier_purchases
         SET total_quantity = $1, total_amount = $2
         WHERE id = $3`,
        [totalQuantity, roundedAmount, id],
      );

      await qr.commitTransaction();
      return this.findOneDto(id);
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  }

  /**
   * Garantiza que toda variante física del inventario tenga configuración
   * pública cuando el inventario ya está asociado a un producto.
   *
   * Se ejecuta con el mismo QueryRunner de la compra para conservar atomicidad.
   * No crea duplicados: solo inserta inventory_details aún no configurados.
   */
  private async ensureProductVariantConfigs(
    qr: QueryRunner,
    inventoryId: string,
  ): Promise<void> {
    await qr.query(
      `INSERT INTO product_variant_configs
         (product_id, inventory_detail_id, min_stock, created_at, updated_at)
       SELECT
         p.id,
         d.id,
         d.min_stock,
         NOW(),
         NOW()
       FROM products p
       INNER JOIN inventory_details d
         ON d.inventory_id = p.inventory_id
       LEFT JOIN product_variant_configs pvc
         ON pvc.product_id = p.id
        AND pvc.inventory_detail_id = d.id
       WHERE p.inventory_id = $1
         AND p.deleted_at IS NULL
         AND pvc.id IS NULL`,
      [inventoryId],
    );
  }

  // ── Helpers privados ──────────────────────────────────────────────────────

  /** RN-024 */
  private async validateActiveSupplier(
    qr: QueryRunner,
    supplierId: string,
  ): Promise<void> {
    const [supplier] = await qr.query(
      `SELECT id, deleted_at FROM suppliers WHERE id = $1`,
      [supplierId],
    );
    if (!supplier)
      throw new NotFoundException(`Proveedor ${supplierId} no encontrado`);
    if (supplier.deleted_at)
      throw new NotFoundException('El proveedor ya no está activo');
  }

  private async validateCategory(
    qr: QueryRunner,
    categoryId: number,
  ): Promise<void> {
    const [category] = await qr.query(
      `SELECT id FROM categories WHERE id = $1`,
      [categoryId],
    );
    if (!category)
      throw new NotFoundException(`Categoría ${categoryId} no encontrada`);
  }

  /** RN-029: mismo usuario + mismo proveedor + mismo total en < 30 s */
  private async checkDuplicatePurchase(
    qr: QueryRunner,
    userId: string,
    supplierId: string,
    totalAmount: number,
  ): Promise<void> {
    const since = new Date(Date.now() - 30_000);

    const duplicate = await qr.manager
      .createQueryBuilder(SupplierPurchase, 'p')
      .where('p.createdBy = :userId', { userId })
      .andWhere('p.supplierId = :supplierId', { supplierId })
      .andWhere('p.totalAmount = :total', { total: totalAmount })
      .andWhere('p.createdAt >= :since', { since })
      .getOne();

    if (duplicate) {
      throw new ConflictException(
        'Posible doble envío detectado. El mismo usuario ya registró una compra ' +
          'idéntica en los últimos 30 segundos.',
      );
    }
  }

  private validateCatalogAttributes(dto: CreateNewProductPurchaseDto): void {
    const rawContext = (dto.catalogContext || 'a').trim().toLowerCase();
    const isCatalogB = [
      'b',
      'jewelry',
      'joyeria',
      'joyería',
      'material_colors',
    ].includes(rawContext);
    const isCatalogC = ['c', 'general', 'marca_precio'].includes(rawContext);
    const isCatalogA = !isCatalogB && !isCatalogC;

    for (const v of dto.variants) {
      if (v.destination || v.invoiceNumber || v.expirationDate) {
        throw new UnprocessableEntityException(
          'Atributos no aprobados (destino, N.º factura o vencimiento) no están permitidos en esta versión',
        );
      }

      if (isCatalogA) {
        if (v.material || v.colorBase || v.colorDetail) {
          throw new UnprocessableEntityException(
            `Atributos de joyería/material no permitidos para catálogo ${dto.catalogContext || 'A'}`,
          );
        }
        if (!v.size || !v.color) {
          throw new UnprocessableEntityException(
            'Talla y color son obligatorios para el catálogo de indumentaria/calzado',
          );
        }
      } else if (isCatalogB) {
        if (dto.gender) {
          throw new UnprocessableEntityException(
            'El atributo género no aplica para el catálogo de joyería',
          );
        }
        if (!v.material && !v.colorBase && !v.colorDetail) {
          throw new UnprocessableEntityException(
            'Material o color base es obligatorio para el catálogo de joyería',
          );
        }
      }
    }
  }

  /** Variantes con misma clave de identidad en el mismo arreglo */
  private validateDuplicateVariants(
    variants: Array<{
      size?: string;
      color?: string;
      quantity?: number;
      unitCost?: number;
      material?: string;
      colorBase?: string;
      colorDetail?: string;
    }>,
    catalogContext?: string,
  ): void {
    const rawContext = (catalogContext || 'a').trim().toLowerCase();
    const isCatalogB = [
      'b',
      'jewelry',
      'joyeria',
      'joyería',
      'material_colors',
    ].includes(rawContext);

    const seen = new Set<string>();
    for (const v of variants) {
      if (v.quantity !== undefined) {
        if (!Number.isInteger(Number(v.quantity)) || Number(v.quantity) <= 0) {
          throw new UnprocessableEntityException(
            `La cantidad de la variante debe ser un entero positivo mayor a 0 (recibido: ${v.quantity})`,
          );
        }
      }
      if (v.unitCost !== undefined) {
        if (Number(v.unitCost) < 0 || isNaN(Number(v.unitCost))) {
          throw new UnprocessableEntityException(
            `El costo unitario de la variante no puede ser negativo (recibido: ${v.unitCost})`,
          );
        }
      }

      let key: string;
      if (isCatalogB || v.material || v.colorBase || v.colorDetail) {
        const mat = (v.material || '').trim().toLowerCase();
        const base = (v.colorBase || '').trim().toLowerCase();
        const detail = (v.colorDetail || '').trim().toLowerCase();
        key = `${mat}|${base}|${detail}`;
      } else {
        const size = (v.size || '').trim().toLowerCase();
        const color = (v.color || '').trim().toLowerCase();
        key = `${size}|${color}`;
      }

      if (seen.has(key)) {
        throw new UnprocessableEntityException(
          `Variante duplicada: "${key}" aparece más de una vez en el payload`,
        );
      }
      seen.add(key);
    }
  }

  /** Evita agregar una variante nueva que ya existe en el inventario */
  private async validateNewVariantsDontExist(
    qr: QueryRunner,
    inventoryId: string,
    variants: Array<{
      size?: string;
      color?: string;
      material?: string;
      colorBase?: string;
      colorDetail?: string;
    }>,
  ): Promise<void> {
    for (const v of variants) {
      const size = (v.size ?? '').trim();
      const color = (v.color ?? '').trim();
      const material = (v.material ?? '').trim();
      const colorBase = (v.colorBase ?? '').trim();
      const colorDetail = (v.colorDetail ?? '').trim();
      const [existing] = await qr.query(
        `SELECT id FROM inventory_details
         WHERE inventory_id = $1
           AND LOWER(TRIM(COALESCE(size, ''))) = LOWER(TRIM($2))
           AND LOWER(TRIM(COALESCE(color, ''))) = LOWER(TRIM($3))
           AND LOWER(TRIM(COALESCE(material, ''))) = LOWER(TRIM($4))
           AND LOWER(TRIM(COALESCE(color_base, ''))) = LOWER(TRIM($5))
           AND LOWER(TRIM(COALESCE(color_detail, ''))) = LOWER(TRIM($6))
         LIMIT 1`,
        [inventoryId, size, color, material, colorBase, colorDetail],
      );
      if (existing) {
        throw new ConflictException(
          `La variante ya existe en este inventario. Usa existingVariants para reabastecerla.`,
        );
      }
    }
  }

  /**
   * RN-006: genera SKUs con hasta 5 reintentos por colisión.
   * Formato: PREFIJO-YYYYMMDD-NNN
   */
  private async generateSkusForVariants(
    qr: QueryRunner,
    productName: string,
    count: number,
  ): Promise<string[]> {
    const skus: string[] = [];

    for (let i = 0; i < count; i++) {
      let sku: string | null = null;
      let attempts = 0;

      while (attempts < 5) {
        const candidate = this.buildSku(productName, i + attempts * 1000);
        const [existing] = await qr.query(
          `SELECT id FROM inventory_details WHERE sku = $1 LIMIT 1`,
          [candidate],
        );
        if (!existing) {
          sku = candidate;
          break;
        }
        attempts++;
      }

      if (!sku) {
        throw new InternalServerErrorException(
          `No se pudo generar un SKU único para la variante ${i + 1} tras 5 intentos`,
        );
      }

      skus.push(sku);
    }

    return skus;
  }

  /** RN-006: PREFIJO-TIMESTAMP-VARIANTE */
  private buildSku(productName: string, index: number): string {
    const prefix = productName
      .substring(0, 3)
      .toUpperCase()
      .replace(/[^A-Z]/g, 'X')
      .padEnd(3, 'X');
    const timestamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const variant = String(index + 1).padStart(3, '0');
    return `${prefix}-${timestamp}-${variant}`;
  }

  /**
   * Genera referencia legible y única: CP-0001, CP-0002…
   * Bloquea con FOR UPDATE para evitar colisiones concurrentes.
   */
  private async generateReference(qr: QueryRunner): Promise<string> {
    const [row] = await qr.query(
      `SELECT reference FROM supplier_purchases
       WHERE reference IS NOT NULL
       ORDER BY reference DESC
       LIMIT 1
       FOR UPDATE`,
    );

    let nextNumber = 1;
    if (row?.reference) {
      const current = parseInt(row.reference.replace('CP-', ''), 10);
      if (!isNaN(current)) nextNumber = current + 1;
    }

    return `CP-${String(nextNumber).padStart(4, '0')}`;
  }

  /**
   * Valida que cada inventoryDetailId pertenece al inventoryId indicado
   * y adquiere SELECT FOR UPDATE.
   */
  private async validateAndLockInventoryDetails(
    qr: QueryRunner,
    inventoryId: string,
    detailIds: string[],
  ): Promise<any[]> {
    const details: any[] = [];

    // Bloqueo canónico de inventario padre primero
    await qr.query(`SELECT id FROM inventories WHERE id = $1 FOR UPDATE`, [
      inventoryId,
    ]);

    // Ordenamiento canónico determinista ASC para prevenir deadlocks
    const sortedDetailIds = [...new Set(detailIds)].sort((a, b) =>
      a.localeCompare(b),
    );

    for (const detailId of sortedDetailIds) {
      const [detail] = await qr.query(
        `SELECT * FROM inventory_details WHERE id = $1 FOR UPDATE`,
        [detailId],
      );

      if (!detail) {
        throw new NotFoundException(
          `Detalle de inventario ${detailId} no encontrado`,
        );
      }
      if (detail.inventory_id !== inventoryId) {
        throw new ConflictException(
          `El detalle ${detailId} no pertenece al inventario ${inventoryId}`,
        );
      }

      details.push(detail);
    }

    return details;
  }

  // ── Mapper entidad → DTO de respuesta ─────────────────────────────────────
  private mapToResponseDto(p: SupplierPurchase): PurchaseResponseDto {
    const dto = new PurchaseResponseDto();

    dto.id = p.id;
    dto.reference = p.reference ?? '';
    dto.type = p.type;
    dto.productName = p.productName;
    dto.brand = p.brand ?? '';
    dto.categoryId = p.categoryId ?? 0;
    dto.gender = p.gender ?? null;
    dto.purchaseDate = p.purchaseDate ?? '';
    dto.totalAmount = Number(p.totalAmount);
    dto.totalQuantity = Number(p.totalQuantity);
    dto.invoiceUrl = p.invoiceUrl;
    dto.status = p.status;
    dto.inventoryId = p.inventoryId;
    dto.catalogContext = (p as any).catalogContext ?? (p.gender ? 'a' : 'b');
    dto.createdAt = p.createdAt;
    dto.deletedAt = p.deletedAt;

    if (p.supplier) {
      const s = new SupplierSummaryDto();
      s.id = p.supplier.id;
      s.name = (p.supplier as any).name ?? '';
      dto.supplier = s;
    } else {
      dto.supplier = { id: p.supplierId, name: '' };
    }

    if (p.createdByUser) {
      const u = new UserSummaryDto();
      u.id = p.createdByUser.id;
      u.firstName = (p.createdByUser as any).firstName ?? '';
      u.lastName = (p.createdByUser as any).lastName ?? '';
      dto.createdBy = u;
    } else {
      dto.createdBy = { id: p.createdBy, firstName: '', lastName: '' };
    }

    // FIX: se añade inventoryDetailId al mapeo de cada item para que el
    // Frontend pueda vincular variante ↔ inventory_detail sin GET adicional.
    dto.items = (p.items ?? []).map((item) => {
      const i = new PurchaseItemResponseDto();
      i.id = item.id;
      i.sku = item.sku;
      i.size = item.size ?? null;
      i.color = item.color ?? null;
      i.material = item.material ?? null;
      i.colorBase = item.colorBase ?? null;
      i.colorDetail = item.colorDetail ?? null;
      i.quantity = Number(item.quantity);
      i.unitCost = Number(item.unitCost);
      i.subtotal = Number(item.subtotal);
      i.inventoryDetailId = item.inventoryDetailId ?? null;
      return i;
    });

    return dto;
  }
}
