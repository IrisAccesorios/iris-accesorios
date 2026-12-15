import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull, EntityManager } from 'typeorm';
import { CheckoutDto, CheckoutPreviewDto } from '../dto/checkout.dto';
import { CheckoutSource } from '../enums/checkout-source.enum';
import { DeliveryType } from '../enums/delivery-type.enum';
import { DeliveryMethod } from '../enums/delivery-method.enum';
import { PaymentMethod } from '../../payments/enums/payment-method.enum';
import {
  EcommercePaymentMethodPolicy,
  TargetEcommercePaymentMethod,
} from '../../payments/wompi/policies/ecommerce-payment-method.policy';
import { OrderErrorCode } from '../enums/order-error-code.enum';
import { Customer } from '../../customers/entities/customer.entity';
import { Branch } from '../../branches/entities/branch.entity';
import { Product } from '../../products/entities/product.entity';
import { ProductStatus } from '../../products/enums/product-status.enum';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { Cart } from '../../cart/entities/cart.entity';
import { CartStatus } from '../../cart/enums/cart-status.enum';
import { InventoryReservation } from '../../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../../inventory/enums/reservation-status.enum';
import { CHECKOUT_CONFIG } from '../config/checkout.config';
import { hashGuestToken } from '../../../common/utils/security.util';
import { validateAndNormalizeContactPhone } from '../utils/phone-validator.util';
import { ProductSpecification } from '../../products/helpers/product-specification.helper';
import {
  assertNoForbiddenCardFields,
  MAX_CHECKOUT_ITEM_QUANTITY,
} from '../utils/checkout-payload-guard.util';

export interface PriceCalculationResult {
  salePrice: number;
  discountPercentage: number;
  discountAmount: number;
  effectivePrice: number;
  lineBaseTotal: number;
  lineTotal: number;
  lineDiscountTotal: number;
}

export const ECOMMERCE_CHECKOUT_CURRENCY = 'USD';
export const WOMPI_MINIMUM_AMOUNT_USD = 0.01;

@Injectable()
export class OrderPricingService {
  constructor(
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(ProductVariantConfig)
    private readonly variantConfigRepository: Repository<ProductVariantConfig>,
    @Optional()
    private readonly paymentMethodPolicy?: EcommercePaymentMethodPolicy,
  ) {}

  /**
   * Calcula el precio unitario y montos de descuento vigentes para un producto.
   */
  public calculateItemPrice(
    product: Product,
    quantity: number,
    referenceDate: Date = new Date(),
  ): PriceCalculationResult {
    const salePrice = Number(product.salePrice);
    const isDiscountActive = ProductSpecification.isDiscountActive(
      product.discount,
      product.discountStartsAt,
      product.discountEndsAt,
      referenceDate,
    );
    const discountPercentage = isDiscountActive
      ? Number(product.discount || 0)
      : 0;
    const effectivePrice = ProductSpecification.calculateEffectivePrice(
      salePrice,
      product.discount,
      product.discountStartsAt,
      product.discountEndsAt,
      referenceDate,
    );
    const discountAmount = Number((salePrice - effectivePrice).toFixed(2));
    const lineBaseTotal = Number((salePrice * quantity).toFixed(2));
    const lineTotal = Number((effectivePrice * quantity).toFixed(2));
    const lineDiscountTotal = Number((lineBaseTotal - lineTotal).toFixed(2));

    return {
      salePrice,
      discountPercentage,
      discountAmount,
      effectivePrice,
      lineBaseTotal,
      lineTotal,
      lineDiscountTotal,
    };
  }

