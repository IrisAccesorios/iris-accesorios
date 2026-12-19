import {
  Injectable,
  NotFoundException,
  ConflictException,
  UnprocessableEntityException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, IsNull, Not, Brackets } from 'typeorm';
import { randomUUID } from 'crypto';
import { NeonStorageService } from '../storage/neon-storage.service';
import { CustomerNotificationsService } from '../notifications/services/customer-notifications.service';
import { Product } from './entities/product.entity';
import { ProductImage } from './entities/product-image.entity';
import { ProductTag } from './entities/product-tag.entity';
import { ProductVariantConfig } from './entities/product-variant-config.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryStatus } from '../inventory/enums/inventory-status.enum';
import { ProductStatus } from './enums/product-status.enum';
import { ProductGender } from '../purchases/enums/product-gender.enum';
import { PRODUCT_STATUS_TRANSITIONS } from './constants/product-status-transitions.constant';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { UpdateProductStatusDto } from './dto/update-product-status.dto';
import { ProductFilterDto, SortOrder } from './dto/product-filter.dto';
import {
  PublicProductFilterDto,
  PublicAvailability,
  PublicGender,
} from './dto/public-product-filter.dto';
import { RelatedProductsQueryDto } from './dto/related-products-query.dto';
import { ProductResponseDto } from './dto/product-response.dto';
import {
  PublicProductResponseDto,
  PublicProductDetailResponseDto,
} from './dto/public-product-response.dto';
import {
  PublicProductFilterOptionsQueryDto,
  PublicProductFilterOptionsResponseDto,
  FilterGroupDto,
  FilterOptionValueDto,
} from './dto/public-product-filter-options.dto';
import { UploadImageResponseDto } from './dto/upload-image-response.dto';
import { GetPosProductsQueryDto } from './dto/get-pos-products-query.dto';
import { PosProductResponseDto } from './dto/pos-product-response.dto';
import { PosProductVariantsResponseDto } from './dto/pos-product-variants-response.dto';
import { ProductSpecification } from './helpers/product-specification.helper';
import {
  PaginatedResponseDto,
  createPaginatedResponse,
} from '../../common/dto/paginated-response.dto';

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    private readonly dataSource: DataSource,
    private readonly neonStorage: NeonStorageService,
    @Optional()
    private readonly customerNotificationsService?: CustomerNotificationsService,
  ) {}

  private calcEffectivePrice(
    salePrice: number,
    discount: number | null,
    discountStartsAt?: Date | null,
    discountEndsAt?: Date | null,
  ): number {
    const disc = Number(discount ?? 0);
    const price = Number(salePrice ?? 0);
    if (disc > 0 && discountEndsAt) {
      const endsAt = new Date(discountEndsAt);
      if (!isNaN(endsAt.getTime()) && endsAt < new Date()) {
        this.logger.warn(
          `Descuento de ${disc}% expiró el ${endsAt.toISOString()} para el producto con precio $${price}`,
        );
      }
    }
    return ProductSpecification.calculateEffectivePrice(
      salePrice,
      discount,
      discountStartsAt,
      discountEndsAt,
    );
  }

  private async getActiveReservationsMap(
    detailIds: string[],
    branchId?: string | null,
  ): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!detailIds || detailIds.length === 0) return map;

    try {
      if (typeof this.dataSource?.query === 'function') {
        let sql = `
          SELECT inventory_detail_id, COALESCE(SUM(quantity), 0) AS reserved_qty
          FROM inventory_reservations
          WHERE inventory_detail_id = ANY($1)
            AND status = 'ACTIVE'
            AND expires_at > NOW()
        `;
        const params: any[] = [detailIds];
        if (branchId) {
          sql += ` AND branch_id = $2`;
          params.push(branchId);
        }
        sql += ` GROUP BY inventory_detail_id`;

        const rows = await this.dataSource.query(sql, params);
        for (const row of rows || []) {
          map.set(row.inventory_detail_id, Number(row.reserved_qty));
        }
      }
    } catch (err) {
      this.logger.warn(`Could not query active reservations: ${err}`);
    }

    return map;
  }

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

  private validateDiscountPeriod(
    discount: number | null | undefined,
    discountStartsAt?: string | Date | null,
    discountEndsAt?: string | Date | null,
  ): void {
    if (discount !== undefined && discount !== null) {
      const numDiscount = Number(discount);
      if (isNaN(numDiscount) || numDiscount < 0 || numDiscount > 100) {
        throw new UnprocessableEntityException(
          'El porcentaje de descuento debe ser un número entre 0 y 100',
        );
      }
    }

    const discountValue = Number(discount ?? 0);
    const hasStartDate =
      discountStartsAt !== undefined &&
      discountStartsAt !== null &&
      discountStartsAt !== '';
    const hasEndDate =
      discountEndsAt !== undefined &&
      discountEndsAt !== null &&
      discountEndsAt !== '';

    if (discountValue === 0) {
      if (hasStartDate || hasEndDate) {
        throw new UnprocessableEntityException(
          'Las fechas de descuento deben ser nulas cuando el descuento es 0',
        );
      }
      return;
    }

    if (!hasEndDate) {
      throw new UnprocessableEntityException(
        'Debe proporcionar una fecha de fin para el descuento',
      );
    }

    const endsAt = new Date(discountEndsAt);
    if (isNaN(endsAt.getTime()) || endsAt <= new Date()) {
      throw new UnprocessableEntityException(
        'La fecha de fin del descuento debe ser una fecha válida mayor a la fecha actual',
      );
    }

    if (hasStartDate) {
      const startsAt = new Date(discountStartsAt);
      if (isNaN(startsAt.getTime()) || startsAt >= endsAt) {
        throw new UnprocessableEntityException(
          'La fecha de inicio del descuento debe ser válida y anterior a la fecha de fin',
        );
      }
    }
  }

  async uploadProductImage(
    file?: Express.Multer.File,
  ): Promise<UploadImageResponseDto> {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Debe proporcionar un archivo de imagen');
    }
    if (!['image/png', 'image/jpeg', 'image/jpg'].includes(file.mimetype)) {
      throw new BadRequestException('Solo se permiten imágenes PNG y JPEG');
    }

    const fileExt = file.mimetype === 'image/png' ? '.png' : '.jpg';
    const fileName = `${randomUUID()}${fileExt}`;
    const imageUrl = await this.neonStorage.upload(
      file.buffer,
      `products/${fileName}`,
      file.mimetype,
    );

    return {
      data: {
        imageUrl,
        fileName,
        sizeBytes: file.size,
      },
      statusCode: 201,
    };
  }

  private buildInventoryAlreadyPublishedException(): ConflictException {
    return new ConflictException({
      code: 'INVENTORY_ALREADY_PUBLISHED',
      message:
        'El inventario seleccionado ya se encuentra asociado a un producto activo',
    });
  }

  private isInventoryUniqueViolation(
    error: any,
    hasInventoryId: boolean,
  ): boolean {
    const pgCode = error?.code ?? error?.driverError?.code;
    if (pgCode !== '23505') {
      return false;
    }
    const constraint = String(
      error?.constraint ?? error?.driverError?.constraint ?? '',
    ).toLowerCase();
    const detail = String(
      error?.detail ?? error?.driverError?.detail ?? '',
    ).toLowerCase();
    if (constraint || detail) {
      if (
        constraint.includes('inventory_detail') ||
        detail.includes('inventory_detail_id')
      ) {
        return false;
      }
      if (constraint.includes('inventory') || detail.includes('inventory_id')) {
        return true;
      }
    }
    return hasInventoryId;
  }

  async create(
    createProductDto: CreateProductDto,
    user?: any,
  ): Promise<ProductResponseDto> {
    const {
      inventoryId,
      commercialName,
      description,
      salePrice,
      discount,
      discountStartsAt,
      discountEndsAt,
      status,
      isPublished = false,
      imageUrls = [],
      tags = [],
      variantConfigs = [],
    } = createProductDto;

    const safeImageUrls = imageUrls || [];
    const safeTags = tags || [];
    const safeVariantConfigs = variantConfigs || [];
    if (safeVariantConfigs.length > 0) {
      const detailIds = safeVariantConfigs.map((vc) => vc.inventoryDetailId);
      const uniqueIds = new Set(detailIds);
      if (detailIds.length !== uniqueIds.size) {
        throw new UnprocessableEntityException(
          'No se permiten configuraciones de variante duplicadas',
        );
      }
    }
    const actorId = user?.id ?? user?.userId ?? null;

    // Regla RN-P-003: Advertencia mediante Logger.warn cuando salePrice === 0
    if (Number(salePrice) === 0) {
      this.logger.warn(
        `Creando producto "${commercialName}" con precio de venta igual a cero.`,
      );
    }

    // Regla RN-P-005: Validaciones de descuento y vigencia.
    this.validateDiscountPeriod(discount, discountStartsAt, discountEndsAt);

    // Validación de cantidad de imágenes (máximo 10)
    if (safeImageUrls.length > 10) {
      throw new UnprocessableEntityException(
        'Se permite un máximo de 10 imágenes por producto',
      );
    }

    // Validación de cantidad de etiquetas (máximo 20)
    if (safeTags.length > 20) {
      throw new UnprocessableEntityException(
        'Se permite un máximo de 20 etiquetas por producto',
      );
    }

    // Deduplicación silenciosa de etiquetas
    const deduplicatedTags = Array.from(
      new Set(safeTags.map((t) => t.trim())),
    ).filter((t) => t.length > 0);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      let finalVariantConfigs = [...safeVariantConfigs];
      // 1. Validación de Inventario
      if (inventoryId) {
        const inventory = await queryRunner.manager.findOne(Inventory, {
          where: { id: inventoryId },
        });

        if (!inventory) {
          throw new NotFoundException('El inventario especificado no existe');
        }

        // RN-P-001: Verificar estado de inventario
        if (inventory.status === InventoryStatus.OUT_OF_STOCK) {
          throw new ConflictException(
            'El inventario seleccionado no tiene stock disponible',
          );
        }

        // Compatibilidad con borrados/descontinuados anteriores: un producto eliminado o
        // DISCONTINUED podía conservar inventory_id y bloquear la restricción UNIQUE al
        // republicar el inventario. Liberamos relaciones de filas eliminadas o descontinuadas.
        await queryRunner.manager.update(
          Product,
          [
            {
              inventoryId,
              deletedAt: Not(IsNull()),
            },
            {
              inventoryId,
              status: ProductStatus.DISCONTINUED,
            },
          ],
          {
            inventoryId: null,
          },
        );

        // RN-P-002: Verificar que no exista otro producto activo asociado al mismo inventory_id
        const existingActiveProduct = await queryRunner.manager
          .createQueryBuilder(Product, 'product')
          .where('product.inventory_id = :inventoryId', { inventoryId })
          .andWhere('product.status != :discontinued', {
            discontinued: ProductStatus.DISCONTINUED,
          })
          .andWhere('product.deleted_at IS NULL')
          .getOne();

        if (existingActiveProduct) {
          throw this.buildInventoryAlreadyPublishedException();
        }

        // Si finalVariantConfigs está vacío, autogeneramos para todos los detalles del inventario
        if (finalVariantConfigs.length === 0) {
          const details = await queryRunner.manager.find(InventoryDetail, {
            where: { inventoryId },
          });
          finalVariantConfigs = details.map((d) => ({
            inventoryDetailId: d.id,
            minStock: d.minStock ?? 0,
          }));
        }
      }

      // Validación de variantes
      if (finalVariantConfigs.length > 0) {
        if (!inventoryId) {
          throw new UnprocessableEntityException(
            'Debe asociar un inventario para configurar variantes',
          );
        }

        for (const vc of finalVariantConfigs) {
          const detail = await queryRunner.manager.findOne(InventoryDetail, {
            where: { id: vc.inventoryDetailId, inventoryId },
          });

          if (!detail) {
            throw new UnprocessableEntityException(
              `La variante con ID ${vc.inventoryDetailId} no pertenece al inventario seleccionado`,
            );
          }
        }
      }

      // --- Transacción T7-1: Inserción secuencial ---

      // Step 1: INSERT products
      const productEntity = queryRunner.manager.create(Product, {
        inventoryId: inventoryId ?? null,
        commercialName,
        description: description ?? null,
        salePrice,
        discount: discount ?? 0,
        discountStartsAt: discountStartsAt ? new Date(discountStartsAt) : null,
        discountEndsAt: discountEndsAt ? new Date(discountEndsAt) : null,
        status: status ?? ProductStatus.DRAFT,
        isPublished,
        publishedAt: isPublished ? new Date() : null,
        createdById: actorId,
        updatedById: actorId,
      });

      const savedProduct = await queryRunner.manager.save(
        Product,
        productEntity,
      );

      // Step 2: INSERT product_images
      if (safeImageUrls.length > 0) {
        const imageEntities = safeImageUrls.map((url, index) =>
          queryRunner.manager.create(ProductImage, {
            productId: savedProduct.id,
            imageUrl: url,
            sortOrder: index,
          }),
        );
        await queryRunner.manager.save(ProductImage, imageEntities);
      }

      // Step 3: INSERT product_tags
      if (deduplicatedTags.length > 0) {
        const tagEntities = deduplicatedTags.map((tag) =>
          queryRunner.manager.create(ProductTag, {
            productId: savedProduct.id,
            tag,
          }),
        );
        await queryRunner.manager.save(ProductTag, tagEntities);
      }

      // Step 4: INSERT product_variant_config & Step 5: UPDATE inventory_details
      if (finalVariantConfigs.length > 0) {
        const variantEntities = finalVariantConfigs.map((vc) =>
          queryRunner.manager.create(ProductVariantConfig, {
            productId: savedProduct.id,
            inventoryDetailId: vc.inventoryDetailId,
            minStock: vc.minStock,
          }),
        );
        await queryRunner.manager.save(ProductVariantConfig, variantEntities);

        for (const vc of finalVariantConfigs) {
          await queryRunner.manager.update(
            InventoryDetail,
            { id: vc.inventoryDetailId },
            { minStock: vc.minStock },
          );
        }
      }

      await queryRunner.commitTransaction();

      // Consulta final post-commit
      const createdProduct = await this.findOneEntity(savedProduct.id);
      return ProductResponseDto.fromEntity(
        createdProduct,
        this.calcEffectivePrice(
          createdProduct.salePrice,
          createdProduct.discount,
          createdProduct.discountStartsAt,
          createdProduct.discountEndsAt,
        ),
      );
    } catch (error: any) {
      if (queryRunner.isTransactionActive !== false) {
        await queryRunner.rollbackTransaction();
      }
      if (this.isInventoryUniqueViolation(error, Boolean(inventoryId))) {
        this.logger.warn(
          `Conflicto de publicación duplicada (23505) para inventoryId=${inventoryId ?? 'unknown'}`,
        );
        throw this.buildInventoryAlreadyPublishedException();
      }
      this.logger.error(
        `Error en transacción T7-1 al crear producto: ${error?.message ?? 'Error desconocido'}`,
      );
      throw error;
    } finally {
      await queryRunner.release();
    }
  }

  async update(
    id: string,
    updateProductDto: UpdateProductDto,
    user?: any,
  ): Promise<ProductResponseDto> {
    // 1. Restricción de inventoryId: no se permite modificar la relación de inventario
    if (updateProductDto.inventoryId !== undefined) {
      throw new UnprocessableEntityException(
        'No se permite modificar el inventario asociado al producto',
      );
    }

    if (updateProductDto.status !== undefined) {
      throw new UnprocessableEntityException(
        'El estado debe actualizarse mediante PATCH /products/:id/status',
      );
    }

    // 2. Validación del producto existente y estado
    const product = await this.findOneEntity(id);

    if (product.status === ProductStatus.DISCONTINUED) {
      throw new ConflictException(
        'Un producto discontinuado no puede ser modificado',
      );
    }

    const oldEffectivePrice = this.calcEffectivePrice(
      product.salePrice,
      product.discount,
      product.discountStartsAt,
      product.discountEndsAt,
    );

    // 3. Validaciones combinadas de descuento (RN-P-005)
    const isClearingDiscount =
      updateProductDto.discount === 0 || updateProductDto.discount === null;

    const effectiveDiscount =
      updateProductDto.discount !== undefined
        ? updateProductDto.discount !== null
          ? updateProductDto.discount
          : 0
        : product.discount;

    const effectiveDiscountEndsAt =
      updateProductDto.discountEndsAt !== undefined
        ? updateProductDto.discountEndsAt
        : isClearingDiscount
          ? null
          : product.discountEndsAt;

    const effectiveDiscountStartsAt =
      updateProductDto.discountStartsAt !== undefined
        ? updateProductDto.discountStartsAt
        : isClearingDiscount
          ? null
          : product.discountStartsAt;

    const hasDiscountChanges =
      updateProductDto.discount !== undefined ||
      updateProductDto.discountStartsAt !== undefined ||
      updateProductDto.discountEndsAt !== undefined;

    if (hasDiscountChanges) {
      this.validateDiscountPeriod(
        effectiveDiscount,
        effectiveDiscountStartsAt,
        effectiveDiscountEndsAt,
      );
    }

    // Validaciones opcionales de arreglos si vienen en el DTO
    if (updateProductDto.imageUrls !== undefined) {
      const safeImageUrls = updateProductDto.imageUrls || [];
      if (safeImageUrls.length > 10) {
        throw new UnprocessableEntityException(
          'Se permite un máximo de 10 imágenes por producto',
        );
      }
    }

    if (updateProductDto.tags !== undefined) {
      const safeTags = updateProductDto.tags || [];
      if (safeTags.length > 20) {
        throw new UnprocessableEntityException(
          'Se permite un máximo de 20 etiquetas por producto',
        );
      }
    }

    let finalVariantConfigs: any[] | undefined = undefined;
    if (updateProductDto.variantConfigs !== undefined) {
      const safeVariantConfigs = updateProductDto.variantConfigs || [];
      const detailIds = safeVariantConfigs.map((vc) => vc.inventoryDetailId);
      const uniqueIds = new Set(detailIds);
      if (detailIds.length !== uniqueIds.size) {
        throw new UnprocessableEntityException(
          'No se permiten configuraciones de variante duplicadas',
        );
      }

      finalVariantConfigs = [...safeVariantConfigs];
      if (finalVariantConfigs.length === 0 && product.inventoryId) {
        const details = await this.dataSource
          .getRepository(InventoryDetail)
          .find({
            where: { inventoryId: product.inventoryId },
          });
        finalVariantConfigs = details.map((d) => ({
          inventoryDetailId: d.id,
          minStock: d.minStock ?? 0,
        }));
      }

      if (finalVariantConfigs.length > 0) {
        if (!product.inventoryId) {
          throw new UnprocessableEntityException(
            'El producto no tiene un inventario asociado para configurar variantes',
          );
        }

        for (const vc of finalVariantConfigs) {
          const detail = await this.dataSource
            .getRepository(InventoryDetail)
            .findOne({
              where: {
                id: vc.inventoryDetailId,
                inventoryId: product.inventoryId,
              },
            });

          if (!detail) {
            throw new UnprocessableEntityException(
              `La variante con ID ${vc.inventoryDetailId} no pertenece al inventario del producto`,
            );
          }
        }
      }
    }

    const actorId = user?.id ?? user?.userId ?? null;
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Paso 1 — Actualizar products (partial merge)
      const updateData: any = {};
      if (updateProductDto.commercialName !== undefined) {
        updateData.commercialName = updateProductDto.commercialName;
      }
      if (updateProductDto.description !== undefined) {
        updateData.description = updateProductDto.description;
      }
      if (updateProductDto.salePrice !== undefined) {
        updateData.salePrice = updateProductDto.salePrice;
      }
      if (updateProductDto.discount !== undefined) {
        updateData.discount =
          updateProductDto.discount !== null ? updateProductDto.discount : 0;
        if (updateData.discount === 0) {
          if (updateProductDto.discountStartsAt === undefined) {
            updateData.discountStartsAt = null;
          }
          if (updateProductDto.discountEndsAt === undefined) {
            updateData.discountEndsAt = null;
          }
        }
      }
      if (updateProductDto.discountStartsAt !== undefined) {
        updateData.discountStartsAt = updateProductDto.discountStartsAt
          ? new Date(updateProductDto.discountStartsAt)
          : null;
      }
      if (updateProductDto.discountEndsAt !== undefined) {
        updateData.discountEndsAt = updateProductDto.discountEndsAt
          ? new Date(updateProductDto.discountEndsAt)
          : null;
      }
      if (actorId) {
        updateData.updatedById = actorId;
      }

      if (Object.keys(updateData).length > 0) {
        await queryRunner.manager.update(Product, { id }, updateData);
      }

      // Paso 2 — Actualizar imágenes (si imageUrls viene en DTO)
      if (updateProductDto.imageUrls !== undefined) {
        await queryRunner.manager.delete(ProductImage, { productId: id });
        const safeImageUrls = updateProductDto.imageUrls || [];
        if (safeImageUrls.length > 0) {
          const imageEntities = safeImageUrls.map((url, index) =>
            queryRunner.manager.create(ProductImage, {
              productId: id,
              imageUrl: url,
              sortOrder: index,
            }),
          );
          await queryRunner.manager.save(ProductImage, imageEntities);
        }
      }

      // Paso 3 — Actualizar etiquetas (si tags viene en DTO)
      if (updateProductDto.tags !== undefined) {
        await queryRunner.manager.delete(ProductTag, { productId: id });
        const safeTags = updateProductDto.tags || [];
        const deduplicatedTags = Array.from(
          new Set(safeTags.map((t) => t.trim())),
        ).filter((t) => t.length > 0);

        if (deduplicatedTags.length > 0) {
          const tagEntities = deduplicatedTags.map((tag) =>
            queryRunner.manager.create(ProductTag, {
              productId: id,
              tag,
            }),
          );
          await queryRunner.manager.save(ProductTag, tagEntities);
        }
      }

      // Paso 4 — Actualizar variantes (si variantConfigs viene en DTO)
      if (finalVariantConfigs !== undefined) {
        await queryRunner.manager.delete(ProductVariantConfig, {
          productId: id,
        });

        if (finalVariantConfigs.length > 0) {
          const variantEntities = finalVariantConfigs.map((vc) =>
            queryRunner.manager.create(ProductVariantConfig, {
              productId: id,
              inventoryDetailId: vc.inventoryDetailId,
              minStock: vc.minStock,
            }),
          );
          await queryRunner.manager.save(ProductVariantConfig, variantEntities);

          // Paso 5 — Actualizar min_stock en inventory_details
          for (const vc of finalVariantConfigs) {
            await queryRunner.manager.update(
              InventoryDetail,
              { id: vc.inventoryDetailId },
              { minStock: vc.minStock },
            );
          }
        }
      }

      await queryRunner.commitTransaction();
    } catch (error: any) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      this.logger.error(
        `Error en transacción T7-2 al actualizar producto con ID ${id}: ${error.message}`,
        error.stack,
      );
      throw error;
    } finally {
      await queryRunner.release();
    }

    const updatedProduct = await this.findOneEntity(id);
    const newEffectivePrice = this.calcEffectivePrice(
      updatedProduct.salePrice,
      updatedProduct.discount,
      updatedProduct.discountStartsAt,
      updatedProduct.discountEndsAt,
    );

    const isFutureDiscount =
      updatedProduct.discountStartsAt &&
      new Date(updatedProduct.discountStartsAt).getTime() > Date.now();

    if (
      updatedProduct.isPublished &&
      updatedProduct.status === ProductStatus.ACTIVE &&
      !isFutureDiscount &&
      oldEffectivePrice > newEffectivePrice
    ) {
      if (this.customerNotificationsService) {
        try {
          await this.customerNotificationsService.notifyPriceDropForProduct({
            productId: updatedProduct.id,
            commercialName: updatedProduct.commercialName,
            oldPrice: oldEffectivePrice,
            newPrice: newEffectivePrice,
            discountPercentage: updatedProduct.discount,
          });
        } catch (notifError: any) {
          this.logger.error(
            `Error al emitir notificaciones de rebaja para el producto ${updatedProduct.id}: ${notifError.message}`,
            notifError.stack,
          );
        }
      }
    }

    return ProductResponseDto.fromEntity(updatedProduct, newEffectivePrice);
  }

  async updateStatus(
    id: string,
    updateStatusDto: UpdateProductStatusDto,
    user?: any,
  ): Promise<ProductResponseDto> {
    const product = await this.findOneEntity(id);
    const currentStatus = product.status;
    const newStatus = updateStatusDto.status;

    // Validación de máquina de estados
    const allowedTransitions = PRODUCT_STATUS_TRANSITIONS[currentStatus] || [];
    if (
      currentStatus !== newStatus &&
      !allowedTransitions.includes(newStatus)
    ) {
      throw new ConflictException(
        `La transición ${currentStatus} → ${newStatus} no está permitida`,
      );
    }

    // Activación del producto: verificar stock de inventario
    if (newStatus === ProductStatus.ACTIVE && product.inventoryId) {
      const inventory = await this.dataSource
        .getRepository(Inventory)
        .findOne({ where: { id: product.inventoryId } });

      if (inventory && inventory.status === InventoryStatus.OUT_OF_STOCK) {
        throw new ConflictException(
          'El inventario seleccionado no tiene stock disponible',
        );
      }
    }

    const actorId = user?.id ?? user?.userId ?? null;

    // Descontinuación del producto: Soft Delete atómico
    if (newStatus === ProductStatus.DISCONTINUED) {
      await this.productRepository.update(
        { id },
        {
          status: newStatus,
          inventoryId: null,
          deletedAt: new Date(),
          updatedById: actorId,
        },
      );
    } else {
      const isPublished = newStatus === ProductStatus.ACTIVE;
      try {
        await this.productRepository.update(
          { id },
          {
            status: newStatus,
            isPublished,
            publishedAt: isPublished
              ? (product.publishedAt ?? new Date())
              : null,
            updatedById: actorId,
          },
        );
      } catch (error: any) {
        if (
          this.isInventoryUniqueViolation(error, Boolean(product.inventoryId))
        ) {
          throw this.buildInventoryAlreadyPublishedException();
        }
        throw error;
      }
    }

    const updatedProduct = await this.findOneEntityWithDeleted(id);
    return ProductResponseDto.fromEntity(
      updatedProduct,
      this.calcEffectivePrice(
        updatedProduct.salePrice,
        updatedProduct.discount,
        updatedProduct.discountStartsAt,
        updatedProduct.discountEndsAt,
      ),
    );
  }

  async findOneEntity(id: string): Promise<Product> {
    const product = await this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.category', 'category')
      .leftJoinAndSelect('inventory.supplier', 'supplier')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('p.images', 'product_images')
      .leftJoinAndSelect('p.tags', 'product_tags')
      .leftJoinAndSelect('p.variantConfigs', 'product_variant_config')
      .leftJoinAndSelect(
        'product_variant_config.inventoryDetail',
        'inventoryDetail',
      )
      .where('p.id = :id', { id })
      .andWhere('p.deleted_at IS NULL')
      .getOne();

    if (!product) {
      throw new NotFoundException(`Producto con id ${id} no encontrado`);
    }

    return product;
  }

  async findOneEntityWithDeleted(id: string): Promise<Product> {
    const product = await this.productRepository
      .createQueryBuilder('p')
      .withDeleted()
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.category', 'category')
      .leftJoinAndSelect('inventory.supplier', 'supplier')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('p.images', 'product_images')
      .leftJoinAndSelect('p.tags', 'product_tags')
      .leftJoinAndSelect('p.variantConfigs', 'product_variant_config')
      .leftJoinAndSelect(
        'product_variant_config.inventoryDetail',
        'inventoryDetail',
      )
      .where('p.id = :id', { id })
      .getOne();

    if (!product) {
      throw new NotFoundException(`Producto con id ${id} no encontrado`);
    }

    return product;
  }

  async findOne(id: string): Promise<ProductResponseDto> {
    const product = await this.findOneEntity(id);
    return ProductResponseDto.fromEntity(
      product,
      this.calcEffectivePrice(
        product.salePrice,
        product.discount,
        product.discountStartsAt,
        product.discountEndsAt,
      ),
    );
  }

  async findOnePublished(id: string): Promise<ProductResponseDto> {
    const product = await this.findOneEntity(id);
    if (product.status !== ProductStatus.ACTIVE) {
      throw new NotFoundException(`Producto con id ${id} no encontrado`);
    }

    return ProductResponseDto.fromEntity(
      product,
      this.calcEffectivePrice(
        product.salePrice,
        product.discount,
        product.discountStartsAt,
        product.discountEndsAt,
      ),
    );
  }

  async findPublished(
    filterDto: ProductFilterDto,
  ): Promise<PaginatedResponseDto<ProductResponseDto>> {
    return this.findAll({ ...filterDto, status: ProductStatus.ACTIVE });
  }

  async findAll(
    filterDto: ProductFilterDto,
  ): Promise<PaginatedResponseDto<ProductResponseDto>> {
    const {
      limit = 10,
      page = 1,
      search,
      status,
      isPublished,
      supplierId,
      categoryId,
      tag,
      minPrice,
      maxPrice,
      sortBy = 'createdAt',
      order = SortOrder.DESC,
    } = filterDto;

    const skip = (page - 1) * limit;

    const query = this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('inventory.category', 'category')
      .leftJoinAndSelect('inventory.supplier', 'supplier')
      .leftJoinAndSelect('p.images', 'product_images')
      .leftJoinAndSelect('p.tags', 'product_tags')
      .leftJoinAndSelect('p.variantConfigs', 'product_variant_config')
      .leftJoinAndSelect(
        'product_variant_config.inventoryDetail',
        'inventoryDetail',
      );

    // 1. Filtro de productos no eliminados por defecto
    query.andWhere('p.deleted_at IS NULL');

    // 2. Búsqueda textual parcial en commercial_name y description
    if (search) {
      query.andWhere('(p.commercial_name ILIKE :q OR p.description ILIKE :q)', {
        q: `%${search}%`,
      });
    }

    // 3. Filtro por estado & Regla RN-P-014 (Exclusión de DISCONTINUED por defecto)
    if (status) {
      query.andWhere('p.status = :status', { status });
    } else {
      query.andWhere('p.status != :discontinued', {
        discontinued: ProductStatus.DISCONTINUED,
      });
    }

    if (isPublished !== undefined) {
      query.andWhere('p.is_published = :isPublished', { isPublished });
    }

    // 4. Filtros relacionados
    if (supplierId) {
      query.andWhere('inventory.supplier_id = :supplierId', { supplierId });
    }

    if (categoryId !== undefined) {
      query.andWhere('inventory.category_id = :categoryId', { categoryId });
    }

    if (tag) {
      query.andWhere('product_tags.tag = :tag', { tag });
    }

    // 5. Filtro por rango de precio
    if (minPrice !== undefined && maxPrice !== undefined) {
      if (minPrice > maxPrice) {
        throw new UnprocessableEntityException(
          'minPrice no puede ser mayor que maxPrice',
        );
      }
      query.andWhere('p.sale_price BETWEEN :minPrice AND :maxPrice', {
        minPrice,
        maxPrice,
      });
    } else if (minPrice !== undefined) {
      query.andWhere('p.sale_price >= :minPrice', { minPrice });
    } else if (maxPrice !== undefined) {
      query.andWhere('p.sale_price <= :maxPrice', { maxPrice });
    }

    // 6. Ordenamiento dinámico seguro (Whitelist)
    const sortFieldMap: Record<string, string> = {
      createdAt: 'p.createdAt',
      created_at: 'p.createdAt',

      salePrice: 'p.salePrice',
      sale_price: 'p.salePrice',

      commercialName: 'p.commercialName',
      commercial_name: 'p.commercialName',
    };

    const sortColumn = sortFieldMap[sortBy] ?? 'p.createdAt';
    const sortDirection = order === SortOrder.ASC ? 'ASC' : 'DESC';

    query.orderBy(sortColumn, sortDirection);
    query.skip(skip).take(limit);

    const [products, total] = await query.getManyAndCount();
    const data = products.map((p) =>
      ProductResponseDto.fromEntity(
        p,
        this.calcEffectivePrice(
          p.salePrice,
          p.discount,
          p.discountStartsAt,
          p.discountEndsAt,
        ),
      ),
    );

    return createPaginatedResponse(data, total, page, limit);
  }

  async remove(id: string, user?: any): Promise<void> {
    const product = await this.productRepository.findOne({
      where: { id },
      withDeleted: true,
    });

    if (!product) {
      throw new NotFoundException(`Producto con id ${id} no encontrado`);
    }

    // Eliminación idempotente: si ya está eliminado por Soft Delete, retornar void
    if (product.deletedAt !== null) {
      return;
    }

    const actorId = user?.id ?? user?.userId ?? null;

    // Eliminación lógica atómica y liberación del inventario para que pueda
    // asociarse a un producto nuevo sin violar el índice UNIQUE.
    await this.productRepository.update(
      { id },
      {
        status: ProductStatus.DISCONTINUED,
        inventoryId: null,
        deletedAt: new Date(),
        updatedById: actorId,
      },
    );
  }

  extractFilterList(
    ...inputs: Array<string | string[] | undefined | null>
  ): string[] {
    const result = new Set<string>();
    for (const input of inputs) {
      if (!input) continue;
      if (Array.isArray(input)) {
        for (const item of input) {
          if (typeof item === 'string') {
            for (const part of item.split(',')) {
              const trimmed = part.trim();
              if (trimmed.length > 0) result.add(trimmed);
            }
          }
        }
      } else if (typeof input === 'string') {
        for (const part of input.split(',')) {
          const trimmed = part.trim();
          if (trimmed.length > 0) result.add(trimmed);
        }
      }
    }
    return Array.from(result);
  }

  async findEcommerceProducts(
    filterDto: PublicProductFilterDto,
  ): Promise<PaginatedResponseDto<PublicProductResponseDto>> {
    const {
      limit = 10,
      page = 1,
      search,
      categoryId,
      minPrice,
      maxPrice,
      availability,
      hasDiscount,
      sortBy = 'createdAt',
      order = SortOrder.DESC,
    } = filterDto;

    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      Number(minPrice) > Number(maxPrice)
    ) {
      throw new BadRequestException({
        code: 'INVALID_PRICE_RANGE',
        message: 'minPrice no puede ser mayor que maxPrice',
      });
    }

    const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 100);
    const safePage = Math.max(Number(page) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const query = this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.category', 'category')
      .leftJoinAndSelect('inventory.supplier', 'supplier')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('p.images', 'product_images')
      .leftJoinAndSelect('p.tags', 'product_tags')
      .leftJoinAndSelect('p.variantConfigs', 'product_variant_config')
      .leftJoinAndSelect(
        'product_variant_config.inventoryDetail',
        'inventoryDetail',
      )
      .where('p.deleted_at IS NULL')
      .andWhere('p.status = :activeStatus', {
        activeStatus: ProductStatus.ACTIVE,
      })
      .andWhere('p.is_published = :isPublished', { isPublished: true })
      .andWhere(
        '(inventory.status IS NULL OR inventory.status != :outOfStock)',
        {
          outOfStock: InventoryStatus.OUT_OF_STOCK,
        },
      )
      .andWhere(
        `(
          inventory.id IS NULL
          OR (
            (COALESCE(inventory.stock, 0) > 0 AND COALESCE(inventory.stock, 0) - COALESCE(inventory.reserved, 0) > 0)
            OR EXISTS (
              SELECT 1
              FROM inventory_details idt_stk
              WHERE idt_stk.inventory_id = p.inventory_id
                AND idt_stk.stock > 0
            )
          )
        )`,
      );

    if (search && search.trim()) {
      query.andWhere('(p.commercial_name ILIKE :q OR p.description ILIKE :q)', {
        q: `%${search.trim()}%`,
      });
    }

    if (categoryId !== undefined && !isNaN(Number(categoryId))) {
      query.andWhere('inventory.category_id = :categoryId', {
        categoryId: Number(categoryId),
      });
    }

    const targetBrands = this.extractFilterList(
      filterDto.brands,
      filterDto.brand,
    );
    if (targetBrands.length > 0) {
      if (targetBrands.length === 1) {
        query.andWhere('LOWER(TRIM(inventory.brand)) = LOWER(TRIM(:brand))', {
          brand: targetBrands[0],
        });
      } else {
        query.andWhere('LOWER(TRIM(inventory.brand)) IN (:...brands)', {
          brands: targetBrands.map((b) => b.toLowerCase().trim()),
        });
      }
    }

    const rawGenders = this.extractFilterList(
      filterDto.genders,
      filterDto.gender,
    );
    if (rawGenders.length > 0) {
      const dbGenders: string[] = [];
      for (const g of rawGenders) {
        const up = g.toUpperCase();
        if (up === PublicGender.MEN || up === 'MALE' || up === 'HOMBRE') {
          dbGenders.push(ProductGender.MALE);
        } else if (
          up === PublicGender.WOMEN ||
          up === 'FEMALE' ||
          up === 'MUJER'
        ) {
          dbGenders.push(ProductGender.FEMALE);
        } else if (up === PublicGender.UNISEX) {
          dbGenders.push(ProductGender.UNISEX);
        }
      }
      if (dbGenders.length > 0) {
        const uniqueGenders = Array.from(new Set(dbGenders));
        if (uniqueGenders.length === 1) {
          query.andWhere('inventory.gender = :gender', {
            gender: uniqueGenders[0],
          });
        } else {
          query.andWhere('inventory.gender IN (:...genders)', {
            genders: uniqueGenders,
          });
        }
      }
    }

    const targetSizes = this.extractFilterList(filterDto.sizes, filterDto.size);

    const targetColors = this.extractFilterList(
      filterDto.colors,
      filterDto.color,
    );

    const targetMaterials = this.extractFilterList(
      filterDto.materials,
      filterDto.material,
    );

    const targetColorBases = this.extractFilterList(
      filterDto.baseColors,
      filterDto.colorBase,
      (filterDto as any).color_base,
    );

    const targetColorDetails = this.extractFilterList(
      filterDto.detailColors,
      filterDto.colorDetail,
      (filterDto as any).color_detail,
    );

    const variantConditions: string[] = [];
    const variantParams: Record<string, any> = {};

    if (targetSizes.length > 0) {
      if (targetSizes.length === 1) {
        variantConditions.push('UPPER(TRIM(idt.size)) = UPPER(TRIM(:vSize))');
        variantParams.vSize = targetSizes[0];
      } else {
        variantConditions.push('UPPER(TRIM(idt.size)) IN (:...vSizes)');
        variantParams.vSizes = targetSizes.map((s) => s.toUpperCase().trim());
      }
    }

    if (targetColors.length > 0) {
      if (targetColors.length === 1) {
        variantConditions.push('UPPER(TRIM(idt.color)) = UPPER(TRIM(:vColor))');
        variantParams.vColor = targetColors[0];
      } else {
        variantConditions.push('UPPER(TRIM(idt.color)) IN (:...vColors)');
        variantParams.vColors = targetColors.map((c) => c.toUpperCase().trim());
      }
    }

    if (targetMaterials.length > 0) {
      if (targetMaterials.length === 1) {
        variantConditions.push(
          'UPPER(TRIM(idt.material)) = UPPER(TRIM(:vMaterial))',
        );
        variantParams.vMaterial = targetMaterials[0];
      } else {
        variantConditions.push('UPPER(TRIM(idt.material)) IN (:...vMaterials)');
        variantParams.vMaterials = targetMaterials.map((m) =>
          m.toUpperCase().trim(),
        );
      }
    }

    if (targetColorBases.length > 0) {
      if (targetColorBases.length === 1) {
        variantConditions.push(
          'UPPER(TRIM(idt.color_base)) = UPPER(TRIM(:vColorBase))',
        );
        variantParams.vColorBase = targetColorBases[0];
      } else {
        variantConditions.push(
          'UPPER(TRIM(idt.color_base)) IN (:...vColorBases)',
        );
        variantParams.vColorBases = targetColorBases.map((b) =>
          b.toUpperCase().trim(),
        );
      }
    }

    if (targetColorDetails.length > 0) {
      if (targetColorDetails.length === 1) {
        variantConditions.push(
          'UPPER(TRIM(idt.color_detail)) = UPPER(TRIM(:vColorDetail))',
        );
        variantParams.vColorDetail = targetColorDetails[0];
      } else {
        variantConditions.push(
          'UPPER(TRIM(idt.color_detail)) IN (:...vColorDetails)',
        );
        variantParams.vColorDetails = targetColorDetails.map((d) =>
          d.toUpperCase().trim(),
        );
      }
    }

    if (variantConditions.length > 0) {
      query.andWhere(
        `EXISTS (
          SELECT 1
          FROM inventory_details idt
          LEFT JOIN product_variant_configs pvc ON pvc.product_id = p.id AND pvc.inventory_detail_id = idt.id
          WHERE idt.inventory_id = p.inventory_id
            AND idt.stock > 0
            AND (
              NOT EXISTS (SELECT 1 FROM product_variant_configs pvc2 WHERE pvc2.product_id = p.id)
              OR pvc.id IS NOT NULL
            )
            AND ${variantConditions.join(' AND ')}
        )`,
        variantParams,
      );
    }

    if (availability === PublicAvailability.LOW_STOCK) {
      query.andWhere('inventory.status = :lowStockStatus', {
        lowStockStatus: InventoryStatus.LOW_STOCK,
      });
    } else if (availability === PublicAvailability.IN_STOCK) {
      query.andWhere('inventory.status = :activeInventoryStatus', {
        activeInventoryStatus: InventoryStatus.ACTIVE,
      });
    }

    const activeDiscountCondition =
      '(p.discount IS NOT NULL AND p.discount > 0 AND (p.discount_starts_at IS NULL OR p.discount_starts_at <= NOW()) AND (p.discount_ends_at IS NULL OR p.discount_ends_at >= NOW()))';

    if (hasDiscount === true) {
      query.andWhere(activeDiscountCondition);
    } else if (hasDiscount === false) {
      query.andWhere(`NOT (${activeDiscountCondition})`);
    }

    const effectivePriceExpression =
      ProductSpecification.buildEffectivePriceSql('p');

    if (minPrice !== undefined) {
      query.andWhere(`${effectivePriceExpression} >= :minPrice`, {
        minPrice: Number(minPrice),
      });
    }

    if (maxPrice !== undefined) {
      query.andWhere(`${effectivePriceExpression} <= :maxPrice`, {
        maxPrice: Number(maxPrice),
      });
    }

    const sortFieldMap: Record<string, string> = {
      createdAt: 'p.createdAt',
      salePrice: effectivePriceExpression,
      effectivePrice: effectivePriceExpression,
      commercialName: 'p.commercialName',
    };

    const sortColumn = sortFieldMap[sortBy] ?? 'p.createdAt';
    const sortDirection = order === SortOrder.ASC ? 'ASC' : 'DESC';

    query.orderBy(sortColumn, sortDirection);
    if (typeof (query as any).addOrderBy === 'function') {
      query.addOrderBy('p.id', 'ASC');
    }
    query.skip(skip).take(safeLimit);

    const [products, total] = await query.getManyAndCount();
    const allDetails: Array<{ id: string; stock: number }> = [];
    for (const p of products) {
      if (p.inventory?.details) {
        for (const d of p.inventory.details) {
          allDetails.push({ id: d.id, stock: Number(d.stock) });
        }
      }
    }
    const reservationsMap = await this.getActiveReservationsMap(
      allDetails.map((d) => d.id),
    );
    const netStockMap = this.buildNetStockMap(allDetails, reservationsMap);

    const data = products
      .filter((p) => ProductSpecification.isProductPublishableAndSellable(p))
      .map((p) => {
        const effPrice = ProductSpecification.calculateEffectivePrice(
          p.salePrice,
          p.discount,
          p.discountStartsAt,
          p.discountEndsAt,
        );
        const inStock = p.inventory
          ? p.inventory.status !== InventoryStatus.OUT_OF_STOCK
          : true;
        return PublicProductResponseDto.fromEntity(
          p,
          effPrice,
          inStock,
          netStockMap,
        );
      });

    return createPaginatedResponse(data, total, safePage, safeLimit);
  }

  async findEcommerceProductById(
    id: string,
  ): Promise<PublicProductDetailResponseDto> {
    const product = await this.productRepository.findOne({
      where: { id, deletedAt: IsNull() },
      relations: [
        'inventory',
        'inventory.category',
        'inventory.details',
        'images',
        'tags',
        'variantConfigs',
        'variantConfigs.inventoryDetail',
      ],
    });

    if (!product) {
      throw new NotFoundException({
        code: 'PRODUCT_NOT_FOUND',
        message: `El producto con ID ${id} no fue encontrado`,
      });
    }

    if (!product.isPublished || product.status !== ProductStatus.ACTIVE) {
      throw new BadRequestException({
        code: 'PRODUCT_NOT_PUBLISHED',
        message: 'El producto no se encuentra disponible públicamente',
      });
    }

    const effPrice = ProductSpecification.calculateEffectivePrice(
      product.salePrice,
      product.discount,
      product.discountStartsAt,
      product.discountEndsAt,
    );
    const inStock = product.inventory
      ? product.inventory.status !== InventoryStatus.OUT_OF_STOCK
      : true;

    const details = product.inventory?.details ?? [];
    const reservationsMap = await this.getActiveReservationsMap(
      details.map((d) => d.id),
    );
    const netStockMap = this.buildNetStockMap(
      details.map((d) => ({ id: d.id, stock: Number(d.stock) })),
      reservationsMap,
    );

    return PublicProductDetailResponseDto.fromEntity(
      product,
      effPrice,
      inStock,
      netStockMap,
    );
  }

  async findRelatedProducts(
    id: string,
    queryDto?: RelatedProductsQueryDto,
  ): Promise<PublicProductResponseDto[]> {
    const limit = Math.min(Math.max(Number(queryDto?.limit) || 4, 1), 20);

    const baseProduct = await this.productRepository.findOne({
      where: { id, deletedAt: IsNull() },
      relations: ['inventory'],
    });

    if (!baseProduct) {
      throw new NotFoundException({
        code: 'PRODUCT_NOT_FOUND',
        message: `El producto base con ID ${id} no fue encontrado`,
      });
    }

    const categoryId = baseProduct.inventory?.categoryId;
    const gender = baseProduct.inventory?.gender;

    if (!categoryId && !gender) {
      return [];
    }

    const query = this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.category', 'category')
      .leftJoinAndSelect('inventory.supplier', 'supplier')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('p.images', 'product_images')
      .leftJoinAndSelect('p.tags', 'product_tags')
      .leftJoinAndSelect('p.variantConfigs', 'product_variant_config')
      .leftJoinAndSelect(
        'product_variant_config.inventoryDetail',
        'inventoryDetail',
      )
      .where('p.id != :currentProductId', { currentProductId: id })
      .andWhere('p.deleted_at IS NULL')
      .andWhere('p.status = :activeStatus', {
        activeStatus: ProductStatus.ACTIVE,
      })
      .andWhere('p.is_published = :isPublished', { isPublished: true })
      .andWhere(
        '(inventory.status IS NULL OR inventory.status != :outOfStock)',
        {
          outOfStock: InventoryStatus.OUT_OF_STOCK,
        },
      );

    if (categoryId && gender) {
      query.andWhere(
        '(inventory.category_id = :categoryId OR inventory.gender = :gender)',
        { categoryId, gender },
      );
      query.addSelect(
        `CASE
          WHEN inventory.category_id = :categoryId THEN 1
          WHEN inventory.gender = :gender THEN 2
          ELSE 3
        END`,
        'related_rank',
      );
      query.orderBy('related_rank', 'ASC');
    } else if (categoryId) {
      query.andWhere('inventory.category_id = :categoryId', { categoryId });
    } else if (gender) {
      query.andWhere('inventory.gender = :gender', { gender });
    }

    query.addOrderBy('p.createdAt', 'DESC');
    query.addOrderBy('p.id', 'ASC');
    query.take(limit);

    const products = await query.getMany();

    const relatedDetails: Array<{ id: string; stock: number }> = [];
    for (const p of products) {
      if (p.inventory?.details) {
        for (const d of p.inventory.details) {
          relatedDetails.push({ id: d.id, stock: Number(d.stock) });
        }
      }
    }
    const reservationsMap = await this.getActiveReservationsMap(
      relatedDetails.map((d) => d.id),
    );
    const netStockMap = this.buildNetStockMap(relatedDetails, reservationsMap);

    return products
      .filter((p) => ProductSpecification.isProductPublishableAndSellable(p))
      .map((p) => {
        const effPrice = ProductSpecification.calculateEffectivePrice(
          p.salePrice,
          p.discount,
          p.discountStartsAt,
          p.discountEndsAt,
        );
        const inStock = p.inventory
          ? p.inventory.status !== InventoryStatus.OUT_OF_STOCK
          : true;
        return PublicProductResponseDto.fromEntity(
          p,
          effPrice,
          inStock,
          netStockMap,
        );
      });
  }

  async findPosProducts(
    queryDto: GetPosProductsQueryDto,
  ): Promise<PaginatedResponseDto<PosProductResponseDto>> {
    const {
      limit = 10,
      page = 1,
      search,
      status,
      categoryId,
      supplierId,
      tag,
      minPrice,
      maxPrice,
      sortBy = 'createdAt',
      order = SortOrder.DESC,
    } = queryDto;

    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice > maxPrice
    ) {
      throw new UnprocessableEntityException(
        'minPrice no puede ser mayor que maxPrice',
      );
    }

    const skip = (page - 1) * limit;

    const query = this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('inventory.category', 'category')
      .leftJoinAndSelect('inventory.supplier', 'supplier')
      .leftJoinAndSelect('p.images', 'product_images')
      .leftJoinAndSelect('p.tags', 'product_tags')
      .leftJoinAndSelect('p.variantConfigs', 'product_variant_config')
      .leftJoinAndSelect(
        'product_variant_config.inventoryDetail',
        'inventoryDetail',
      );

    // 1. Filtro de productos no eliminados por defecto
    query.andWhere('p.deleted_at IS NULL');

    // 2. Búsqueda insensible a mayúsculas en nombre comercial, descripción y SKU
    if (search && search.trim().length > 0) {
      const searchTerm = `%${search.trim()}%`;
      query.andWhere(
        new Brackets((qb) => {
          qb.where('p.commercial_name ILIKE :q', { q: searchTerm })
            .orWhere('p.description ILIKE :q', { q: searchTerm })
            .orWhere('inventory_details.sku ILIKE :q', { q: searchTerm })
            .orWhere('inventoryDetail.sku ILIKE :q', { q: searchTerm });
        }),
      );
    }

    // 3. Filtro por estado (ACTIVE, DRAFT, PAUSED, DISCONTINUED)
    if (status) {
      query.andWhere('p.status = :status', { status });
    }

    // 4. Filtros relacionados
    if (supplierId) {
      query.andWhere('inventory.supplier_id = :supplierId', { supplierId });
    }

    if (categoryId !== undefined) {
      query.andWhere('inventory.category_id = :categoryId', { categoryId });
    }

    if (tag && tag.trim().length > 0) {
      query.andWhere('product_tags.tag = :tag', { tag: tag.trim() });
    }

    // 5. Filtro por rango de precio
    if (minPrice !== undefined) {
      query.andWhere('p.sale_price >= :minPrice', { minPrice });
    }
    if (maxPrice !== undefined) {
      query.andWhere('p.sale_price <= :maxPrice', { maxPrice });
    }

    // 6. Whitelist de ordenamiento
    const sortFieldMap: Record<string, string> = {
      createdAt: 'p.createdAt',
      created_at: 'p.createdAt',
      salePrice: 'p.salePrice',
      sale_price: 'p.salePrice',
      commercialName: 'p.commercialName',
      commercial_name: 'p.commercialName',
      sku: 'p.createdAt',
    };

    const sortColumn = sortFieldMap[sortBy] ?? 'p.createdAt';
    const sortDirection = order === SortOrder.ASC ? 'ASC' : 'DESC';

    query.orderBy(sortColumn, sortDirection);
    query.skip(skip).take(limit);

    const [products, total] = await query.getManyAndCount();

    const allDetails: Array<{ id: string; stock: number }> = [];
    for (const p of products) {
      if (p.inventory?.details) {
        for (const d of p.inventory.details) {
          allDetails.push({ id: d.id, stock: Number(d.stock) });
        }
      }
    }
    const reservationsMap = await this.getActiveReservationsMap(
      allDetails.map((d) => d.id),
      (queryDto as any).branchId,
    );
    const netStockMap = this.buildNetStockMap(allDetails, reservationsMap);

    const data = products.map((p) => {
      const effPrice = this.calcEffectivePrice(
        p.salePrice,
        p.discount,
        p.discountStartsAt,
        p.discountEndsAt,
      );
      return PosProductResponseDto.fromEntity(p, effPrice, netStockMap);
    });

    return createPaginatedResponse(data, total, page, limit);
  }

  async findPosProductVariants(
    productId: string,
  ): Promise<PosProductVariantsResponseDto> {
    const product = await this.productRepository
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.inventory', 'inventory')
      .leftJoinAndSelect('inventory.details', 'inventory_details')
      .leftJoinAndSelect('p.variantConfigs', 'variant_configs')
      .leftJoinAndSelect('variant_configs.inventoryDetail', 'inventory_detail')
      .where('p.id = :productId', { productId })
      .andWhere('p.deleted_at IS NULL')
      .getOne();

    if (!product) {
      throw new NotFoundException(
        `Producto con id ${productId} no encontrado o eliminado lógicamente`,
      );
    }

    const effectivePrice = this.calcEffectivePrice(
      product.salePrice,
      product.discount,
      product.discountStartsAt,
      product.discountEndsAt,
    );

    const dto = new PosProductVariantsResponseDto();
    dto.productId = product.id;
    dto.commercialName = product.commercialName;
    dto.description = product.description ?? null;
    dto.salePrice = Number(product.salePrice);
    dto.effectivePrice = effectivePrice;
    dto.status = product.status;
    dto.isPublished = product.isPublished ?? false;

    const variantConfigs = product.variantConfigs || [];
    const inventoryDetails = product.inventory?.details || [];

    const allDetails: Array<{ id: string; stock: number }> = [];
    if (variantConfigs.length > 0) {
      for (const vc of variantConfigs) {
        if (vc.inventoryDetail) {
          allDetails.push({
            id: vc.inventoryDetail.id,
            stock: Number(vc.inventoryDetail.stock),
          });
        }
      }
    } else if (inventoryDetails.length > 0) {
      for (const d of inventoryDetails) {
        allDetails.push({ id: d.id, stock: Number(d.stock) });
      }
    }

    const reservationsMap = await this.getActiveReservationsMap(
      allDetails.map((d) => d.id),
    );
    const netStockMap = this.buildNetStockMap(allDetails, reservationsMap);

    if (variantConfigs.length > 0) {
      dto.hasVariants = true;
      const mappedVariants = variantConfigs.map((vc) => {
        const detail = vc.inventoryDetail;
        const rawStock = detail ? Number(detail.stock) : 0;
        const stock =
          detail && netStockMap.has(detail.id)
            ? (netStockMap.get(detail.id) ?? rawStock)
            : rawStock;
        const minStock =
          vc.minStock !== undefined
            ? Number(vc.minStock)
            : detail
              ? Number(detail.minStock)
              : 0;

        return {
          id: vc.id,
          inventoryDetailId: vc.inventoryDetailId,
          sku: detail?.sku ?? '',
          size: detail?.size ?? '',
          color: detail?.color ?? '',
          stock,
          minStock,
          salePrice: Number(product.salePrice),
          effectivePrice,
          available: stock > 0,
        };
      });

      // Orden determinista por Talla (estándar textil/calzado o alfabético) -> Color -> SKU
      const compareSizes = (aStr: string, bStr: string): number => {
        const sizeOrder: Record<string, number> = {
          XXS: 1,
          XS: 2,
          S: 3,
          M: 4,
          L: 5,
          XL: 6,
          XXL: 7,
          '2XL': 7,
          '3XL': 8,
          '4XL': 9,
        };
        const normA = aStr.trim().toUpperCase();
        const normB = bStr.trim().toUpperCase();
        const rankA = sizeOrder[normA];
        const rankB = sizeOrder[normB];

        if (rankA !== undefined && rankB !== undefined) {
          return rankA - rankB;
        }
        if (rankA !== undefined) return -1;
        if (rankB !== undefined) return 1;

        const numA = Number(normA);
        const numB = Number(normB);
        if (!isNaN(numA) && !isNaN(numB)) {
          return numA - numB;
        }

        return normA.localeCompare(normB);
      };

      mappedVariants.sort((a, b) => {
        const sizeCompare = compareSizes(a.size ?? '', b.size ?? '');
        if (sizeCompare !== 0) return sizeCompare;
        const colorCompare = (a.color ?? '').localeCompare(b.color ?? '');
        if (colorCompare !== 0) return colorCompare;
        return a.sku.localeCompare(b.sku);
      });

      dto.variants = mappedVariants.map((v) => ({
        ...v,
        size: v.size ?? '',
        color: v.color ?? '',
      }));
      dto.totalStock = mappedVariants.reduce((sum, v) => sum + v.stock, 0);
    } else if (inventoryDetails.length > 0) {
      dto.hasVariants = true;
      const mappedVariants = inventoryDetails.map((d) => {
        const rawStock = Number(d.stock);
        const stock = netStockMap.has(d.id)
          ? (netStockMap.get(d.id) ?? rawStock)
          : rawStock;
        return {
          id: d.id,
          inventoryDetailId: d.id,
          sku: d.sku,
          size: d.size,
          color: d.color,
          stock,
          minStock: Number(d.minStock),
          salePrice: Number(product.salePrice),
          effectivePrice,
          available: stock > 0,
        };
      });

      const compareSizes = (aStr: string, bStr: string): number => {
        const sizeOrder: Record<string, number> = {
          XXS: 1,
          XS: 2,
          S: 3,
          M: 4,
          L: 5,
          XL: 6,
          XXL: 7,
          '2XL': 7,
          '3XL': 8,
          '4XL': 9,
        };
        const normA = aStr.trim().toUpperCase();
        const normB = bStr.trim().toUpperCase();
        const rankA = sizeOrder[normA];
        const rankB = sizeOrder[normB];

        if (rankA !== undefined && rankB !== undefined) {
          return rankA - rankB;
        }
        if (rankA !== undefined) return -1;
        if (rankB !== undefined) return 1;

        const numA = Number(normA);
        const numB = Number(normB);
        if (!isNaN(numA) && !isNaN(numB)) {
          return numA - numB;
        }

        return normA.localeCompare(normB);
      };

      mappedVariants.sort((a, b) => {
        const sizeCompare = compareSizes(a.size ?? '', b.size ?? '');
        if (sizeCompare !== 0) return sizeCompare;
        const colorCompare = (a.color ?? '').localeCompare(b.color ?? '');
        if (colorCompare !== 0) return colorCompare;
        return a.sku.localeCompare(b.sku);
      });

      dto.variants = mappedVariants.map((v) => ({
        ...v,
        size: v.size ?? '',
        color: v.color ?? '',
      }));
      dto.totalStock = mappedVariants.reduce((sum, v) => sum + v.stock, 0);
    } else {
      dto.hasVariants = false;
      dto.variants = [];
      dto.totalStock = product.inventory
        ? Number(product.inventory.stock ?? 0)
        : 0;
    }

    return dto;
  }

  resolveCatalogType(context?: string): 'a' | 'b' | 'c' {
    if (!context) return 'a';
    const normalized = context.trim().toLowerCase();
    if (
      [
        'b',
        'jewelry',
        'joyeria',
        'joyería',
        'material_colors',
        'material_color_base_color_detalle',
        'material',
      ].includes(normalized)
    ) {
      return 'b';
    }
    if (['c', 'general', 'marca_precio', 'brand_price'].includes(normalized)) {
      return 'c';
    }
    return 'a';
  }

  async getEcommerceFilterOptions(
    queryDto: PublicProductFilterOptionsQueryDto,
  ): Promise<PublicProductFilterOptionsResponseDto> {
    const catalogType = this.resolveCatalogType(queryDto?.catalogContext);

    const whereClauses: string[] = [
      'p.deleted_at IS NULL',
      "p.status = 'ACTIVE'",
      'p.is_published = true',
      "(inventory.status IS NULL OR inventory.status != 'OUT_OF_STOCK')",
    ];
    const params: any[] = [];

    if (queryDto?.search && queryDto.search.trim()) {
      params.push(`%${queryDto.search.trim()}%`);
      const pIdx = params.length;
      whereClauses.push(
        `(p.commercial_name ILIKE $${pIdx} OR p.description ILIKE $${pIdx})`,
      );
    }

    if (
      queryDto?.categoryId !== undefined &&
      !isNaN(Number(queryDto.categoryId))
    ) {
      params.push(Number(queryDto.categoryId));
      whereClauses.push(`inventory.category_id = $${params.length}`);
    }

    const whereSql = whereClauses.join(' AND ');

    if (catalogType === 'b') {
      const buildIrisAttrQuery = (column: string, alias: string) => `
        SELECT DISTINCT TRIM(idt.${column}) AS ${alias}
        FROM inventory_details idt
        INNER JOIN inventories inventory ON inventory.id = idt.inventory_id
        INNER JOIN products p ON p.inventory_id = inventory.id
        LEFT JOIN product_variant_configs pvc ON pvc.product_id = p.id AND pvc.inventory_detail_id = idt.id
        WHERE ${whereSql}
          AND idt.stock > 0
          AND idt.${column} IS NOT NULL
          AND TRIM(idt.${column}) != ''
          AND (
            NOT EXISTS (SELECT 1 FROM product_variant_configs pvc2 WHERE pvc2.product_id = p.id)
            OR pvc.id IS NOT NULL
          )
        ORDER BY ${alias} ASC
      `;

      const [materialRows, colorBaseRows, colorDetailRows] = await Promise.all([
        this.dataSource.query(
          buildIrisAttrQuery('material', 'material'),
          params,
        ),
        this.dataSource.query(
          buildIrisAttrQuery('color_base', 'color_base'),
          params,
        ),
        this.dataSource.query(
          buildIrisAttrQuery('color_detail', 'color_detail'),
          params,
        ),
      ]);

      const toOptions = (rows: any[], field: string): FilterOptionValueDto[] =>
        (rows || [])
          .map((r: any) => ({
            code: String(r[field] || '').trim(),
            label: String(r[field] || '').trim(),
          }))
          .filter((item: FilterOptionValueDto) => item.code.length > 0);

      const groups: FilterGroupDto[] = [
        {
          key: 'material',
          label: 'Material',
          order: 1,
          enabled: true,
          values: toOptions(materialRows, 'material'),
        },
        {
          key: 'color_base',
          label: 'Color Base',
          order: 2,
          enabled: true,
          values: toOptions(colorBaseRows, 'color_base'),
        },
        {
          key: 'color_detail',
          label: 'Color Detalle',
          order: 3,
          enabled: true,
          values: toOptions(colorDetailRows, 'color_detail'),
        },
      ];
      return { groups, data: groups };
    }

    const brandQuery = `
      SELECT DISTINCT TRIM(inventory.brand) AS brand
      FROM products p
      INNER JOIN inventories inventory ON inventory.id = p.inventory_id
      WHERE ${whereSql}
        AND inventory.brand IS NOT NULL
        AND TRIM(inventory.brand) != ''
      ORDER BY brand ASC
    `;

    const colorQuery = `
      SELECT DISTINCT TRIM(idt.color) AS color
      FROM inventory_details idt
      INNER JOIN inventories inventory ON inventory.id = idt.inventory_id
      INNER JOIN products p ON p.inventory_id = inventory.id
      LEFT JOIN product_variant_configs pvc ON pvc.product_id = p.id AND pvc.inventory_detail_id = idt.id
      WHERE ${whereSql}
        AND idt.stock > 0
        AND idt.color IS NOT NULL
        AND TRIM(idt.color) != ''
        AND (
          NOT EXISTS (SELECT 1 FROM product_variant_configs pvc2 WHERE pvc2.product_id = p.id)
          OR pvc.id IS NOT NULL
        )
      ORDER BY color ASC
    `;

    const priceQuery = `
      SELECT
        MIN(
          CASE
            WHEN p.discount IS NOT NULL AND p.discount > 0
             AND (p.discount_starts_at IS NULL OR p.discount_starts_at <= NOW())
             AND (p.discount_ends_at IS NULL OR p.discount_ends_at >= NOW())
            THEN ROUND(p.sale_price * (1 - p.discount / 100.0), 2)
            ELSE p.sale_price
          END
        ) AS min_price,
        MAX(
          CASE
            WHEN p.discount IS NOT NULL AND p.discount > 0
             AND (p.discount_starts_at IS NULL OR p.discount_starts_at <= NOW())
             AND (p.discount_ends_at IS NULL OR p.discount_ends_at >= NOW())
            THEN ROUND(p.sale_price * (1 - p.discount / 100.0), 2)
            ELSE p.sale_price
          END
        ) AS max_price
      FROM products p
      INNER JOIN inventories inventory ON inventory.id = p.inventory_id
      WHERE ${whereSql}
    `;

    let brandRows: any[] = [];
    let colorRows: any[] = [];
    let priceRows: any[] = [];

    if (catalogType === 'a') {
      [brandRows, colorRows, priceRows] = await Promise.all([
        this.dataSource.query(brandQuery, params),
        this.dataSource.query(colorQuery, params),
        this.dataSource.query(priceQuery, params),
      ]);
    } else {
      [brandRows, priceRows] = await Promise.all([
        this.dataSource.query(brandQuery, params),
        this.dataSource.query(priceQuery, params),
      ]);
    }

    const brandValues: FilterOptionValueDto[] = (brandRows || [])
      .map((r: any) => ({
        code: String(r.brand || '').trim(),
        label: String(r.brand || '').trim(),
      }))
      .filter((item: FilterOptionValueDto) => item.code.length > 0);

    const priceRow = priceRows?.[0] || {};
    const minPrice =
      priceRow.min_price != null
        ? Number(Number(priceRow.min_price).toFixed(2))
        : 0;
    const maxPrice =
      priceRow.max_price != null
        ? Number(Number(priceRow.max_price).toFixed(2))
        : 0;

    const groups: FilterGroupDto[] = [];

    if (catalogType === 'a') {
      const colorValues: FilterOptionValueDto[] = (colorRows || [])
        .map((r: any) => ({
          code: String(r.color || '').trim(),
          label: String(r.color || '').trim(),
        }))
        .filter((item: FilterOptionValueDto) => item.code.length > 0);

      groups.push({
        key: 'brand',
        label: 'Marca',
        order: 1,
        enabled: brandValues.length > 0,
        values: brandValues,
      });

      groups.push({
        key: 'color',
        label: 'Color',
        order: 2,
        enabled: colorValues.length > 0,
        values: colorValues,
      });

      groups.push({
        key: 'price',
        label: 'Precio',
        order: 3,
        enabled: maxPrice > 0 || minPrice > 0,
        values: [],
        minPrice,
        maxPrice,
      });
    } else if (catalogType === 'c') {
      groups.push({
        key: 'brand',
        label: 'Marca',
        order: 1,
        enabled: brandValues.length > 0,
        values: brandValues,
      });

      groups.push({
        key: 'price',
        label: 'Precio',
        order: 2,
        enabled: maxPrice > 0 || minPrice > 0,
        values: [],
        minPrice,
        maxPrice,
      });
    }

    return { groups, data: groups };
  }
}
