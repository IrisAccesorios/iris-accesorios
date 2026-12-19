import { createHash } from 'crypto';
import { isUUID } from 'class-validator';
import {
  Injectable,
  Optional,
  BadRequestException,
  UnprocessableEntityException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, IsNull } from 'typeorm';
import { Sale } from './entities/sale.entity';
import { SaleDetail } from './entities/sale-detail.entity';
import { SalePayment } from './entities/sale-payment.entity';
import { PosService } from '../services/entities/pos-service.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { CheckoutIdempotency } from '../orders/entities/checkout-idempotency.entity';
import { CheckoutIdempotencyStatus } from '../orders/enums/checkout-idempotency-status.enum';
import { PosDomainException } from './exceptions/pos-domain.exception';
import { MovementType } from '../inventory/enums/movement-type.enum';
import { MovementChannel } from '../inventory/enums/movement-channel.enum';
import { InventoryStatus } from '../inventory/enums/inventory-status.enum';
import { ServiceStatus } from '../services/enums/service-status.enum';
import {
  PosCartLineValidator,
  PosCartLineInput,
} from '../products/validators/pos-cart-line.validator';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { PosCheckoutDto } from './dto/pos-checkout.dto';
import { PosSaleResponseDto } from './dto/pos-sale-response.dto';
import { PosCheckoutResponseDto } from './dto/pos-checkout-response.dto';
import { PosItemType } from './enums/pos-item-type.enum';
import { PosPaymentMethod } from './enums/pos-payment-method.enum';
import { DteType } from './enums/dte-type.enum';
import {
  acquireCanonicalInventoryLocks,
  sortCanonicalLockTargets,
  withDeadlockRetry,
  InventoryLockTarget,
} from '../inventory/helpers/canonical-inventory-lock.helper';
import { PosSaleLineItemDto } from './dto/pos-sale-line-item.dto';
import { TaxClassification } from './enums/tax-classification.enum';
import {
  PosTaxCalculationService,
  TaxCalculationLineInput,
} from './services/pos-tax-calculation.service';
import { PosCashCalculationService } from './services/pos-cash-calculation.service';

interface PreparedItem {
  itemType: PosItemType;
  productId: string | null;
  variantId: string | null;
  serviceId: string | null;
  itemName: string;
  sku: string | null;
  unitPrice: number;
  unitCostSnapshot: number | null;
  quantity: number;
  taxClassification: TaxClassification;
  notes: string | null;
}

@Injectable()
export class PosSalesService {
  private readonly logger = new Logger(PosSalesService.name);

  constructor(
    @InjectRepository(Sale)
    private readonly saleRepository: Repository<Sale>,
    @InjectRepository(PosService)
    private readonly posServiceRepository: Repository<PosService>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    private readonly posCartLineValidator: PosCartLineValidator,
    private readonly posTaxCalculationService: PosTaxCalculationService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly posCashCalculationService?: PosCashCalculationService,
  ) {}

  private consolidateItems(items: PosSaleLineItemDto[]): PosSaleLineItemDto[] {
    const map = new Map<string, PosSaleLineItemDto>();

    for (const item of items) {
      let key: string;
      if (item.itemType === PosItemType.PRODUCT) {
        key = `PRODUCT:${item.productId}:${item.variantId ?? ''}`;
      } else {
        const sanitizedNote = item.notes ? item.notes.trim() : '';
        key = `SERVICE:${item.serviceId}:${item.unitPrice}:${sanitizedNote}`;
      }

      if (map.has(key)) {
        const existing = map.get(key)!;
        existing.quantity += item.quantity;
      } else {
        map.set(key, {
          ...item,
          notes: item.notes ? item.notes.trim() : item.notes,
        });
      }
    }

    return Array.from(map.values());
  }