  /**
   * Calcula el costo de despacho según modalidad y umbral de envío gratis.
   */
  public calculateShippingCost(
    deliveryMethod: DeliveryMethod,
    effectiveSubtotal: number,
  ): { shippingTotal: string; freeShippingApplied: boolean } {
    if (deliveryMethod === DeliveryMethod.HOME_DELIVERY) {
      if (effectiveSubtotal >= CHECKOUT_CONFIG.FREE_SHIPPING_THRESHOLD) {
        return { shippingTotal: '0.00', freeShippingApplied: true };
      }
      return {
        shippingTotal: CHECKOUT_CONFIG.STANDARD_SHIPPING_FEE.toFixed(2),
        freeShippingApplied: false,
      };
    }
    return { shippingTotal: '0.00', freeShippingApplied: false };
  }

  /**
   * Revalida stock, pertenencias, promociones activas y precios finales del checkout.
   */
  async checkoutPreview(
    checkoutDto: CheckoutDto | CheckoutPreviewDto,
    userId?: string,
    xCartToken?: string,
    manager?: EntityManager,
  ): Promise<any> {
    const { source, items, contact, delivery, paymentMethod } = checkoutDto;
    assertNoForbiddenCardFields(checkoutDto);

    const policy =
      this.paymentMethodPolicy ?? new EcommercePaymentMethodPolicy();

    // 1. Validar método seleccionado (si viene en el payload) mediante política única Ecommerce
    const hasSelectedPaymentMethod =
      paymentMethod !== undefined &&
      paymentMethod !== null &&
      String(paymentMethod).trim() !== '';

    if (hasSelectedPaymentMethod) {
      policy.assertAllowedForNewCheckout(paymentMethod, delivery.deliveryType);
    }

    // 2. Normalizar y validar datos de contacto
    const emailNormal = contact.email.trim().toLowerCase();
    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(emailNormal)) {
      throw new BadRequestException(
        'Formato de correo electrónico inválido (RFC 5322)',
      );
    }

    const phoneNormalized = validateAndNormalizeContactPhone(contact?.phone);
    contact.phone = phoneNormalized;

    if (contact.dui) {
      const cleanDui = contact.dui.replace(/-/g, '').trim();
      if (cleanDui.length !== 9 || !/^\d{9}$/.test(cleanDui)) {
        throw new BadRequestException(
          'El formato de DUI debe ser de 9 dígitos numéricos.',
        );
      }
      let sum = 0;
      for (let i = 0; i < 8; i++) {
        sum += parseInt(cleanDui[i], 10) * (9 - i);
      }
      const rem = sum % 10;
      const validator = rem === 0 ? 0 : 10 - rem;
      if (validator !== parseInt(cleanDui[8], 10)) {
        throw new BadRequestException(
          'El DUI ingresado no es válido (dígito verificador incorrecto).',
        );
      }
    }

    // 3. Resolución de Comprador
    if (userId) {
      const user = await this.customerRepository.findOne({
        where: { id: userId },
      });
      if (!user) {
        throw new NotFoundException(`Cliente con ID ${userId} no encontrado`);
      }
      if (!user.isActive) {
        throw new BadRequestException({
          message: 'El cliente no se encuentra activo',
          code: 'CUSTOMER_INACTIVE',
        });
      }
    }

    // 4. Mapear DeliveryType a DeliveryMethod y validar territorialidad/sucursales
    const deliveryMethod =
      delivery.deliveryType === DeliveryType.HOME_DELIVERY
        ? DeliveryMethod.HOME_DELIVERY
        : DeliveryMethod.PICKUP;

    if (delivery.deliveryType === DeliveryType.HOME_DELIVERY) {
      const { departmentId, districtId, city, addressLine, branchId } =
        delivery;
      if (!departmentId || !districtId || !city || !addressLine) {
        throw new BadRequestException({
          message: 'Dirección completa es requerida para entrega a domicilio',
          code: 'INVALID_DELIVERY_DATA',
        });
      }
      if (branchId) {
        delete (delivery as any).branchId;
      }

      const {
        validateDepartmentDistrict,
      } = require('../../../common/utils/address.util');
      if (!validateDepartmentDistrict(departmentId, districtId)) {
        throw new BadRequestException({
          message:
            'Departamento y distrito no coinciden o tienen formato inválido',
          code: 'INVALID_DELIVERY_DATA',
        });
      }
    } else if (delivery.deliveryType === DeliveryType.STORE_PICKUP) {
      const { branchId, departmentId, districtId, city, addressLine } =
        delivery;
      if (!branchId) {
        throw new BadRequestException({
          message: 'branchId es obligatorio para retiro en tienda',
          code: 'INVALID_DELIVERY_DATA',
        });
      }
      if (departmentId || districtId || city || addressLine) {
        delete (delivery as any).departmentId;
        delete (delivery as any).districtId;
        delete (delivery as any).city;
        delete (delivery as any).addressLine;
      }
      const branch = await this.branchRepository.findOne({
        where: { id: branchId },
      });
      if (!branch) {
        throw new NotFoundException({
          message: `Sucursal con ID ${branchId} no encontrada`,
          code: 'BRANCH_NOT_FOUND',
        });
      }
      if (!branch.isActive) {
        throw new BadRequestException({
          message: 'La sucursal seleccionada no está activa',
          code: 'BRANCH_NOT_AVAILABLE_FOR_PICKUP',
        });
      }
      if (!branch.allowsPickup) {
        throw new BadRequestException({
          message: 'La sucursal seleccionada no permite retiro en tienda',
          code: 'BRANCH_NOT_AVAILABLE_FOR_PICKUP',
        });
      }
    }

    // 5. Resolver ítems reales basados en el origen (source)
    let itemsToProcess: {
      productId?: string;
      variantId: string;
      quantity: number;
      size?: string;
      color?: string;
      sku?: string;
      referencePrice?: number;
    }[] = [];

    const activeManager = manager || this.customerRepository.manager;
    const cartRepository = activeManager.getRepository(Cart);
    let userCart: Cart | null = null;

    if (source === CheckoutSource.BUY_NOW) {
      if (!items || items.length === 0) {
        throw new BadRequestException(
          'Los ítems son obligatorios cuando source es BUY_NOW',
        );
      }
      for (const item of items) {
        if (
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity > MAX_CHECKOUT_ITEM_QUANTITY
        ) {
          throw new BadRequestException({
            code: OrderErrorCode.VALIDATION_ERROR,
            message: `La cantidad debe ser un entero entre 1 y ${MAX_CHECKOUT_ITEM_QUANTITY}`,
          });
        }
      }
      itemsToProcess = items.map((item) => ({
        productId: (item as any).productId,
        variantId: item.variantId,
        quantity: item.quantity,
        size: (item as any).size,
        color: (item as any).color,
        sku: (item as any).sku,
        referencePrice: item.priceAtAdded
          ? Number(item.priceAtAdded)
          : (item as any).price !== undefined
            ? Number((item as any).price)
            : undefined,
      }));
    } else if (source === CheckoutSource.CART) {
      if (userId) {
        userCart = await cartRepository.findOne({
          where: {
            customerId: userId,
            status: CartStatus.ACTIVE,
            deletedAt: IsNull(),
          },
          relations: [
            'items',
            'items.product',
            'items.product.inventory',
            'items.variantConfig',
            'items.variantConfig.inventoryDetail',
          ],
        });
      }

      if (!userCart && xCartToken?.trim()) {
        userCart = await cartRepository.findOne({
          where: {
            guestTokenHash: hashGuestToken(xCartToken.trim()),
            status: CartStatus.ACTIVE,
            deletedAt: IsNull(),
          },
          relations: [
            'items',
            'items.product',
            'items.product.inventory',
            'items.variantConfig',
            'items.variantConfig.inventoryDetail',
          ],
        });
      }

      if (!userCart) {
        throw new NotFoundException({
          message: 'Carrito no encontrado',
          code: 'CART_NOT_FOUND',
        });
      }
      if (!userCart.items || userCart.items.length === 0) {
        throw new BadRequestException({
          message: 'El carrito está vacío',
          code: 'CART_EMPTY',
        });
      }

      itemsToProcess = userCart.items.map((item) => {
        if (!item.product) {
          throw new BadRequestException(
            'El carrito contiene un producto no válido',
          );
        }
        const dtoItem = items?.find((di) => di.variantId === item.variantId);
        const detail = item.variantConfig?.inventoryDetail;
        const refPrice = dtoItem?.priceAtAdded
          ? Number(dtoItem.priceAtAdded)
          : undefined;
        return {
          productId: item.product?.id,
          variantId: item.variantId,
          quantity: item.quantity,
          size: detail?.size ?? undefined,
          color: detail?.color ?? undefined,
          sku: detail?.sku,
          referencePrice: refPrice,
        };
      });
    }