  static buildPosRequestHash(dto: PosCheckoutDto, userId?: string): string {
    const normalizedPayload = {
      operation: 'POS_CHECKOUT',
      actorId: userId ?? null,
      branchId: dto.branchId ?? null,
      customerId: dto.customerId ?? null,
      dteType: dto.dteType ?? DteType.FACTURA,
      discountPercentage: Number(dto.discountPercentage ?? 0),
      paymentMethod: dto.paymentMethod,
      amountReceived:
        dto.paymentMethod === PosPaymentMethod.CASH
          ? (dto.amountReceived ?? null)
          : null,
      referenceNumber: dto.referenceNumber ?? null,
      cardLastFour: dto.cardLastFour ?? null,
      cardBrand: dto.cardBrand ?? null,
      authCode: dto.authCode ?? null,
      items: (dto.items ?? []).map((item) => ({
        itemType: item.itemType,
        productId: item.productId ?? null,
        variantId: item.variantId ?? null,
        serviceId: item.serviceId ?? null,
        unitPrice: item.unitPrice ?? null,
        quantity: item.quantity,
        notes: item.notes ? item.notes.trim() : null,
      })),
    };

    return createHash('sha256')
      .update(JSON.stringify(normalizedPayload))
      .digest('hex');
  }

  private normalizePosIdempotencyKey(
    idempotencyKey?: string,
  ): string | undefined {
    if (idempotencyKey === undefined) {
      return undefined;
    }
    const cleanKey = idempotencyKey.trim();
    if (!cleanKey || !isUUID(cleanKey, '4')) {
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'La cabecera Idempotency-Key debe ser un UUIDv4 válido',
      });
    }
    return cleanKey;
  }

  private sanitizeIdempotencyResponse(
    response: PosCheckoutResponseDto,
  ): Record<string, any> {
    const { amountReceived: _ar, change: _ch, ...sanitized } = response as any;
    return sanitized;
  }

  private buildReplayResponse(
    existing: CheckoutIdempotency,
    requestHash: string,
    dto: PosCheckoutDto,
    userId: string | undefined,
    skipCashCalculation: boolean,
  ): PosCheckoutResponseDto | null {
    if (existing.source !== null && existing.source !== undefined) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_CONFLICT',
        message:
          'La Idempotency-Key pertenece a otro flujo de checkout y no puede reutilizarse en POS',
      });
    }

    const snapshot = existing.cartSnapshot as
      | Record<string, any>
      | null
      | undefined;
    if (
      snapshot &&
      'actorId' in snapshot &&
      snapshot.actorId !== (userId ?? null)
    ) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_CONFLICT',
        message:
          'La Idempotency-Key especificada pertenece a otro usuario/actor',
      });
    }

    if (existing.requestHash !== requestHash) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_CONFLICT',
        message:
          'La Idempotency-Key especificada ya fue utilizada con un payload diferente',
      });
    }

    if (existing.expiresAt && new Date(existing.expiresAt) <= new Date()) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'La Idempotency-Key especificada ha expirado',
      });
    }

    if (existing.status === CheckoutIdempotencyStatus.PROCESSING) {
      throw new ConflictException({
        code: 'CHECKOUT_ALREADY_PROCESSING',
        message:
          'El checkout asociado a esta solicitud todavía está siendo procesado',
      });
    }

    if (existing.status === CheckoutIdempotencyStatus.COMPLETED) {
      const cached = {
        ...(existing.response as Record<string, any>),
      } as PosCheckoutResponseDto;
      const total = Number(cached.totalAmount ?? (cached as any).total ?? 0);

      if (
        !skipCashCalculation &&
        dto.paymentMethod === PosPaymentMethod.CASH &&
        dto.amountReceived !== undefined &&
        total > 0
      ) {
        const cashCalculator =
          this.posCashCalculationService ?? new PosCashCalculationService();
        const transientCash = cashCalculator.calculate(
          total,
          dto.amountReceived,
        );
        cached.amountReceived = transientCash.amountReceived;
        cached.change = transientCash.change;
      } else {
        cached.amountReceived = null;
        cached.change = 0;
      }

      return cached;
    }

    return null;
  }

  async processCheckout(
    dto: PosCheckoutDto,
    userId?: string,
    userPermissions: string[] = [],
    idempotencyKey?: string,
  ): Promise<PosCheckoutResponseDto> {
    return this.executeCheckoutInternal(dto, {
      userId,
      userPermissions,
      idempotencyKey,
      skipCashCalculation: false,
    });
  }

  private async executeCheckoutInternal(
    dto: PosCheckoutDto,
    options: {
      userId?: string;
      userPermissions?: string[];
      idempotencyKey?: string;
      skipCashCalculation?: boolean;
    },
  ): Promise<PosCheckoutResponseDto> {
    const {
      userId,
      userPermissions = [],
      idempotencyKey,
      skipCashCalculation = false,
    } = options;
    const {
      items,
      branchId,
      customerId,
      discountPercentage,
      paymentMethod,
      amountReceived,
      dteType,
      referenceNumber,
      cardLastFour,
      cardBrand,
      authCode,
    } = dto;

    const cleanKey = this.normalizePosIdempotencyKey(idempotencyKey);
    const requestHash = PosSalesService.buildPosRequestHash(dto, userId);

    if (cleanKey) {
      const existing = await this.dataSource.manager.findOne(
        CheckoutIdempotency,
        {
          where: { key: cleanKey },
        },
      );

      if (existing) {
        const replay = this.buildReplayResponse(
          existing,
          requestHash,
          dto,
          userId,
          skipCashCalculation,
        );
        if (replay) {
          return replay;
        }
      }
    }

    if (!items || items.length === 0) {
      throw PosDomainException.invalidQuantity(
        'El checkout debe contener al menos una línea de ítem',
      );
    }

    if (!Object.values(PosPaymentMethod).includes(paymentMethod)) {
      throw PosDomainException.invalidQuantity(
        `Método de pago "${paymentMethod}" no soportado`,
      );
    }

    // Validar y resolver tipo DTE
    const selectedDteType = dteType ?? DteType.FACTURA;
    if (selectedDteType === DteType.NOTA_CREDITO) {
      throw PosDomainException.invalidDte(
        'El tipo de DTE "05" (Nota de Crédito) está reservado exclusivamente para flujos de anulación/ajuste y no está permitido en el checkout ordinario de POS',
      );
    }

    if (selectedDteType === DteType.CREDITO_FISCAL && !customerId) {
      throw PosDomainException.invalidDte(
        'El comprobante de Crédito Fiscal (03) requiere un cliente (customerId) registrado',
      );
    }

    // 1. Validar permiso de descuento si aplica
    const discount = discountPercentage ?? 0;
    if (discount > 0) {
      const hasDiscountPermission =
        userPermissions.includes('pos.discounts.apply') ||
        userPermissions.includes('*');
      if (!hasDiscountPermission) {
        throw new ForbiddenException(
          'El usuario no cuenta con el permiso pos.discounts.apply para aplicar descuentos',
        );
      }
    }

    // 2. Consolidar líneas duplicadas en memoria
    const consolidatedItems = this.consolidateItems(items);

    return withDeadlockRetry(async () => {
      const queryRunner = this.dataSource.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();

      let idempotencyRecord: CheckoutIdempotency | null = null;

      try {
        if (cleanKey) {
          const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
          try {
            idempotencyRecord = queryRunner.manager.create(
              CheckoutIdempotency,
              {
                key: cleanKey,
                requestHash,
                source: null,
                customerId: customerId ?? null,
                cartSnapshot: {
                  operation: 'POS_CHECKOUT',
                  actorId: userId ?? null,
                  branchId: branchId ?? null,
                },
                status: CheckoutIdempotencyStatus.PROCESSING,
                expiresAt,
              },
            );
            await queryRunner.manager.save(
              CheckoutIdempotency,
              idempotencyRecord,
            );
          } catch (err: any) {
            if (
              err?.code === '23505' ||
              err?.message?.includes('duplicate key') ||
              err?.message?.includes('UNIQUE constraint')
            ) {
              const concurrent = await this.dataSource.manager.findOne(
                CheckoutIdempotency,
                { where: { key: cleanKey } },
              );
              if (concurrent) {
                const replay = this.buildReplayResponse(
                  concurrent,
                  requestHash,
                  dto,
                  userId,
                  skipCashCalculation,
                );
                if (replay) {
                  await queryRunner.rollbackTransaction();
                  return replay;
                }
              }
              throw new ConflictException({
                code: 'CHECKOUT_ALREADY_PROCESSING',
                message:
                  'Solicitud concurrente procesando la misma clave de idempotencia',
              });
            }
            throw err;
          }
        }
        // 3. Validar cliente si fue especificado
        let activeCustomerId: string | null = null;
        if (customerId) {
          const customer = await queryRunner.manager.findOne(Customer, {
            where: { id: customerId, deletedAt: IsNull() },
          });

          if (!customer) {
            throw new NotFoundException(
              `Cliente con ID ${customerId} no encontrado`,
            );
          }

          if (!customer.isActive) {
            throw new UnprocessableEntityException(
              `El cliente "${customer.fullName}" se encuentra inactivo`,
            );
          }

          activeCustomerId = customer.id;
        }

        // Clasificar ítems consolidados por tipo
        const productItems = consolidatedItems.filter(
          (i) => i.itemType === PosItemType.PRODUCT,
        );
        const serviceItems = consolidatedItems.filter(
          (i) => i.itemType === PosItemType.SERVICE,
        );

        const preparedItems: PreparedItem[] = [];
        const inventoryMovementsToSave: {
          productId: string;
          inventoryDetailId: string | null;
          stockBefore: number;
          stockAfter: number;
          quantity: number;
        }[] = [];

        // 4. Procesar líneas de PRODUCT: Bloqueo pesimista ordenado anti-deadlock (branchId -> inventoryId ASC -> detailId ASC)
        if (productItems.length > 0) {
          for (const item of productItems) {
            if (item.unitPrice !== undefined && item.unitPrice !== null) {
              throw new BadRequestException(
                'No se permite enviar un precio unitario (unitPrice) manual para líneas de tipo PRODUCT; se consulta el catálogo',
              );
            }
          }

          const productLineInputs: PosCartLineInput[] = productItems.map(
            (i) => ({
              productId: i.productId!,
              variantId: i.variantId,
              quantity: i.quantity,
            }),
          );

          const validationResult =
            await this.posCartLineValidator.validateLines(productLineInputs);

          // BE-FIX-INV-10: Resolver targets de bloqueo deterministas
          const lockTargets: InventoryLockTarget[] = [];
          for (const item of productItems) {
            if (item.variantId) {
              let detail: InventoryDetail | null = null;
              if (typeof queryRunner.manager.findOne === 'function') {
                detail = await queryRunner.manager.findOne(InventoryDetail, {
                  where: { id: item.variantId },
                });
              }
              if (
                !detail &&
                typeof queryRunner.manager.createQueryBuilder === 'function'
              ) {
                const qb = queryRunner.manager.createQueryBuilder(
                  InventoryDetail,
                  'd',
                );
                detail = await qb
                  .where('d.id = :id', { id: item.variantId })
                  .getOne();
              }
              if (!detail) {
                throw new NotFoundException(
                  `Variante de inventario con ID ${item.variantId} no encontrada`,
                );
              }
              lockTargets.push({
                branchId: branchId ?? detail.branchId ?? null,
                inventoryId: detail.inventoryId,
                inventoryDetailId: detail.id,
                productVariantId: item.variantId,
                productId: item.productId,
                quantity: item.quantity,
              });
            } else {
              let inv: Inventory | null = null;
              if (typeof queryRunner.manager.findOne === 'function') {
                inv = await queryRunner.manager.findOne(Inventory, {
                  where: { productId: item.productId },
                });
              }
              if (
                !inv &&
                typeof queryRunner.manager.createQueryBuilder === 'function'
              ) {
                const qb = queryRunner.manager.createQueryBuilder(
                  Inventory,
                  'i',
                );
                inv = await qb
                  .where('i.productId = :productId', {
                    productId: item.productId,
                  })
                  .getOne();
              }
              if (!inv) {
                throw new NotFoundException(
                  `Inventario para producto con ID ${item.productId} no encontrado`,
                );
              }
              lockTargets.push({
                branchId: branchId ?? null,
                inventoryId: inv.id,
                inventoryDetailId: null,
                productId: item.productId,
                quantity: item.quantity,
              });
            }
          }

          // Adquirir locks estrictamente en secuencia canónica (Inventory ASC -> Detail ASC)
          const lockedEntities = await acquireCanonicalInventoryLocks(
            queryRunner.manager,
            lockTargets,
          );

          for (let idx = 0; idx < productItems.length; idx++) {
            const item = productItems[idx];
            const vp = validationResult.validatedLines[idx];

            let stockBefore = 0;
            let stockAfter = 0;
            let unitCostSnapshot: number | null = null;

            if (item.variantId) {
              const detail = lockedEntities.details.get(item.variantId);
              if (!detail) {
                throw new NotFoundException(
                  `Variante de inventario con ID ${item.variantId} no encontrada`,
                );
              }

              unitCostSnapshot = Number(detail.unitCost);

              const currentStock = Number(detail.stock ?? 0);
              if (currentStock < item.quantity) {
                throw new ConflictException(
                  `Stock insuficiente para la variante "${vp.commercialName}${vp.sku ? ' (' + vp.sku + ')' : ''}". Disponible: ${currentStock}, Solicitado: ${item.quantity}`,
                );
              }

              stockBefore = currentStock;
              stockAfter = currentStock - item.quantity;

              detail.stock = stockAfter;
              await queryRunner.manager.save(InventoryDetail, detail);

              const inventory = lockedEntities.inventories.get(
                detail.inventoryId,
              );
              if (inventory) {
                inventory.stock = Number(inventory.stock ?? 0) - item.quantity;
                if (inventory.stock <= 0) {
                  inventory.status = InventoryStatus.OUT_OF_STOCK;
                }
                await queryRunner.manager.save(Inventory, inventory);
              }
            } else {
              const target = lockTargets.find(
                (t) => t.productId === item.productId,
              );
              const inventory = target
                ? lockedEntities.inventories.get(target.inventoryId)
                : null;

              if (!inventory) {
                throw new NotFoundException(
                  `Inventario para producto con ID ${item.productId} no encontrado`,
                );
              }

              const costDetails = await queryRunner.manager.find(
                InventoryDetail,
                {
                  where: { inventoryId: inventory.id },
                },
              );
              if (costDetails.length !== 1) {
                throw new UnprocessableEntityException(
                  `No se puede identificar un costo unitario único para producto ${item.productId}`,
                );
              }
              unitCostSnapshot = Number(costDetails[0].unitCost);

              const currentStock = Number(inventory.stock ?? 0);
              if (currentStock < item.quantity) {
                throw new ConflictException(
                  `Stock insuficiente para el producto "${inventory.productName}". Disponible: ${currentStock}, Solicitado: ${item.quantity}`,
                );
              }

              stockBefore = currentStock;
              stockAfter = currentStock - item.quantity;

              inventory.stock = stockAfter;
              if (stockAfter <= 0) {
                inventory.status = InventoryStatus.OUT_OF_STOCK;
              }
              await queryRunner.manager.save(Inventory, inventory);
            }

            if (
              unitCostSnapshot === null ||
              !Number.isFinite(unitCostSnapshot) ||
              unitCostSnapshot < 0
            ) {
              throw new UnprocessableEntityException(
                `Costo unitario histórico no verificable para producto ${item.productId}`,
              );
            }

            inventoryMovementsToSave.push({
              productId: item.productId!,
              inventoryDetailId: item.variantId ?? null,
              stockBefore,
              stockAfter,
              quantity: item.quantity,
            });

            preparedItems.push({
              itemType: PosItemType.PRODUCT,
              productId: vp.productId,
              variantId: vp.variantId ?? null,
              serviceId: null,
              itemName: vp.commercialName,
              sku: vp.sku ?? null,
              unitPrice: vp.effectivePrice,
              unitCostSnapshot,
              quantity: vp.quantity,
              taxClassification: TaxClassification.TAXABLE,
              notes: null,
            });
          }
        }

        // 5. Validar y resolver líneas de servicios desde BD (Excluidos de inventario)
        for (const serviceItem of serviceItems) {
          if (!serviceItem.serviceId) {
            throw new UnprocessableEntityException(
              'El serviceId es obligatorio para líneas de tipo SERVICE',
            );
          }

          if (
            serviceItem.unitPrice === undefined ||
            serviceItem.unitPrice === null ||
            typeof serviceItem.unitPrice !== 'number' ||
            isNaN(serviceItem.unitPrice) ||
            serviceItem.unitPrice <= 0
          ) {
            throw new BadRequestException(
              'El precio unitario (unitPrice) es obligatorio y debe ser numérico mayor a 0 para líneas de tipo SERVICE',
            );
          }

          const priceParts = serviceItem.unitPrice.toString().split('.');
          if (priceParts[1] && priceParts[1].length > 2) {
            throw new BadRequestException(
              'El precio unitario (unitPrice) de un servicio no puede tener más de 2 decimales',
            );
          }

          const serviceEntity = await queryRunner.manager.findOne(PosService, {
            where: { id: serviceItem.serviceId, deletedAt: IsNull() },
          });

          if (!serviceEntity) {
            throw new NotFoundException(
              `Servicio con ID ${serviceItem.serviceId} no encontrado o eliminado lógicamente`,
            );
          }

          if (serviceEntity.status !== ServiceStatus.ACTIVE) {
            throw new UnprocessableEntityException(
              `El servicio "${serviceEntity.name}" se encuentra inactivo y no es vendible`,
            );
          }

          const unitPrice = Number(serviceItem.unitPrice);
          const rawNotes = serviceItem.notes ? serviceItem.notes.trim() : null;
          const sanitizedNotes =
            rawNotes && rawNotes.length > 0 ? rawNotes : null;

          preparedItems.push({
            itemType: PosItemType.SERVICE,
            productId: null,
            variantId: null,
            serviceId: serviceEntity.id,
            itemName: serviceEntity.name,
            sku: null,
            unitPrice,
            unitCostSnapshot: null,
            quantity: serviceItem.quantity,
            taxClassification: TaxClassification.TAXABLE,
            notes: sanitizedNotes,
          });
        }

        // 6. Invocar motor tributario y financiero desacoplado
        const taxLineInputs: TaxCalculationLineInput[] = preparedItems.map(
          (pi) => ({
            unitPrice: pi.unitPrice,
            quantity: pi.quantity,
            taxClassification: pi.taxClassification,
          }),
        );

        const taxResult = this.posTaxCalculationService.calculate(
          taxLineInputs,
          discount,
        );
        const { summary, lines: calculatedLines } = taxResult;

        if (summary.total <= 0) {
          throw new UnprocessableEntityException({
            code: 'INVALID_CHECKOUT_TOTAL',
            message: 'El total a cobrar en checkout POS debe ser mayor a 0',
          });
        }

        // 7. Validar monto recibido y calcular vuelto transitorio para CASH (sin persistir en BD)
        const transientCash: { amountReceived: number | null; change: number } =
          {
            amountReceived: null,
            change: 0,
          };

        if (!skipCashCalculation && paymentMethod === PosPaymentMethod.CASH) {
          const cashCalculator =
            this.posCashCalculationService ?? new PosCashCalculationService();
          const cashResult = cashCalculator.calculate(
            summary.total,
            amountReceived as number,
          );
          transientCash.amountReceived = cashResult.amountReceived;
          transientCash.change = cashResult.change;
        }

        // 8. Crear entidad Sale (persistencia neta: amountReceived=null, changeAmount=0)
        const timestamp = Date.now();
        const randomSuffix = Math.floor(Math.random() * 9000 + 1000);
        const saleNumber = `SALE-${timestamp}-${randomSuffix}`;

        const saleEntity = queryRunner.manager.create(Sale, {
          saleNumber,
          branchId: branchId ?? null,
          customerId: activeCustomerId,
          paymentMethod: paymentMethod ?? PosPaymentMethod.CASH,
          dteType: selectedDteType,
          amountReceived: null,
          changeAmount: 0,
          subtotalAmount: summary.subtotal,
          discountPercentage: discount,
          discountAmount: summary.discount,
          taxableBase: summary.taxableBase,
          taxIncluded: summary.taxIncluded,
          exemptAmount: summary.exemptAmount,
          nonSubjectAmount: summary.nonSubjectAmount,
          totalAmount: summary.total,
          status: 'COMPLETED',
          createdById: userId ?? null,
        });

        const savedSale = await queryRunner.manager.save(Sale, saleEntity);

        // 9. Crear entidades SaleDetail con snapshots inmutables y desglose fiscal
        const detailEntities: SaleDetail[] = preparedItems.map(
          (item, index) => {
            const calcLine = calculatedLines[index];
            return queryRunner.manager.create(SaleDetail, {
              saleId: savedSale.id,
              itemType: item.itemType,
              productId: item.productId,
              variantId: item.variantId,
              serviceId: item.serviceId,
              itemName: item.itemName,
              sku: item.sku,
              unitPrice: item.unitPrice,
              quantity: item.quantity,
              originalSubtotal: calcLine.originalSubtotal,
              discountAmount: calcLine.discountAmount,
              subtotal: calcLine.subtotal,
              taxClassification: calcLine.taxClassification,
              taxableBase: calcLine.taxableBase,
              taxIncluded: calcLine.taxIncluded,
              notes: item.notes,
            });
          },
        );

        const savedDetails = await queryRunner.manager.save(
          SaleDetail,
          detailEntities,
        );

        // 10. Persistencia atómica del pago neto en SalePayment (valores neutros de efectivo)
        const paymentEntity = queryRunner.manager.create(SalePayment, {
          saleId: savedSale.id,
          paymentMethod,
          amount: summary.total,
          amountReceived: null,
          changeAmount: 0,
          referenceNumber: referenceNumber ?? null,
          cardLastFour: cardLastFour ?? null,
          cardBrand: cardBrand ?? null,
          authCode: authCode ?? null,
          status: 'COMPLETED',
        });

        const savedPayment = await queryRunner.manager.save(
          SalePayment,
          paymentEntity,
        );

        // 11. Registrar trazabilidad Kardex en InventoryMovement para líneas de PRODUCT
        for (const mov of inventoryMovementsToSave) {
          const movementEntity = queryRunner.manager.create(InventoryMovement, {
            productId: mov.productId,
            inventoryDetailId: mov.inventoryDetailId,
            type: MovementType.OUT,
            quantity: mov.quantity,
            stockBefore: mov.stockBefore,
            stockAfter: mov.stockAfter,
            notes: `Venta POS ${savedSale.saleNumber}`,
            referenceId: savedSale.id,
            channel: MovementChannel.TIENDA_FISICA,
            createdById: userId ?? null,
          });
          await queryRunner.manager.save(InventoryMovement, movementEntity);
        }

        savedSale.details = savedDetails;
        savedSale.payments = [savedPayment];
        const persistedSummaryResponse =
          PosCheckoutResponseDto.fromEntity(savedSale);
        const checkoutResult = PosCheckoutResponseDto.fromEntity(
          savedSale,
          transientCash,
        );

        if (idempotencyRecord) {
          idempotencyRecord.status = CheckoutIdempotencyStatus.COMPLETED;
          idempotencyRecord.response = this.sanitizeIdempotencyResponse(
            persistedSummaryResponse,
          );
          await queryRunner.manager.save(
            CheckoutIdempotency,
            idempotencyRecord,
          );
        }

        await queryRunner.commitTransaction();

        return checkoutResult;
      } catch (error: any) {
        await queryRunner.rollbackTransaction();
        this.logger.error(
          `Error al procesar checkout POS (${error?.name ?? 'Error'})`,
        );
        throw error;
      } finally {
        await queryRunner.release();
      }
    });
  }

  async createSale(
    dto: CreatePosSaleDto,
    userId?: string,
    userPermissions: string[] = [],
  ): Promise<PosSaleResponseDto> {
    const legacyCheckoutDto: PosCheckoutDto = {
      ...dto,
      paymentMethod: PosPaymentMethod.CASH,
    };
    const checkoutRes = await this.executeCheckoutInternal(legacyCheckoutDto, {
      userId,
      userPermissions,
      skipCashCalculation: true,
    });
    return PosSaleResponseDto.fromEntity({
      id: checkoutRes.id,
      saleNumber: checkoutRes.saleNumber,
      branchId: checkoutRes.branchId,
      customerId: checkoutRes.customerId,
      subtotalAmount: checkoutRes.subtotalAmount,
      discountPercentage: checkoutRes.discountPercentage,
      discountAmount: checkoutRes.discountAmount,
      taxableBase: checkoutRes.taxableBase,
      taxIncluded: checkoutRes.taxIncluded,
      exemptAmount: checkoutRes.summary.exemptAmount,
      nonSubjectAmount: checkoutRes.summary.nonSubjectAmount,
      totalAmount: checkoutRes.totalAmount,
      status: checkoutRes.status,
      createdById: userId ?? null,
      details: checkoutRes.details as any,
      createdAt: checkoutRes.createdAt,
      updatedAt: checkoutRes.createdAt,
      deletedAt: null,
      paymentMethod: checkoutRes.paymentMethod,
      dteType: checkoutRes.dteType,
      amountReceived: null,
      changeAmount: 0,
      payments: [],
    });
  }
}