    // 6. Recalcular stock y precios en tiempo real
    const priceChangedDetails: any[] = [];
    let totalSubtotal = 0;
    let totalDiscount = 0;
    let totalEffective = 0;
    let hasPriceChanged = false;

    for (const itemDto of itemsToProcess) {
      const variant = await this.variantConfigRepository.findOne({
        where: { id: itemDto.variantId },
        relations: ['product', 'product.inventory', 'inventoryDetail'],
      });
      if (!variant?.product || !variant.inventoryDetail) {
        throw new NotFoundException({
          code: 'VARIANT_NOT_FOUND',
          message: `Variante con ID ${itemDto.variantId} no encontrada`,
        });
      }

      if (
        itemDto.productId &&
        variant.productId &&
        variant.productId !== itemDto.productId
      ) {
        throw new BadRequestException({
          success: false,
          code: 'VARIANT_PRODUCT_MISMATCH',
          message: `La variante con ID ${itemDto.variantId} no pertenece al producto ${itemDto.productId}`,
        });
      }

      const previewBranchId = delivery?.branchId;
      if (
        previewBranchId &&
        variant.inventoryDetail.branchId &&
        variant.inventoryDetail.branchId !== previewBranchId
      ) {
        throw new ConflictException({
          success: false,
          error: {
            code: 'BRANCH_MISMATCH',
            message: `La variante "${variant.inventoryDetail.sku || itemDto.variantId}" no pertenece a la sucursal seleccionada.`,
            details: {
              variantId: itemDto.variantId,
              sku: variant.inventoryDetail.sku,
              selectedBranchId: previewBranchId,
              variantBranchId: variant.inventoryDetail.branchId,
            },
          },
        });
      }

      const product = variant.product;
      if (
        product.status !== ProductStatus.ACTIVE ||
        !product.isActive ||
        !product.isPublished ||
        product.deletedAt !== null
      ) {
        throw new BadRequestException(
          `El producto "${product.commercialName}" no está disponible para venta.`,
        );
      }

      if (!product.inventory) {
        throw new BadRequestException(
          `El producto ${product.id} no tiene inventario asignado`,
        );
      }

      let activeReservations: InventoryReservation[] = [];
      try {
        if (typeof (activeManager as any).createQueryBuilder === 'function') {
          const qb = (activeManager as any).createQueryBuilder(
            InventoryReservation,
            'res',
          );
          if (
            typeof qb.where === 'function' &&
            typeof qb.andWhere === 'function' &&
            typeof qb.getMany === 'function'
          ) {
            activeReservations = await qb
              .where(
                '(res.inventoryDetailId = :detailId OR (res.inventoryDetailId IS NULL AND res.inventoryId = :inventoryId AND res.productId = :productId))',
                {
                  detailId: variant.inventoryDetail.id,
                  inventoryId: variant.inventoryDetail.inventoryId,
                  productId: product.id,
                },
              )
              .andWhere('res.status = :activeStatus', {
                activeStatus: ReservationStatus.ACTIVE,
              })
              .andWhere('res.expiresAt > :now', { now: new Date() })
              .getMany();
          }
        }
      } catch {
        activeReservations = [];
      }

      const reservedForVariant = activeReservations.reduce(
        (acc, r) => acc + Number(r.quantity || 0),
        0,
      );

      const netAvailableStock = Math.max(
        0,
        Number(variant.inventoryDetail.stock || 0) - reservedForVariant,
      );

      if (netAvailableStock < itemDto.quantity) {
        throw new ConflictException({
          success: false,
          error: {
            code: 'STOCK_CONFLICT',
            message: `Conflicto de disponibilidad: el SKU "${variant.inventoryDetail.sku}" no cuenta con stock disponible suficiente`,
            details: {
              variantId: itemDto.variantId,
              sku: variant.inventoryDetail.sku,
              requestedQuantity: itemDto.quantity,
              availableStock: netAvailableStock,
            },
          },
        });
      }

      const pricing = this.calculateItemPrice(product, itemDto.quantity);

      totalSubtotal += pricing.lineBaseTotal;
      totalDiscount += pricing.lineDiscountTotal;
      totalEffective += pricing.lineTotal;

      if (
        itemDto.referencePrice !== undefined &&
        Number(itemDto.referencePrice.toFixed(2)) !== pricing.effectivePrice
      ) {
        hasPriceChanged = true;
      }

      priceChangedDetails.push({
        variantId: itemDto.variantId,
        salePrice: pricing.salePrice.toFixed(2),
        effectivePrice: pricing.effectivePrice.toFixed(2),
        quantity: itemDto.quantity,
        lineTotal: pricing.lineTotal.toFixed(2),
      });
    }

    if (hasPriceChanged) {
      throw new ConflictException({
        success: false,
        error: {
          code: 'PRICE_CHANGED',
          message: 'Uno o más productos cambiaron de precio',
          details: {
            items: priceChangedDetails,
            subtotal: totalSubtotal.toFixed(2),
            discountTotal: totalDiscount.toFixed(2),
            effectiveSubtotal: totalEffective.toFixed(2),
          },
        },
      });
    }

    // 7. Calcular costo de envío, total y elegibilidad monetaria Wompi (USD >= 0.01)
    const shipping = this.calculateShippingCost(deliveryMethod, totalEffective);
    const total = Number(
      (totalEffective + Number(shipping.shippingTotal)).toFixed(2),
    );
    const wompiEligible = total >= WOMPI_MINIMUM_AMOUNT_USD;

    if (
      hasSelectedPaymentMethod &&
      String(paymentMethod).trim().toUpperCase() ===
        TargetEcommercePaymentMethod.WOMPI &&
      !wompiEligible
    ) {
      throw new UnprocessableEntityException({
        success: false,
        code: OrderErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
        message:
          'El monto mínimo para pagos en línea con Wompi es de 0.01 USD.',
        details: {
          currency: ECOMMERCE_CHECKOUT_CURRENCY,
          total: total.toFixed(2),
          minimumAmount: WOMPI_MINIMUM_AMOUNT_USD.toFixed(2),
          paymentMethod: TargetEcommercePaymentMethod.WOMPI,
        },
      });
    }

    const rawAvailableMethods = policy.getAvailableMethodsForDelivery(
      delivery.deliveryType,
    );
    const availablePaymentMethods = wompiEligible
      ? rawAvailableMethods
      : rawAvailableMethods.filter(
          (method) => method !== TargetEcommercePaymentMethod.WOMPI,
        );

    return {
      success: true,
      data: {
        currency: ECOMMERCE_CHECKOUT_CURRENCY,
        minimumOnlineAmount: WOMPI_MINIMUM_AMOUNT_USD.toFixed(2),
        wompiEligible,
        availablePaymentMethods,
        subtotal: totalSubtotal.toFixed(2),
        discountTotal: totalDiscount.toFixed(2),
        shippingTotal: shipping.shippingTotal,
        total: total.toFixed(2),
        freeShippingApplied: shipping.freeShippingApplied,
      },
    };
  }
}

