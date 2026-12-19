import {
  Injectable,
  NotFoundException,
  BadRequestException,
  InternalServerErrorException,
  ConflictException,
  UnprocessableEntityException,
  ForbiddenException,
  UnauthorizedException,
  MethodNotAllowedException,
  HttpException,
  Optional,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, EntityManager, IsNull, Brackets } from 'typeorm';
import * as crypto from 'crypto';
import { Order } from './entities/order.entity';
import { Sale } from '../sales/entities/sale.entity';
import { User } from '../users/entities/user.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderItem } from './entities/order-item.entity';
import { OrderStatus } from './enums/order-status.enum';
import { Customer } from '../customers/entities/customer.entity';
import { GuestCustomer } from './entities/guest-customer.entity';
import { DeliveryMethod } from './enums/delivery-method.enum';
import { Branch } from '../branches/entities/branch.entity';
import { OrderDelivery } from './entities/order-delivery.entity';
import { Product } from '../products/entities/product.entity';
import { ProductStatus } from '../products/enums/product-status.enum';
import { OrderStatusHistory } from './entities/order-status-history.entity';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { OrderStatusChangedEvent } from './events/order-status-changed.event';
import {
  OrderStateMachineService,
  OrderSideEffect,
} from './services/order-state-machine.service';
import { OrderCancellationCoordinatorService } from './services/order-cancellation-coordinator.service';
import { OrderEventsPublisherService } from './services/order-events-publisher.service';
import { OrderOutboxService } from './services/order-outbox.service';
import { ORDER_STATUS_CHANGED } from './constants/order-events.constants';
import { InventoryEventsPublisherService } from '../inventory/services/inventory-events-publisher.service';
import { InventoryStockEvent } from '../inventory/events/inventory-stock.event';
import { TECHNICAL_NOTIFICATION_EVENTS } from '../notifications/constants/technical-events.constant';
import { CheckoutSource } from './enums/checkout-source.enum';
import { CheckoutDto } from './dto/checkout.dto';
import { CheckoutResponseDto } from './dto/checkout-response.dto';
import { DeliveryType } from './enums/delivery-type.enum';
import { PaymentMethod } from '../payments/enums/payment-method.enum';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryStatus } from '../inventory/enums/inventory-status.enum';
import { InventoryReservation } from '../inventory/entities/inventory-reservation.entity';
import { ReservationStatus } from '../inventory/enums/reservation-status.enum';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { CartItem } from '../cart/entities/cart-item.entity';
import { MovementType } from '../inventory/enums/movement-type.enum';
import { MovementChannel } from '../inventory/enums/movement-channel.enum';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentStatus } from '../payments/enums/payment-status.enum';
import { CustomerAddress } from '../customers/entities/customer-address.entity';
import { Cart } from '../cart/entities/cart.entity';
import { CheckoutIdempotency } from './entities/checkout-idempotency.entity';
import { CheckoutIdempotencyStatus } from './enums/checkout-idempotency-status.enum';
import { CHECKOUT_CONFIG } from './config/checkout.config';
import { CartStatus } from '../cart/enums/cart-status.enum';
import { hashGuestToken } from '../../common/utils/security.util';
import { ProductVariantConfig } from '../products/entities/product-variant-config.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { LegalAcceptanceService } from '../legal/services/legal-acceptance.service';
import { FindAdminOrdersQueryDto } from './dto/find-admin-orders-query.dto';
import { syncInventoryStockAndProduct } from '../inventory/helpers/sync-inventory-stock.helper';
import { maskSensitiveText } from './utils/pii-masking.util';
import { validateAndNormalizeContactPhone } from './utils/phone-validator.util';
import { canCancelOrder } from './helpers/can-cancel-order.helper';
import { OrderErrorCode } from './enums/order-error-code.enum';
import {
  assertNoForbiddenCardFields,
  MAX_CHECKOUT_ITEM_QUANTITY,
} from './utils/checkout-payload-guard.util';
import { EcommercePaymentMethodPolicy } from '../payments/wompi/policies/ecommerce-payment-method.policy';
import { PaymentAttemptRepository } from '../payments/repositories/payment-attempt.repository';
import { WompiConfigService } from '../payments/wompi/config/wompi-config.service';
import { PaymentProvider } from '../payments/enums/payment-provider.enum';
import { PaymentAttemptStatus } from '../payments/enums/payment-attempt-status.enum';
import { PaymentAttemptDomainError } from '../payments/wompi/domain/payment-attempt-state.policy';
import { sanitizeWompiLogPayload } from '../payments/wompi/http/wompi-log-sanitizer.util';
import { WompiLinkInitiationService } from '../payments/wompi/services/wompi-link-initiation.service';
import { OrderPricingService } from './services/order-pricing.service';
import { OrderInventoryCoordinatorService } from './services/order-inventory-coordinator.service';
import { OrderStateTransitionService } from './services/order-state-transition.service';
import {
  acquireCanonicalInventoryLocks,
  sortCanonicalLockTargets,
  withDeadlockRetry,
  InventoryLockTarget,
} from '../inventory/helpers/canonical-inventory-lock.helper';
import { InventoryAvailabilityService } from '../inventory/services/inventory-availability.service';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepository: Repository<Order>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    @InjectRepository(GuestCustomer)
    private readonly guestCustomerRepository: Repository<GuestCustomer>,
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(Product)
    private readonly productRepository: Repository<Product>,
    @InjectRepository(ProductVariantConfig)
    private readonly variantConfigRepository: Repository<ProductVariantConfig>,
    @InjectRepository(CheckoutIdempotency)
    private readonly idempotencyRepository: Repository<CheckoutIdempotency>,
    @Optional()
    private readonly eventsPublisher?: OrderEventsPublisherService,
    @Optional()
    private readonly inventoryEventsPublisher?: InventoryEventsPublisherService,
    @Optional()
    private readonly stateMachine?: OrderStateMachineService,
    @Optional()
    private readonly cancellationCoordinator?: OrderCancellationCoordinatorService,
    @Optional()
    private readonly outboxService?: OrderOutboxService,
    @Optional()
    private readonly pricingService?: OrderPricingService,
    @Optional()
    private readonly inventoryCoordinator?: OrderInventoryCoordinatorService,
    @Optional()
    private readonly stateTransitionService?: OrderStateTransitionService,
    @Optional()
    private readonly inventoryAvailabilityService?: InventoryAvailabilityService,
    @Optional()
    private readonly legalAcceptanceService?: LegalAcceptanceService,
    @Optional()
    private readonly paymentMethodPolicy?: EcommercePaymentMethodPolicy,
    @Optional()
    private readonly paymentAttemptRepository?: PaymentAttemptRepository,
    @Optional()
    private readonly wompiConfigService?: WompiConfigService,
    @Optional()
    private readonly wompiLinkInitiationService?: WompiLinkInitiationService,
  ) {}

  public getPricingService(): OrderPricingService | undefined {
    return this.pricingService;
  }

  public getInventoryCoordinator():
    | OrderInventoryCoordinatorService
    | undefined {
    return this.inventoryCoordinator;
  }

  public getStateTransitionService(): OrderStateTransitionService | undefined {
    return this.stateTransitionService;
  }

  public getOutboxService(): OrderOutboxService | undefined {
    return this.outboxService;
  }

  public getStateMachine(): OrderStateMachineService {
    return this.stateMachine ?? new OrderStateMachineService();
  }

  public getCancellationCoordinator(): OrderCancellationCoordinatorService {
    return (
      this.cancellationCoordinator ?? new OrderCancellationCoordinatorService()
    );
  }

  private assertIdempotencyRecordOwnership(
    existing: CheckoutIdempotency,
    expectedCustomerId: string | null,
  ): void {
    const recordOwnerId =
      existing.customerId !== undefined
        ? existing.customerId
        : existing.response?.data?.customerId;

    if (recordOwnerId === undefined) {
      return;
    }

    if ((recordOwnerId ?? null) !== (expectedCustomerId ?? null)) {
      throw new ForbiddenException({
        success: false,
        code: 'FORBIDDEN_IDEMPOTENCY_KEY_ACCESS',
        message:
          'No está autorizado para reutilizar o consultar la operación idempotente de otro cliente',
        error: {
          code: 'FORBIDDEN_IDEMPOTENCY_KEY_ACCESS',
          message:
            'No está autorizado para reutilizar o consultar la operación idempotente de otro cliente',
        },
      });
    }
  }

  private normalizeAdminOrderStatus(
    rawStatus?: string | null,
  ): string | undefined {
    if (!rawStatus) return undefined;
    const normalized = String(rawStatus).trim().toUpperCase();
    if (normalized === 'COMPLETED') {
      return OrderStatus.DELIVERED;
    }
    return normalized;
  }

  private mapSaleStatusToUnifiedStatus(rawStatus?: string | null): string {
    const normalized = String(rawStatus || 'COMPLETED')
      .trim()
      .toUpperCase();
    if (normalized === 'COMPLETED') {
      return OrderStatus.DELIVERED;
    }
    if (normalized === 'CANCELLED' || normalized === 'VOIDED') {
      return OrderStatus.CANCELLED;
    }
    return normalized;
  }

  private normalizeUnifiedDeliveryType(
    rawDeliveryType?: string | null,
  ): 'HOME_DELIVERY' | 'STORE_PICKUP' | 'IN_STORE' | undefined {
    if (!rawDeliveryType) return undefined;
    const normalized = String(rawDeliveryType).trim().toUpperCase();
    if (normalized === DeliveryType.HOME_DELIVERY) {
      return DeliveryType.HOME_DELIVERY;
    }
    if (
      normalized === DeliveryType.STORE_PICKUP ||
      normalized === DeliveryMethod.PICKUP ||
      normalized === 'IN_PERSON_PICKUP'
    ) {
      return DeliveryType.STORE_PICKUP;
    }
    if (normalized === 'IN_STORE' || normalized === 'POS') {
      return 'IN_STORE';
    }
    return undefined;
  }

  private applyAdminEcommerceFilters(
    builder: any,
    filters: {
      requestedStatus?: string;
      requestedDeliveryType?: 'HOME_DELIVERY' | 'STORE_PICKUP' | 'IN_STORE';
      search?: string;
    },
  ): void {
    const { requestedStatus, requestedDeliveryType, search } = filters;

    if (requestedStatus) {
      builder.andWhere('order.status = :status', {
        status: requestedStatus,
      });
    }

    if (
      requestedDeliveryType === DeliveryType.HOME_DELIVERY ||
      requestedDeliveryType === DeliveryType.STORE_PICKUP
    ) {
      const deliveryMethod =
        requestedDeliveryType === DeliveryType.STORE_PICKUP
          ? DeliveryMethod.PICKUP
          : DeliveryMethod.HOME_DELIVERY;

      builder.andWhere(
        '(delivery.deliveryType = :deliveryType OR (delivery.id IS NULL AND order.deliveryMethod = :deliveryMethod))',
        {
          deliveryType: requestedDeliveryType,
          deliveryMethod,
        },
      );
    }

    if (search) {
      builder.andWhere(
        new Brackets((where) => {
          where
            .where('order.orderNumber ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('order.customerName ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('order.customerEmail ILIKE :search', {
              search: `%${search}%`,
            });
        }),
      );
    }
  }

  private applyAdminPosFilters(
    saleBuilder: any,
    filters: {
      requestedStatus?: string;
      search?: string;
    },
  ): void {
    const { requestedStatus, search } = filters;

    if (requestedStatus === OrderStatus.DELIVERED) {
      saleBuilder.andWhere('UPPER(sale.status) IN (:...posStatuses)', {
        posStatuses: ['COMPLETED', 'DELIVERED'],
      });
    } else if (requestedStatus === OrderStatus.CANCELLED) {
      saleBuilder.andWhere('UPPER(sale.status) IN (:...posStatuses)', {
        posStatuses: ['CANCELLED', 'VOIDED'],
      });
    }

    if (search) {
      saleBuilder.andWhere(
        new Brackets((where) => {
          where
            .where('sale.saleNumber ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('posCustomer.fullName ILIKE :search', {
              search: `%${search}%`,
            })
            .orWhere('posCustomer.email ILIKE :search', {
              search: `%${search}%`,
            });
        }),
      );
    }
  }

  private mapOrderToUnifiedAdminItem(
    order: Order,
    payment: Payment | undefined,
    actor?: any,
  ) {
    const items = (order.items || []).map((item) => ({
      id: item.id,
      itemType: item.kind || 'PRODUCT',
      name: item.product?.commercialName || 'Producto',
      sku: item.sku ?? null,
      quantity: Number(item.quantity || 0),
      unitPrice: Number(item.unitPrice ?? item.salePriceSnapshot ?? 0),
      subtotal: Number(item.subtotal ?? 0),
    }));

    return {
      id: order.id,
      channel: 'ECOMMERCE' as const,
      deliveryType:
        this.normalizeUnifiedDeliveryType(
          order.delivery?.deliveryType || order.deliveryMethod,
        ) ?? DeliveryType.HOME_DELIVERY,
      status: order.status,
      reference: order.orderNumber,
      orderNumber: order.orderNumber,
      customerName:
        order.customerName || order.guestCustomer?.name || 'Cliente',
      customerEmail: order.customerEmail || order.guestCustomer?.email || null,
      createdAt: order.createdAt,
      date: order.createdAt,
      total: order.totalAmount,
      items,
      canCancel: canCancelOrder(order, actor ?? { role: 'ADMIN' }),
      customerType: order.customerId ? 'REGISTERED' : 'GUEST',
      legalAcceptances: order.contactSnapshot?.legalAcceptances || [],
      paymentMethod: payment?.paymentMethod || null,
      paymentStatus: payment?.status || null,
    };
  }

  private mapSaleToUnifiedAdminItem(
    sale: Sale,
    customer: Customer | undefined,
  ) {
    const items = (sale.details || []).map((detail) => ({
      id: detail.id,
      itemType: detail.itemType,
      name: detail.itemName,
      sku: detail.sku ?? null,
      quantity: Number(detail.quantity || 0),
      unitPrice: Number(detail.unitPrice ?? 0),
      subtotal: Number(detail.subtotal ?? 0),
    }));

    const unifiedStatus = this.mapSaleStatusToUnifiedStatus(sale.status);

    return {
      id: sale.id,
      channel: 'POS' as const,
      deliveryType: 'IN_STORE',
      status: unifiedStatus,
      reference: sale.saleNumber,
      orderNumber: sale.saleNumber,
      customerName: customer?.fullName || 'Cliente de mostrador',
      customerEmail: customer?.email || null,
      createdAt: sale.createdAt,
      date: sale.createdAt,
      total: sale.totalAmount,
      items,
      canCancel: false,
      customerType: sale.customerId ? 'REGISTERED' : 'GUEST',
      legalAcceptances: [],
      paymentMethod: sale.paymentMethod || null,
      paymentStatus:
        unifiedStatus === OrderStatus.DELIVERED ? 'APPROVED' : unifiedStatus,
    };
  }

  async findAllForAdmin(query: FindAdminOrdersQueryDto, actor?: any) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const takeCombined = page * limit;

    const requestedChannel = query.channel
      ? String(query.channel).trim().toUpperCase()
      : undefined;
    const hasDeliveryTypeFilter = Boolean(query.deliveryType?.trim());
    const requestedDeliveryType = this.normalizeUnifiedDeliveryType(
      query.deliveryType,
    );
    const requestedStatus = this.normalizeAdminOrderStatus(query.status);
    const search = query.search?.trim();

    let includeEcommerce =
      !requestedChannel || requestedChannel === 'ECOMMERCE';
    let includePos = !requestedChannel || requestedChannel === 'POS';

    if (hasDeliveryTypeFilter) {
      if (!requestedDeliveryType) {
        includeEcommerce = false;
        includePos = false;
      } else if (requestedDeliveryType === 'IN_STORE') {
        includeEcommerce = false;
      } else {
        includePos = false;
      }
    }

    if (
      requestedStatus &&
      requestedStatus !== OrderStatus.DELIVERED &&
      requestedStatus !== OrderStatus.CANCELLED
    ) {
      includePos = false;
    }

    const skipSingle = (page - 1) * limit;
    const fetchLimit = includeEcommerce && includePos ? takeCombined : limit;
    const fetchSkip = includeEcommerce && includePos ? 0 : skipSingle;

    let orders: Order[] = [];
    let ecommerceTotal = 0;

    if (includeEcommerce) {
      const builder = this.orderRepository
        .createQueryBuilder('order')
        .leftJoinAndSelect('order.delivery', 'delivery')
        .leftJoinAndSelect('order.customer', 'customer')
        .leftJoinAndSelect('order.guestCustomer', 'guestCustomer')
        .leftJoinAndSelect('order.items', 'items')
        .leftJoinAndSelect('items.product', 'product')
        .orderBy('order.createdAt', 'DESC')
        .skip(fetchSkip)
        .take(fetchLimit);

      this.applyAdminEcommerceFilters(builder, {
        requestedStatus,
        requestedDeliveryType,
        search,
      });

      [orders, ecommerceTotal] = await builder.getManyAndCount();
    }

    let sales: Sale[] = [];
    let posTotal = 0;
    const saleRepo = includePos
      ? this.orderRepository.manager.getRepository(Sale)
      : null;

    if (includePos && saleRepo) {
      const saleBuilder = saleRepo
        .createQueryBuilder('sale')
        .leftJoinAndSelect('sale.details', 'details')
        .leftJoin(Customer, 'posCustomer', 'posCustomer.id = sale.customerId')
        .where('sale.deletedAt IS NULL')
        .orderBy('sale.createdAt', 'DESC')
        .skip(fetchSkip)
        .take(fetchLimit);

      this.applyAdminPosFilters(saleBuilder, { requestedStatus, search });

      [sales, posTotal] = await saleBuilder.getManyAndCount();
    }

    const payments = orders.length
      ? await this.orderRepository.manager
          .getRepository(Payment)
          .find({ where: { orderId: In(orders.map((order) => order.id)) } })
      : [];
    const paymentByOrder = new Map(
      payments.map((payment) => [payment.orderId, payment]),
    );

    const posCustomerIds = Array.from(
      new Set(
        sales
          .map((sale) => sale.customerId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const posCustomers = posCustomerIds.length
      ? await this.customerRepository.find({
          where: { id: In(posCustomerIds) },
          withDeleted: true,
        })
      : [];
    const posCustomerById = new Map(
      posCustomers.map((customer) => [customer.id, customer]),
    );

    const ecommerceItems = orders.map((order) =>
      this.mapOrderToUnifiedAdminItem(
        order,
        paymentByOrder.get(order.id),
        actor,
      ),
    );
    const posItems = sales.map((sale) =>
      this.mapSaleToUnifiedAdminItem(
        sale,
        sale.customerId ? posCustomerById.get(sale.customerId) : undefined,
      ),
    );

    const combinedItems = [...ecommerceItems, ...posItems].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

    const paginatedItems =
      includeEcommerce && includePos
        ? combinedItems.slice(skipSingle, skipSingle + limit)
        : combinedItems;

    const total = ecommerceTotal + posTotal;

    const ecommerceStatusRows = includeEcommerce
      ? await (() => {
          const statusBuilder = this.orderRepository
            .createQueryBuilder('order')
            .leftJoin('order.delivery', 'delivery')
            .select('order.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .groupBy('order.status');

          this.applyAdminEcommerceFilters(statusBuilder, {
            requestedStatus,
            requestedDeliveryType,
            search,
          });

          return statusBuilder.getRawMany<{
            status: OrderStatus;
            count: string;
          }>();
        })()
      : [];

    const posStatusRows =
      includePos && saleRepo
        ? await (() => {
            const posStatusBuilder = saleRepo
              .createQueryBuilder('sale')
              .leftJoin(
                Customer,
                'posCustomer',
                'posCustomer.id = sale.customerId',
              )
              .where('sale.deletedAt IS NULL')
              .select('UPPER(sale.status)', 'status')
              .addSelect('COUNT(*)', 'count')
              .groupBy('UPPER(sale.status)');

            this.applyAdminPosFilters(posStatusBuilder, {
              requestedStatus,
              search,
            });

            return posStatusBuilder.getRawMany<{
              status: string;
              count: string;
            }>();
          })()
        : [];

    const unifiedStatusCounts: Record<OrderStatus, number> = {
      [OrderStatus.NEW]: 0,
      [OrderStatus.PENDING]: 0,
      [OrderStatus.ON_ROUTE]: 0,
      [OrderStatus.READY_FOR_PICKUP]: 0,
      [OrderStatus.DELIVERED]: 0,
      [OrderStatus.CANCELLED]: 0,
    };

    for (const row of ecommerceStatusRows) {
      if (row.status in unifiedStatusCounts) {
        unifiedStatusCounts[row.status] += Number(row.count || 0);
      }
    }

    for (const row of posStatusRows) {
      const mappedStatus = this.mapSaleStatusToUnifiedStatus(row.status);
      if (mappedStatus in unifiedStatusCounts) {
        unifiedStatusCounts[mappedStatus as OrderStatus] += Number(
          row.count || 0,
        );
      }
    }

    return {
      success: true,
      data: {
        items: paginatedItems,
        summary: {
          newOrders: unifiedStatusCounts[OrderStatus.NEW],
          inProcess:
            unifiedStatusCounts[OrderStatus.PENDING] +
            unifiedStatusCounts[OrderStatus.READY_FOR_PICKUP],
          onRoute: unifiedStatusCounts[OrderStatus.ON_ROUTE],
          delivered: unifiedStatusCounts[OrderStatus.DELIVERED],
          cancelled: unifiedStatusCounts[OrderStatus.CANCELLED],
          totalSales: total,
          ecommerceCount: ecommerceTotal,
          posCount: posTotal,
          statusCounts: unifiedStatusCounts,
        },
        meta: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    };
  }

  private isValidUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }

  async findOneForAdmin(orderIdentifier: string, actor?: any) {
    const identifier = orderIdentifier.trim();

    const where = this.isValidUuid(identifier)
      ? [{ orderNumber: identifier }, { id: identifier }]
      : [{ orderNumber: identifier }];

    const order = await this.orderRepository.findOne({
      where,
      relations: [
        'items',
        'items.product',
        'items.product.images',
        'delivery',
        'delivery.branch',
        'customer',
        'guestCustomer',
        'statusHistory',
      ],
    });

    if (!order) {
      const saleRepo = this.orderRepository.manager?.getRepository(Sale);
      const saleWhere = this.isValidUuid(identifier)
        ? [{ saleNumber: identifier }, { id: identifier }]
        : [{ saleNumber: identifier }];

      const sale =
        saleRepo && typeof saleRepo.findOne === 'function'
          ? await saleRepo.findOne({
              where: saleWhere,
              relations: ['details', 'payments'],
            })
          : null;

      if (!sale) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'El pedido solicitado no existe',
        });
      }

      const posCustomer = sale.customerId
        ? await this.customerRepository.findOne({
            where: { id: sale.customerId },
            withDeleted: true,
          })
        : null;

      const branchRepo = this.orderRepository.manager?.getRepository(Branch);
      const posBranch =
        sale.branchId && branchRepo && typeof branchRepo.findOne === 'function'
          ? await branchRepo.findOne({ where: { id: sale.branchId } })
          : null;

      const userRepo = this.orderRepository.manager?.getRepository(User);
      const cashier =
        sale.createdById && userRepo && typeof userRepo.findOne === 'function'
          ? await userRepo.findOne({
              where: { id: sale.createdById },
              withDeleted: true,
            })
          : null;

      const unifiedItem = this.mapSaleToUnifiedAdminItem(
        sale,
        posCustomer ?? undefined,
      );

      return {
        success: true,
        data: {
          ...unifiedItem,
          saleNumber: sale.saleNumber,
          subtotal:
            Number(
              (sale.details || [])
                .reduce((sum, d) => sum + Number(d.subtotal || 0), 0)
                .toFixed(2),
            ) || Number(sale.totalAmount || 0),
          discountAmount: sale.discountAmount,
          discountPercentage: sale.discountPercentage,
          taxAmount: 0,
          totalAmount: sale.totalAmount,
          dteType: sale.dteType ?? null,
          branch: posBranch
            ? {
                id: posBranch.id,
                name: posBranch.name,
                code: posBranch.code,
              }
            : null,
          cashier: cashier
            ? {
                id: cashier.id,
                username: cashier.username,
                firstName: cashier.firstName,
                lastName: cashier.lastName,
              }
            : null,
          buyer: {
            fullName: posCustomer?.fullName || 'Cliente de mostrador',
            email: posCustomer?.email || null,
            phone: posCustomer?.phone || null,
            dui: posCustomer?.dui || null,
            registeredAt: posCustomer?.createdAt || null,
          },
          payment: {
            method: sale.paymentMethod || null,
            status: unifiedItem.paymentStatus,
            amount: sale.totalAmount,
            payments: (sale.payments || []).map((p) => ({
              id: p.id,
              paymentMethod: p.paymentMethod,
              amount: p.amount,
              authorizationCode: (p as any).authorizationCode ?? null,
              createdAt: p.createdAt,
            })),
          },
          details: sale.details || [],
          statusHistory: [],
        },
      };
    }

    const payment = await this.orderRepository.manager
      .getRepository(Payment)
      .findOne({ where: { orderId: order.id } });
    let legalAcceptances = order.contactSnapshot?.legalAcceptances || [];
    if (
      this.legalAcceptanceService &&
      typeof this.legalAcceptanceService.getOrderLegalAcceptanceDetails ===
        'function'
    ) {
      legalAcceptances =
        await this.legalAcceptanceService.getOrderLegalAcceptanceDetails(
          order.id,
          order.contactSnapshot?.legalAcceptances,
        );
    }

    const safeOrder = { ...order } as any;
    delete safeOrder.customer;
    delete safeOrder.guestCustomer;
    delete safeOrder.guestOrderAccessTokenHash;
    safeOrder.statusHistory = (order.statusHistory || []).map((history) => ({
      id: history.id,
      statusBefore: history.statusBefore,
      statusAfter: history.statusAfter,
      changedById: history.changedById ?? null,
      changedAt: history.changedAt,
      notes: history.notes ?? null,
      correlationId: history.correlationId ?? null,
    }));

    return {
      success: true,
      data: {
        ...safeOrder,
        deliveryType:
          this.normalizeUnifiedDeliveryType(
            order.delivery?.deliveryType || order.deliveryMethod,
          ) ?? DeliveryType.HOME_DELIVERY,
        canCancel: canCancelOrder(order, actor ?? { role: 'ADMIN' }),
        customerType: order.customerId ? 'REGISTERED' : 'GUEST',
        legalAcceptances,
        buyer: {
          fullName:
            order.customerName || order.guestCustomer?.name || 'Cliente',
          email: order.customerEmail || order.guestCustomer?.email || null,
          phone: order.customerPhone || order.guestCustomer?.phone || null,
          dui: order.contactSnapshot?.dui || null,
          registeredAt: order.customer?.createdAt || null,
        },
        payment: payment
          ? {
              method: payment.paymentMethod,
              status: payment.status,
              amount: payment.amount,
              cardLastFour: payment.cardLastFour || null,
              cardBrand: payment.cardBrand || null,
            }
          : null,
      },
    };
  }

  async create(
    createOrderDto: CreateOrderDto,
    authenticatedUserId?: string,
  ): Promise<Order> {
    const {
      items,
      customerId,
      guestCustomer,
      customerEmail,
      customerName,
      customerPhone,
      deliveryMethod,
      branchId,
      delivery,
    } = createOrderDto;

    // Validación de identidad: prevenir suplantación de customerId (IDOR)
    if (authenticatedUserId) {
      if (customerId && customerId !== authenticatedUserId) {
        throw new ForbiddenException({
          code: 'FORBIDDEN_CUSTOMER_MISMATCH',
          message:
            'No está autorizado para crear pedidos asociados a otro cliente',
        });
      }
    } else {
      if (customerId) {
        throw new UnauthorizedException({
          code: 'GUEST_CUSTOMER_ID_NOT_ALLOWED',
          message:
            'No se permite especificar customerId en compras sin autenticar',
        });
      }
    }

    // Generar un orderNumber público único (8 caracteres alfanuméricos)
    const orderNumber = await this.generateUniqueOrderNumber();

    // El estado inicial se fuerza estrictamente a NEW
    const order = this.orderRepository.create({
      status: OrderStatus.NEW,
      orderNumber,
      subtotal: '0.00',
      discountTotal: '0.00',
      deliveryCost: '0.00',
      totalAmount: '0.00',
    });

    // Manejar cliente autenticado vs cliente invitado con snapshot del comprador
    const effectiveCustomerId = authenticatedUserId || customerId;
    if (effectiveCustomerId) {
      const user = await this.customerRepository.findOne({
        where: { id: effectiveCustomerId },
      });
      if (!user) {
        throw new NotFoundException(
          `Customer with ID ${effectiveCustomerId} not found`,
        );
      }
      order.customerId = user.id;
      order.customer = user;
      order.guestCustomerId = null;
      order.guestCustomer = null;

      // Snapshot del comprador para inmutabilidad histórica
      order.customerEmail = customerEmail || user.email;
      order.customerName = customerName || user.fullName;
      order.customerPhone = customerPhone || user.phone || null;
    } else if (guestCustomer?.email || customerEmail) {
      const email = (guestCustomer?.email || customerEmail)!
        .trim()
        .toLowerCase();
      order.customerId = null;
      order.customer = null;

      let guest = await this.guestCustomerRepository.findOne({
        where: { email },
      });
      if (!guest) {
        guest = this.guestCustomerRepository.create({
          email,
          name: guestCustomer?.name || customerName,
          phone: guestCustomer?.phone || customerPhone,
        });
        guest = await this.guestCustomerRepository.save(guest);
      }

      order.guestCustomer = guest;
      order.guestCustomerId = guest.id;

      // Snapshot del comprador para inmutabilidad histórica
      order.customerEmail = email;
      order.customerName =
        guestCustomer?.name || customerName || guest.name || null;
      order.customerPhone =
        guestCustomer?.phone || customerPhone || guest.phone || null;
    } else {
      throw new BadRequestException(
        'Must provide either an authenticated customerId or guest customer details (email)',
      );
    }

    // Manejar validación y snapshot del método de entrega (DeliveryMethod y Branch)
    const selectedMethod = deliveryMethod || DeliveryMethod.HOME_DELIVERY;
    order.deliveryMethod = selectedMethod;

    const selectedBranchId = branchId || delivery?.branchId;

    if (selectedMethod === DeliveryMethod.PICKUP) {
      if (!selectedBranchId) {
        throw new BadRequestException(
          'Branch ID is required for pickup delivery method',
        );
      }
      if (
        delivery?.department ||
        delivery?.district ||
        delivery?.city ||
        delivery?.addressLine
      ) {
        throw new BadRequestException(
          'Shipping address fields (department, district, city, addressLine) are not allowed for pickup delivery method',
        );
      }

      const branch = await this.branchRepository.findOne({
        where: { id: selectedBranchId },
      });
      if (!branch) {
        throw new NotFoundException(
          `Branch with ID ${selectedBranchId} not found`,
        );
      }
      if (!branch.isActive) {
        throw new BadRequestException('The selected branch is not active');
      }
      if (!branch.allowsPickup) {
        throw new BadRequestException(
          'The selected branch does not allow pickup',
        );
      }

      order.delivery = this.orderRepository.manager.create(OrderDelivery, {
        trackingNumber: delivery?.trackingNumber || undefined,
        estimatedDeliveryDate: delivery?.estimatedDeliveryDate
          ? new Date(delivery.estimatedDeliveryDate)
          : undefined,
        branch,
        branchId: branch.id,
        branchName: branch.name,
        branchAddress: branch.address || null,
        branchPhone: branch.phone || null,
        department: null,
        district: null,
        city: null,
        addressLine: null,
      });
    } else {
      // Validar detalles de despacho y dirección para entrega a domicilio
      if (!delivery) {
        throw new BadRequestException(
          'Delivery details are required for home delivery method',
        );
      }
      if (selectedBranchId) {
        throw new BadRequestException(
          'Branch ID is not allowed for home delivery method',
        );
      }
      if (
        !delivery.department ||
        !delivery.district ||
        !delivery.city ||
        !delivery.addressLine
      ) {
        throw new BadRequestException(
          'Complete shipping address (department, district, city, addressLine) is required for home delivery',
        );
      }

      order.delivery = this.orderRepository.manager.create(OrderDelivery, {
        trackingNumber: delivery.trackingNumber || undefined,
        estimatedDeliveryDate: delivery.estimatedDeliveryDate
          ? new Date(delivery.estimatedDeliveryDate)
          : undefined,
        department: delivery.department || undefined,
        district: delivery.district || undefined,
        city: delivery.city || undefined,
        addressLine: delivery.addressLine || undefined,
        branch: null,
        branchId: null,
        branchName: null,
        branchAddress: null,
        branchPhone: null,
      });
    }

    // Mapear ítems del DTO a entidades OrderItem (Optimizado N+1 via Batch Lookup In)
    if (items && items.length) {
      order.items = [];
      const productIds = items.map((i) => i.productId);
      const products = await this.productRepository.findBy({
        id: In(productIds),
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      for (const itemDto of items) {
        const product = productMap.get(itemDto.productId);
        if (!product) {
          throw new NotFoundException(
            `Product with ID ${itemDto.productId} not found`,
          );
        }

        // Snapshot del precio de venta base y del descuento
        const salePriceSnapshot = Number(product.salePrice);
        const discountSnapshot = Number(product.discount || 0);

        // Calcular precio unitario (precio efectivo)
        const discountAmount = salePriceSnapshot * (discountSnapshot / 100);
        const calculatedEffectivePrice = Number(
          (salePriceSnapshot - discountAmount).toFixed(2),
        );

        const unitPrice = calculatedEffectivePrice;
        const subtotal = Number((unitPrice * itemDto.quantity).toFixed(2));

        // Congelar costo de la variante en el momento de crear la orden.
        const costCandidates = product.inventoryId
          ? await this.orderRepository.manager.find(InventoryDetail, {
              where: { inventoryId: product.inventoryId },
            })
          : [];
        const matchingCosts = itemDto.sku
          ? costCandidates.filter((detail) => detail.sku === itemDto.sku)
          : costCandidates;
        if (
          matchingCosts.length !== 1 ||
          !Number.isFinite(Number(matchingCosts[0].unitCost)) ||
          Number(matchingCosts[0].unitCost) < 0
        ) {
          throw new UnprocessableEntityException(
            `Costo histórico de inventario no verificable para el producto ${product.id}`,
          );
        }
        const unitCostSnapshot = Number(matchingCosts[0].unitCost);

        const orderItem = this.orderRepository.manager.create(OrderItem, {
          product,
          quantity: itemDto.quantity,
          unitPrice,
          unitCostSnapshot,
          salePriceSnapshot,
          discountSnapshot,
          subtotal,
          size: itemDto.size || null,
          color: itemDto.color || null,
          sku: itemDto.sku || null,
        });
        order.items.push(orderItem);
      }
    }

    // Calcular totales de la orden
    const calculatedSubtotal = order.items
      ? order.items.reduce((sum, item) => sum + item.subtotal, 0)
      : 0;
    const calculatedDiscountTotal = order.items
      ? order.items.reduce((sum, item) => {
          const basePrice = item.salePriceSnapshot * item.quantity;
          return sum + (basePrice - item.subtotal);
        }, 0)
      : 0;
    // Costo de envío derivado exclusivamente de las políticas internas del backend
    let selectedDeliveryCost = 0;
    if (selectedMethod === DeliveryMethod.HOME_DELIVERY) {
      selectedDeliveryCost =
        calculatedSubtotal >= CHECKOUT_CONFIG.FREE_SHIPPING_THRESHOLD
          ? 0
          : CHECKOUT_CONFIG.STANDARD_SHIPPING_FEE;
    }

    const calculatedTotalAmount = calculatedSubtotal + selectedDeliveryCost;

    order.subtotal = calculatedSubtotal.toFixed(2);
    order.discountTotal = calculatedDiscountTotal.toFixed(2);
    order.deliveryCost = selectedDeliveryCost.toFixed(2);
    order.totalAmount = calculatedTotalAmount.toFixed(2);

    // Crear el historial de estado inicial (null -> estado actual)
    const initialHistory = this.orderRepository.manager.create(
      OrderStatusHistory,
      {
        statusBefore: null,
        statusAfter: order.status,
        notes: 'Creación inicial de la orden',
        // El estado inicial lo genera el sistema. changedById referencia a un
        // usuario administrativo del ERP, no al Customer del e-commerce.
        changedById: null,
      },
    );
    order.statusHistory = [initialHistory];

    // TypeORM guardará en cascada las entidades relacionadas (items, delivery, etc.)
    const savedOrder = await this.orderRepository.save(order);

    const domainEvent = new OrderStatusChangedEvent({
      orderId: savedOrder.id,
      orderNumber: savedOrder.orderNumber,
      customerId: savedOrder.customerId ?? null,
      previousStatus: OrderStatus.NEW,
      newStatus: savedOrder.status || OrderStatus.NEW,
      changedById: null,
    });

    if (this.outboxService) {
      await this.outboxService.enqueue(this.orderRepository.manager, {
        aggregateId: savedOrder.id,
        eventType: ORDER_STATUS_CHANGED,
        correlationId: domainEvent.correlationId,
        payload: {
          eventId: domainEvent.eventId,
          correlationId: domainEvent.correlationId,
          orderId: savedOrder.id,
          orderNumber: savedOrder.orderNumber,
          customerId: savedOrder.customerId ?? null,
          previousStatus: OrderStatus.NEW,
          newStatus: savedOrder.status || OrderStatus.NEW,
          changedById: null,
          changedAt: domainEvent.changedAt,
        },
      });
      this.outboxService.processPendingEvents().catch(() => {});
    }

    this.eventsPublisher?.publishOrderStatusChanged(domainEvent);

    return savedOrder;
  }

  /**
   * Generar un orderNumber alfanumérico de 8 caracteres y garantizar su unicidad.
   * Reintenta hasta 5 veces antes de lanzar un error.
   */
  /**
   * Checkout autoritativo: valida, calcula precios, crea orden y pago en una transacción.
   */
  async checkout(
    checkoutDto: CheckoutDto,
    userId?: string,
    idempotencyKey?: string,
    xCartToken?: string,
    clientIp?: string,
    userAgent?: string,
  ): Promise<any> {
    assertNoForbiddenCardFields(checkoutDto);

    if (
      checkoutDto.source !== CheckoutSource.CART &&
      checkoutDto.source !== CheckoutSource.BUY_NOW
    ) {
      throw new BadRequestException({
        success: false,
        code: OrderErrorCode.VALIDATION_ERROR,
        message: 'El origen del checkout debe ser CART o BUY_NOW',
      });
    }

    if (checkoutDto.paymentMethod === PaymentMethod.CARD) {
      throw new BadRequestException({
        success: false,
        code: OrderErrorCode.HISTORICAL_PAYMENT_METHOD_DEPRECATED,
        message:
          'El método de pago CARD es histórico de solo lectura y está deshabilitado permanentemente para nuevas compras en Ecommerce.',
      });
    }

    if (checkoutDto.source === CheckoutSource.BUY_NOW) {
      for (const item of checkoutDto.items || []) {
        if (
          !Number.isInteger(item.quantity) ||
          item.quantity < 1 ||
          item.quantity > MAX_CHECKOUT_ITEM_QUANTITY
        ) {
          throw new BadRequestException({
            success: false,
            code: OrderErrorCode.VALIDATION_ERROR,
            message: `La cantidad debe ser un entero entre 1 y ${MAX_CHECKOUT_ITEM_QUANTITY}`,
          });
        }
      }
    }

    // BE-03 & BE-04: Controles de aceptación legal en checkout
    if (this.legalAcceptanceService) {
      if (userId) {
        await this.legalAcceptanceService.assertCustomerCanCheckout(userId);
      } else {
        await this.legalAcceptanceService.validateAcceptances(
          checkoutDto.legalAcceptances,
        );
      }
    }
    // 0. Exigir obligatoriamente la clave de idempotencia (BE-FIX-ORD-07)
    if (
      !idempotencyKey ||
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.trim() === ''
    ) {
      throw new BadRequestException({
        success: false,
        code: 'MISSING_IDEMPOTENCY_KEY',
        message: 'El header Idempotency-Key es requerido',
        error: {
          code: 'MISSING_IDEMPOTENCY_KEY',
          message: 'El header Idempotency-Key es requerido',
        },
      });
    }

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(idempotencyKey.trim())) {
      throw new BadRequestException({
        success: false,
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'El header Idempotency-Key debe ser un UUID v4 válido',
        error: {
          code: 'INVALID_IDEMPOTENCY_KEY',
          message: 'El header Idempotency-Key debe ser un UUID v4 válido',
        },
      });
    }

    const normalizedIdempotencyKey = idempotencyKey.trim();

    const { source, items, contact, delivery, paymentMethod, saveAddress } =
      checkoutDto;

    // 1. Validar método de pago según política Ecommerce y modalidad de entrega
    if (this.paymentMethodPolicy) {
      this.paymentMethodPolicy.assertAllowedForNewCheckout(
        paymentMethod,
        delivery.deliveryType,
      );
    } else if (
      paymentMethod === PaymentMethod.PAY_AT_STORE &&
      delivery.deliveryType === DeliveryType.HOME_DELIVERY
    ) {
      throw new BadRequestException({
        message: 'Combinación de método de pago y tipo de entrega no permitida',
        code: 'INVALID_PAYMENT_COMBINATION',
      });
    } else if (
      paymentMethod !== PaymentMethod.WOMPI &&
      paymentMethod !== PaymentMethod.PAY_AT_STORE
    ) {
      throw new BadRequestException({
        message: `El método de pago '${String(paymentMethod)}' no está soportado para nuevas compras en Ecommerce.`,
        code: 'UNSUPPORTED_ECOMMERCE_PAYMENT_METHOD',
      });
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
        sum += parseInt(cleanDui[i]) * (9 - i);
      }
      const rem = sum % 10;
      const validator = rem === 0 ? 0 : 10 - rem;
      if (validator !== parseInt(cleanDui[8])) {
        throw new BadRequestException(
          'El DUI ingresado no es válido (dígito verificador incorrecto).',
        );
      }
    }

    // 3. Resolución de Comprador
    let customerId: string | null = null;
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
      customerId = user.id;
    }

    // 4. Mapear DeliveryType (DTO) a DeliveryMethod (entidad) y validar territorialidad/sucursales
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
      } = require('../../common/utils/address.util');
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

    // 5. Validación e inicio de adquisición de Idempotencia
    const requestHash = this.generateRequestHash(
      checkoutDto,
      customerId || userId,
    );

    // Limpiar únicamente registros PROCESSING huérfanos expirados sin orden creada,
    // preservando siempre la identidad financiera de órdenes/intentos existentes.
    await this.idempotencyRepository
      .createQueryBuilder()
      .delete()
      .where(
        'key = :key AND status = :processingStatus AND orderId IS NULL AND expiresAt <= :now',
        {
          key: normalizedIdempotencyKey,
          processingStatus: CheckoutIdempotencyStatus.PROCESSING,
          now: new Date(),
        },
      )
      .execute();

    const existing = await this.idempotencyRepository.findOne({
      where: { key: normalizedIdempotencyKey },
    });

    if (existing) {
      this.assertIdempotencyRecordOwnership(
        existing,
        customerId ?? userId ?? null,
      );
      if (existing.requestHash !== requestHash) {
        this.logCheckoutIdempotencyEvent(
          'checkout_idempotency_conflict',
          {
            idempotencyKey: normalizedIdempotencyKey,
            orderId: existing.orderId ?? null,
            code: OrderErrorCode.IDEMPOTENCY_KEY_REUSED,
          },
          [xCartToken],
        );
        throw new ConflictException({
          success: false,
          code: OrderErrorCode.IDEMPOTENCY_KEY_REUSED,
          message:
            'La Idempotency-Key especificada ya fue utilizada con un payload diferente',
          error: {
            code: OrderErrorCode.IDEMPOTENCY_KEY_REUSED,
            message:
              'La Idempotency-Key especificada ya fue utilizada con un payload diferente',
          },
        });
      }
      if (existing.status === CheckoutIdempotencyStatus.PROCESSING) {
        this.logCheckoutIdempotencyEvent(
          'checkout_idempotency_processing',
          {
            idempotencyKey: normalizedIdempotencyKey,
            orderId: existing.orderId ?? null,
          },
          [xCartToken],
        );
        throw new ConflictException({
          success: false,
          code: OrderErrorCode.CHECKOUT_ALREADY_PROCESSING,
          message:
            'El checkout asociado a esta solicitud todavía está siendo procesado',
          error: {
            code: OrderErrorCode.CHECKOUT_ALREADY_PROCESSING,
            message:
              'El checkout asociado a esta solicitud todavía está siendo procesado',
          },
        });
      }
      if (existing.status === CheckoutIdempotencyStatus.COMPLETED) {
        return this.resolveIdempotentCheckoutReplay(existing, xCartToken);
      }
    }

    let createdOrder: Order | undefined;
    let checkoutCorrelationId: string | null = null;
    const updatedInventories: { inventory: Inventory; productId: string }[] =
      [];

    try {
      const result = await withDeadlockRetry(() =>
        this.orderRepository.manager.transaction(async (tx) => {
          //Insertar atómicamente la key en estado PROCESSING dentro de la transacción
          if (idempotencyKey) {
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h TTL
            let cartId: string | null = null;
            if (source === CheckoutSource.CART) {
              let cart = userId
                ? await tx.findOne(Cart, {
                    where: {
                      customerId: userId,
                      status: CartStatus.ACTIVE,
                      deletedAt: IsNull(),
                    },
                  })
                : null;

              if (!cart && xCartToken?.trim()) {
                cart = await tx.findOne(Cart, {
                  where: {
                    guestTokenHash: hashGuestToken(xCartToken.trim()),
                    status: CartStatus.ACTIVE,
                    deletedAt: IsNull(),
                  },
                });
              }
              if (cart) {
                cartId = String(cart.id);
              }
            }

            await tx
              .createQueryBuilder()
              .insert()
              .into(CheckoutIdempotency)
              .values({
                key: normalizedIdempotencyKey,
                requestHash,
                source,
                cartId,
                customerId,
                cartSnapshot: (checkoutDto.items || []) as any,
                status: CheckoutIdempotencyStatus.PROCESSING,
                expiresAt,
              })
              .execute();
          }

          // Resolver ítems reales basados en el origen (source)
          let itemsToProcess: {
            productId?: string;
            variantId: string;
            quantity: number;
            size?: string;
            color?: string;
            sku?: string;
            referencePrice?: number;
          }[] = [];
          let userCart: Cart | null = null;

          if (source === CheckoutSource.BUY_NOW) {
            if (!items || items.length === 0) {
              throw new BadRequestException(
                'Los ítems son obligatorios cuando source es BUY_NOW',
              );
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
              userCart = await tx.findOne(Cart, {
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
              userCart = await tx.findOne(Cart, {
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

            if (!userCart && !userId && !xCartToken?.trim()) {
              throw new BadRequestException({
                code: 'CART_TOKEN_INVALID',
                message:
                  'El token del carrito es requerido para completar el checkout como invitado',
              });
            }

            if (!userCart) {
              throw new NotFoundException({
                code: 'CART_TOKEN_INVALID',
                message: 'El token del carrito no es válido',
              });
            }

            if (
              userCart.expiresAt &&
              userCart.expiresAt.getTime() < Date.now()
            ) {
              throw new BadRequestException({
                code: 'CART_TOKEN_INVALID',
                message: 'El token del carrito no es válido',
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
              const dtoItem = items?.find(
                (di) => di.variantId === item.variantId,
              );
              const detail = item.variantConfig?.inventoryDetail;
              // El carrito no persiste un snapshot del precio efectivo. Si el
              // cliente no envía priceAtAdded, Backend recalcula el precio
              // vigente sin provocar un falso PRICE_CHANGED por descuentos.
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

          // Calcular plazo de pago / TTL de reserva según método usando reloj UTC de BD unificado
          const checkoutUtcNow = await this.resolveTransactionUtcNow(tx);
          const isWompiCheckout = paymentMethod === PaymentMethod.WOMPI;
          const wompiReservationTtlMinutes =
            this.wompiConfigService?.getTimings().reservationTtlMinutes ?? 15;
          const reservationExpiresAt = isWompiCheckout
            ? new Date(
                checkoutUtcNow.getTime() +
                  wompiReservationTtlMinutes * 60 * 1000,
              )
            : new Date(checkoutUtcNow.getTime() + 3 * 24 * 60 * 60 * 1000);
          const paymentDeadline =
            paymentMethod === PaymentMethod.PAY_AT_STORE
              ? reservationExpiresAt
              : null;

          // Validación y resolución estricta de la sucursal dentro de la transacción final
          let pickupBranch: Branch | null = null;
          if (deliveryMethod === DeliveryMethod.PICKUP) {
            if (!delivery?.branchId) {
              throw new BadRequestException({
                code: 'BRANCH_REQUIRED_FOR_PICKUP',
                message: 'branchId es obligatorio para retiro en tienda',
              });
            }

            pickupBranch = await tx.findOne(Branch, {
              where: { id: delivery.branchId },
              // Serializar la confirmación de retiro con PATCH admin/branches/:id.
              // La sucursal no puede deshabilitarse entre esta comprobación y COMMIT.
              lock: { mode: 'pessimistic_write' },
            });

            if (!pickupBranch) {
              throw new NotFoundException({
                code: 'BRANCH_NOT_FOUND',
                message: `Sucursal con ID ${delivery.branchId} no encontrada`,
              });
            }

            if (!pickupBranch.isActive) {
              throw new ConflictException({
                code: 'BRANCH_NOT_AVAILABLE_FOR_PICKUP',
                message:
                  'La sucursal seleccionada no está activa o fue deshabilitada',
              });
            }

            if (!pickupBranch.allowsPickup) {
              throw new ConflictException({
                code: 'BRANCH_NOT_AVAILABLE_FOR_PICKUP',
                message: 'La sucursal seleccionada no permite retiro en tienda',
              });
            }
          }

          const pickupSchedule =
            'Lunes a Viernes 08:00 - 17:00, Sábados 08:00 - 12:00';
          const pickupSnapshot = pickupBranch
            ? {
                branchId: pickupBranch.id,
                branchCode: pickupBranch.code,
                branchName: pickupBranch.name,
                branchAddress: pickupBranch.address || null,
                branchPhone: pickupBranch.phone || null,
                pickupSchedule,
              }
            : null;

          // Crear objeto Order principal
          const orderNumber = await this.generateUniqueOrderNumber(1, tx);
          const order = tx.create(Order, {
            orderNumber,
            status: OrderStatus.NEW,
            deliveryMethod,
            subtotal: '0.00',
            discountTotal: '0.00',
            deliveryCost: '0.00',
            totalAmount: '0.00',
            paymentDeadline,
            channel: 'ONLINE',
            contactSnapshot: {
              webCheckout: true,
              fullName: contact.fullName,
              email: emailNormal,
              phone: phoneNormalized,
              dui: contact.dui || null,
              legalAcceptances: checkoutDto.legalAcceptances || [],
              ...(pickupSnapshot ? { pickupSnapshot } : {}),
            },
          });

          let rawGuestAccessToken: string | null = null;

          // Vincular comprador según resolución
          if (customerId) {
            order.customerId = customerId;
            order.guestOrderAccessTokenHash = null;
            const userObj = await tx.findOne(Customer, {
              where: { id: customerId },
              withDeleted: true,
              lock: { mode: 'pessimistic_write' },
            });
            if (
              userObj &&
              (userObj.isActive === false || Boolean(userObj.deletedAt))
            ) {
              throw new UnauthorizedException({
                code: 'ACCOUNT_DISABLED',
                message:
                  'La cuenta del cliente se encuentra desactivada o eliminada.',
              });
            }
            order.customer = userObj!;
          } else {
            // Generar token de acceso seguro para la orden de invitado (Requerimientos 1 y 2)
            rawGuestAccessToken = crypto.randomBytes(32).toString('hex');
            order.guestOrderAccessTokenHash = crypto
              .createHash('sha256')
              .update(rawGuestAccessToken)
              .digest('hex');

            // Crear/usar GuestCustomer
            let guest = await tx.findOne(GuestCustomer, {
              where: { email: emailNormal },
            });
            if (!guest) {
              guest = tx.create(GuestCustomer, {
                email: emailNormal,
                name: contact.fullName,
                phone: phoneNormalized,
              });
              const saved = await tx.save(GuestCustomer, guest);
              if (saved) {
                guest = saved;
              }
            } else {
              guest.phone = phoneNormalized;
              if (contact.fullName) {
                guest.name = contact.fullName;
              }
            }
            order.guestCustomer = guest;
            order.guestCustomerId = guest?.id || null;
          }

          order.customerEmail = emailNormal;
          order.customerName = contact.fullName;
          order.customerPhone = phoneNormalized;

          // D. Procesar, validar y recalcular precios, stock e inmutabilidad en tiempo real
          order.items = [];
          const priceChangedDetails: any[] = [];
          let totalSubtotal = 0;
          let totalDiscount = 0;
          let totalEffective = 0;
          let hasPriceChanged = false;

          const loadedItemsData: {
            product: Product;
            inventory: Inventory;
            inventoryDetail: InventoryDetail;
            itemDto: (typeof itemsToProcess)[0];
            salePrice: number;
            effectivePrice: number;
            discountSnapshot: number;
            subtotal: number;
          }[] = [];

          const stockInsufficientDetails: {
            variantId: string;
            sku?: string;
            productName?: string;
            size?: string;
            color?: string;
            requestedQuantity: number;
            availableStock: number;
            physicalStock?: number;
            reservedStock?: number;
          }[] = [];

          const resolvedVariantEntries: {
            itemDto: (typeof itemsToProcess)[0];
            variant: ProductVariantConfig;
            product: Product;
            inventoryId: string;
            inventoryDetailId: string;
          }[] = [];

          const lockTargets: InventoryLockTarget[] = [];

          for (const itemDto of itemsToProcess) {
            const variant = await tx.findOne(ProductVariantConfig, {
              where: { id: itemDto.variantId },
              relations: ['product', 'product.inventory', 'inventoryDetail'],
            });
            if (!variant?.product || !variant.inventoryDetail) {
              throw new NotFoundException({
                code: 'VARIANT_NOT_FOUND',
                message: `Variante con ID ${itemDto.variantId} no encontrada`,
              });
            }

            // 5.1 Verificar pertenencia de la variante al producto especificado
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

            // 5.2 Verificar pertenencia de la variante a la sucursal seleccionada antes de adquirir locks
            const selectedBranchId = delivery?.branchId;
            if (
              selectedBranchId &&
              variant.inventoryDetail.branchId &&
              variant.inventoryDetail.branchId !== selectedBranchId
            ) {
              throw new ConflictException({
                success: false,
                error: {
                  code: 'BRANCH_MISMATCH',
                  message: `La variante "${variant.inventoryDetail.sku || itemDto.variantId}" no pertenece a la sucursal seleccionada.`,
                  details: {
                    variantId: itemDto.variantId,
                    sku: variant.inventoryDetail.sku,
                    selectedBranchId,
                    variantBranchId: variant.inventoryDetail.branchId,
                  },
                },
              });
            }

            const inventoryId =
              variant.inventoryDetail.inventoryId ||
              variant.inventoryDetail.inventory?.id ||
              variant.product?.inventory?.id;
            if (!inventoryId) {
              throw new BadRequestException(
                `El producto ${product.id} no tiene inventario asignado`,
              );
            }
            const inventoryDetailId =
              variant.inventoryDetailId || variant.inventoryDetail.id;

            resolvedVariantEntries.push({
              itemDto,
              variant,
              product,
              inventoryId,
              inventoryDetailId,
            });

            lockTargets.push({
              branchId:
                variant.inventoryDetail.branchId ?? delivery?.branchId ?? null,
              inventoryId,
              inventoryDetailId,
              productVariantId: itemDto.variantId,
              productId: product.id,
              quantity: itemDto.quantity,
            });
          }

          // Adquirir bloqueos pesimistas en orden canónico determinista (branchId -> inventoryId -> detailId)
          const { inventories: lockedInventories, details: lockedDetails } =
            await acquireCanonicalInventoryLocks(tx, lockTargets);

          const reservedInTxByDetail = new Map<string, number>();

          for (const entry of resolvedVariantEntries) {
            const { itemDto, product, inventoryId, inventoryDetailId } = entry;
            const inventory = lockedInventories.get(inventoryId);
            if (!inventory) {
              throw new BadRequestException(
                `El producto ${product.id} no tiene inventario asignado`,
              );
            }

            const inventoryDetail = lockedDetails.get(inventoryDetailId);
            if (!inventoryDetail) {
              throw new BadRequestException({
                code: 'VARIANT_NOT_FOUND',
                message:
                  'La variante seleccionada no tiene inventario disponible',
              });
            }

            // Revalidar el stock disponible neto (físico menos reservas activas no expiradas) bajo bloqueo pesimista
            let activeReservations: InventoryReservation[] = [];
            try {
              if (typeof (tx as any).createQueryBuilder === 'function') {
                const qb = (tx as any).createQueryBuilder(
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
                        detailId: inventoryDetail.id,
                        inventoryId: inventory.id,
                        productId: product.id,
                      },
                    )
                    .andWhere('res.status = :activeStatus', {
                      activeStatus: ReservationStatus.ACTIVE,
                    })
                    .andWhere('res.expiresAt > :now', { now: checkoutUtcNow })
                    .getMany();
                } else if (typeof tx.find === 'function') {
                  activeReservations = await tx.find(InventoryReservation, {
                    where: [
                      {
                        inventoryDetailId: inventoryDetail.id,
                        status: ReservationStatus.ACTIVE,
                      },
                      {
                        inventoryId: inventory.id,
                        productId: product.id,
                        status: ReservationStatus.ACTIVE,
                      },
                    ] as any,
                  });
                }
              } else if (typeof tx.find === 'function') {
                activeReservations = await tx.find(InventoryReservation, {
                  where: [
                    {
                      inventoryDetailId: inventoryDetail.id,
                      status: ReservationStatus.ACTIVE,
                    },
                    {
                      inventoryId: inventory.id,
                      productId: product.id,
                      status: ReservationStatus.ACTIVE,
                    },
                  ] as any,
                });
              }
            } catch {
              activeReservations = [];
            }

            const reservedPreviously = activeReservations.reduce(
              (acc, r) => acc + Number(r.quantity || 0),
              0,
            );
            const reservedInCurrentTx =
              reservedInTxByDetail.get(inventoryDetail.id) ?? 0;
            const reservedForVariant = reservedPreviously + reservedInCurrentTx;

            const physicalStock = Number(inventoryDetail.stock || 0);
            const netAvailableStock = physicalStock - reservedForVariant;

            if (netAvailableStock < itemDto.quantity) {
              stockInsufficientDetails.push({
                variantId: itemDto.variantId,
                sku: inventoryDetail.sku,
                productName: product.commercialName,
                size: inventoryDetail.size ?? undefined,
                color: inventoryDetail.color ?? undefined,
                requestedQuantity: itemDto.quantity,
                availableStock: Math.max(0, netAvailableStock),
                physicalStock,
                reservedStock: reservedForVariant,
              });
            } else {
              reservedInTxByDetail.set(
                inventoryDetail.id,
                reservedInCurrentTx + itemDto.quantity,
              );
            }

            // Recálculo canónico de precios y descuentos vigentes
            const now = new Date();
            let isDiscountActive = false;
            if (product.discount && product.discount > 0) {
              const starts = product.discountStartsAt
                ? new Date(product.discountStartsAt)
                : null;
              const ends = product.discountEndsAt
                ? new Date(product.discountEndsAt)
                : null;
              const hasStarted = !starts || now >= starts;
              const hasNotEnded = !ends || now <= ends;
              if (hasStarted && hasNotEnded) {
                isDiscountActive = true;
              }
            }

            const salePrice = Number(product.salePrice);
            const discountPercentage = isDiscountActive
              ? Number(product.discount || 0)
              : 0;
            const discountAmount = salePrice * (discountPercentage / 100);
            const effectivePrice = Number(
              (salePrice - discountAmount).toFixed(2),
            );
            const lineBaseTotal = Number(
              (salePrice * itemDto.quantity).toFixed(2),
            );
            const lineTotal = Number(
              (effectivePrice * itemDto.quantity).toFixed(2),
            );
            const lineDiscountTotal = Number(
              (lineBaseTotal - lineTotal).toFixed(2),
            );

            totalSubtotal += lineBaseTotal;
            totalDiscount += lineDiscountTotal;
            totalEffective += lineTotal;

            // Detección de fluctuación de precios (PRICE_CHANGED)
            if (
              itemDto.referencePrice !== undefined &&
              Number(itemDto.referencePrice.toFixed(2)) !== effectivePrice
            ) {
              hasPriceChanged = true;
            }

            priceChangedDetails.push({
              variantId: itemDto.variantId,
              salePrice: salePrice.toFixed(2),
              effectivePrice: effectivePrice.toFixed(2),
              quantity: itemDto.quantity,
              lineTotal: lineTotal.toFixed(2),
            });

            loadedItemsData.push({
              product,
              inventory,
              inventoryDetail,
              itemDto,
              salePrice,
              effectivePrice,
              discountSnapshot: isDiscountActive
                ? Number(product.discount || 0)
                : 0,
              subtotal: lineTotal,
            });
          }

          // 4. Si cualquier variante tiene stock insuficiente, abortar transacción completa (Rollback total con HTTP 409)
          if (stockInsufficientDetails.length > 0) {
            const firstConflict = stockInsufficientDetails[0];
            throw new ConflictException({
              success: false,
              error: {
                code: 'STOCK_CONFLICT',
                message: `Conflicto de disponibilidad: el SKU "${firstConflict.sku}" (${firstConflict.productName || 'Producto'} - Talla: ${firstConflict.size || 'N/A'}, Color: ${firstConflict.color || 'N/A'}) no cuenta con stock disponible suficiente. Solicitado: ${firstConflict.requestedQuantity}, Disponible neto: ${firstConflict.availableStock}`,
                details: stockInsufficientDetails,
              },
            });
          }

          // Si se detecta fluctuación de precios, detenemos el flujo y lanzamos el error estructurado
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

          // 5. Crear ítems de orden
          for (const loaded of loadedItemsData) {
            const {
              product,
              inventoryDetail,
              itemDto,
              salePrice,
              effectivePrice,
              subtotal,
            } = loaded;

            const unitCostSnapshot = Number(inventoryDetail.unitCost);
            if (!Number.isFinite(unitCostSnapshot) || unitCostSnapshot < 0) {
              throw new UnprocessableEntityException(
                `Costo histórico no verificable para variante ${itemDto.variantId}`,
              );
            }

            const orderItem = tx.create(OrderItem, {
              product,
              quantity: itemDto.quantity,
              unitPrice: effectivePrice,
              unitCostSnapshot,
              salePriceSnapshot: salePrice,
              discountSnapshot: loaded.discountSnapshot,
              subtotal,
              size: inventoryDetail.size,
              color: inventoryDetail.color,
              sku: inventoryDetail.sku,
            });
            order.items.push(orderItem);
          }

          // F. Cálculo de totales y verificación de consistencia con detalle
          const calculatedSubtotal = totalSubtotal;
          const calculatedDiscountTotal = totalDiscount;

          let shippingTotal = '0.00';
          if (deliveryMethod === DeliveryMethod.HOME_DELIVERY) {
            shippingTotal = (
              totalEffective >= CHECKOUT_CONFIG.FREE_SHIPPING_THRESHOLD
                ? 0
                : CHECKOUT_CONFIG.STANDARD_SHIPPING_FEE
            ).toFixed(2);
          }

          const total = Number(
            (totalEffective + Number(shippingTotal)).toFixed(2),
          );
          const detailItemsSum = Number(
            order.items
              .reduce((sum, item) => sum + Number(item.subtotal || 0), 0)
              .toFixed(2),
          );
          const expectedTotalFromDetails = Number(
            (detailItemsSum + Number(shippingTotal)).toFixed(2),
          );
          if (Math.abs(expectedTotalFromDetails - total) > 0.005) {
            throw new ConflictException({
              success: false,
              code: OrderErrorCode.PAYMENT_INVARIANT_VIOLATION,
              message:
                'Inconsistencia entre la suma del detalle y el total calculado por el servidor.',
            });
          }

          if (isWompiCheckout && total < 0.01) {
            throw new UnprocessableEntityException({
              success: false,
              code: OrderErrorCode.PAYMENT_METHOD_NOT_ALLOWED,
              message:
                'El monto mínimo para pagos en línea con Wompi es de 0.01 USD.',
              details: {
                currency: 'USD',
                total: total.toFixed(2),
                minimumAmount: '0.01',
                paymentMethod: PaymentMethod.WOMPI,
              },
            });
          }

          order.subtotal = calculatedSubtotal.toFixed(2);
          order.discountTotal = calculatedDiscountTotal.toFixed(2);
          order.deliveryCost = shippingTotal;
          order.totalAmount = total.toFixed(2);
          order.idempotencyKey = normalizedIdempotencyKey;

          // G. Historial inicial
          checkoutCorrelationId = crypto.randomUUID();
          const initialHistory = tx.create(OrderStatusHistory, {
            statusBefore: null,
            statusAfter: order.status,
            notes: 'Creación inicial de la orden',
            // El estado inicial lo genera el checkout. El comprador no es un
            // actor administrativo y no debe guardarse en changed_by_id.
            changedById: null,
            correlationId: checkoutCorrelationId ?? undefined,
          });
          order.statusHistory = [initialHistory];

          // H. Guardar orden (cascada)
          const savedOrder = await tx.save(Order, order);
          createdOrder = savedOrder;

          // Guardar aceptaciones legales de la orden en la misma transacción (BE-04)
          if (this.legalAcceptanceService && checkoutDto.legalAcceptances) {
            await this.legalAcceptanceService.recordOrderAcceptances(
              savedOrder.id,
              checkoutDto.legalAcceptances,
              clientIp,
              userAgent,
              tx,
            );
          }

          // I. Reservas atómicas de inventario por variante y línea (sin descuento físico ni Kardex definitivo en checkout pendiente)
          for (const loaded of loadedItemsData) {
            const { product, inventory, inventoryDetail, itemDto } = loaded;

            const matchingOrderItem = savedOrder.items?.find(
              (oi) =>
                oi.sku === inventoryDetail.sku ||
                (oi.size === inventoryDetail.size &&
                  oi.color === inventoryDetail.color),
            );

            if (this.inventoryAvailabilityService) {
              await this.inventoryAvailabilityService.reserveVariantStock(
                {
                  orderId: savedOrder.id,
                  orderItemId: matchingOrderItem?.id || null,
                  productId: product.id,
                  productVariantId: itemDto.variantId,
                  variantId: itemDto.variantId,
                  quantity: itemDto.quantity,
                  expiresAt: reservationExpiresAt,
                  branchId:
                    delivery?.branchId ?? inventoryDetail.branchId ?? null,
                },
                tx,
              );
            } else {
              inventory.reserved =
                Number(inventory.reserved || 0) + itemDto.quantity;
              await tx.save(Inventory, inventory);

              const reservation = tx.create(InventoryReservation, {
                orderId: savedOrder.id,
                orderItemId: matchingOrderItem?.id || null,
                productId: product.id,
                inventoryId: inventory.id,
                productVariantId: itemDto.variantId,
                variantId: itemDto.variantId,
                inventoryDetailId: inventoryDetail.id,
                branchId:
                  delivery?.branchId ?? inventoryDetail.branchId ?? null,
                sku: inventoryDetail.sku,
                isAmbiguous: false,
                quantity: itemDto.quantity,
                status: ReservationStatus.ACTIVE,
                expiresAt: reservationExpiresAt,
              });
              await tx.save(InventoryReservation, reservation);
            }
          }

          // J. Guardar entrega (OrderDelivery) - Snapshot inmutable
          let orderDelivery: OrderDelivery;
          if (deliveryMethod === DeliveryMethod.HOME_DELIVERY) {
            const { departmentId, districtId, city, addressLine } = delivery;
            const DEPARTMENTS: Record<string, string> = {
              AH: 'Ahuachapán',
              CA: 'Cabañas',
              CH: 'Chalatenango',
              CU: 'Cuscatlán',
              LL: 'La Libertad',
              LP: 'La Paz',
              LM: 'La Unión',
              MO: 'Morazán',
              SM: 'San Miguel',
              SS: 'San Salvador',
              SV: 'San Vicente',
              SA: 'Santa Ana',
              SO: 'Sonsonate',
              US: 'Usulután',
            };
            const departmentName = DEPARTMENTS[departmentId!] || departmentId!;
            const districtName = districtId!;

            orderDelivery = tx.create(OrderDelivery, {
              orderId: savedOrder.id,
              deliveryType: DeliveryType.HOME_DELIVERY,
              departmentId,
              districtId,
              departmentName,
              districtName,
              city,
              addressLine,
              shippingTotal,
              trackingNumber: undefined,
              estimatedDeliveryDate: undefined,
              branch: null,
              branchId: null,
              branchName: null,
              branchAddress: null,
              branchPhone: null,
            });
          } else {
            const branchToUse =
              pickupBranch ||
              (await tx.findOne(Branch, {
                where: { id: delivery.branchId },
              })) ||
              (await this.branchRepository.findOne({
                where: { id: delivery.branchId },
              }));
            orderDelivery = tx.create(OrderDelivery, {
              orderId: savedOrder.id,
              deliveryType: DeliveryType.STORE_PICKUP,
              shippingTotal: '0.00',
              trackingNumber: undefined,
              estimatedDeliveryDate: undefined,
              branch: branchToUse,
              branchId: branchToUse!.id,
              branchName: branchToUse!.name,
              branchAddress: branchToUse!.address || null,
              branchPhone: branchToUse!.phone || null,
              department: null,
              district: null,
              city: null,
              addressLine: null,
            });
          }
          await tx.save(OrderDelivery, orderDelivery);

          const initialPaymentStatus = PaymentStatus.PENDING;

          // K. Crear pago asociado en estado PENDING (BE-WOMPI-13)
          const payment = tx.create(Payment, {
            orderId: savedOrder.id,
            paymentMethod,
            amount: savedOrder.totalAmount,
            currency: 'USD',
            status: initialPaymentStatus,
            cardLastFour: null,
            cardBrand: null,
            externalReference: checkoutCorrelationId,
            approvedAt: null,
            responseCode: 'PENDING',
          });
          const savedPayment = (await tx.save(Payment, payment)) || payment;

          let createdAttempt: {
            id: string;
            merchantReference: string;
            status: PaymentAttemptStatus;
            expiresAt: Date;
          } | null = null;

          if (isWompiCheckout) {
            const merchantReference = `IRIS-${savedOrder.orderNumber}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
            if (this.paymentAttemptRepository) {
              const environment =
                this.paymentAttemptRepository.resolveConfiguredEnvironment();
              const persistedAttempt =
                await this.paymentAttemptRepository.createAttempt(
                  {
                    paymentId: savedPayment.id,
                    provider: PaymentProvider.WOMPI,
                    merchantReference,
                    expiresAt: reservationExpiresAt,
                    environment,
                  },
                  tx,
                );
              if (!persistedAttempt?.id) {
                throw new InternalServerErrorException({
                  success: false,
                  code: 'PAYMENT_ATTEMPT_PERSISTENCE_FAILED',
                  message:
                    'No fue posible registrar el intento de pago para la orden.',
                });
              }
              createdAttempt = {
                id: persistedAttempt.id,
                merchantReference: persistedAttempt.merchantReference,
                status: persistedAttempt.status,
                expiresAt: persistedAttempt.expiresAt,
              };
            }
          }

          // J. Guardar dirección permanente si corresponde
          if (
            saveAddress &&
            customerId &&
            deliveryMethod === DeliveryMethod.HOME_DELIVERY
          ) {
            if (delivery.isDefault) {
              // Desactivar default en otras direcciones del cliente para unicidad
              await tx.update(
                CustomerAddress,
                { customerId },
                { isDefault: false },
              );
            }
            const address = tx.create(CustomerAddress, {
              customerId,
              departmentId: delivery.departmentId!,
              districtId: delivery.districtId!,
              city: delivery.city!,
              addressLine: delivery.addressLine!,
              label: 'Principal',
              isDefault: !!delivery.isDefault,
            });
            await tx.save(CustomerAddress, address);
          }

          // K. Vaciar carrito y actualizar métricas únicamente en flujos no-WOMPI (en WOMPI se pospone a confirmación por webhook)
          if (!isWompiCheckout) {
            if (source === CheckoutSource.CART && userCart) {
              await tx.delete(CartItem, { cart: { id: userCart.id } });
            }

            if (customerId && !savedOrder.customerMetricsCountedAt) {
              savedOrder.customerMetricsCountedAt = new Date();
              await tx.save(Order, savedOrder);

              const userObj = await tx.findOne(Customer, {
                where: { id: customerId },
              });
              if (userObj) {
                userObj.totalOrders = Number(userObj.totalOrders || 0) + 1;
                const currentSpent = Number(userObj.totalSpent || 0);
                const orderTotal = Number(savedOrder.totalAmount || 0);
                userObj.totalSpent = (currentSpent + orderTotal).toFixed(2);
                userObj.lastOrderAt = savedOrder.createdAt || new Date();
                await tx.save(Customer, userObj);
              }
            }
          }

          if (rawGuestAccessToken) {
            (savedOrder as any).guestOrderAccessToken = rawGuestAccessToken;
          }

          // M. Construir y guardar responseBody inmutable en la Idempotencia
          const responseBody = CheckoutResponseDto.buildSafeResponse({
            isGuest: !customerId,
            data: {
              orderNumber: savedOrder.orderNumber,
              status: savedOrder.status,
              paymentMethod,
              paymentStatus: savedPayment.status,
              currency: 'USD',
              paymentDeadline: savedOrder.paymentDeadline
                ? savedOrder.paymentDeadline.toISOString()
                : null,
              subtotal: savedOrder.subtotal,
              discountTotal: savedOrder.discountTotal,
              shippingTotal: savedOrder.deliveryCost,
              total: savedOrder.totalAmount,
              delivery: {
                deliveryMethod,
                deliveryType: delivery.deliveryType,
                branchId: delivery.branchId ?? null,
                departmentId: delivery.departmentId ?? null,
                districtId: delivery.districtId ?? null,
                city: delivery.city ?? null,
              },
              ...(createdAttempt
                ? {
                    paymentId: savedPayment.id,
                    paymentAttemptId: createdAttempt.id,
                    attemptStatus: createdAttempt.status,
                    paymentAttemptStatus: createdAttempt.status,
                    merchantReference: createdAttempt.merchantReference,
                    expiresAt: createdAttempt.expiresAt.toISOString(),
                    reservationExpiresAt:
                      createdAttempt.expiresAt.toISOString(),
                    paymentUrl: null,
                  }
                : { paymentUrl: null }),
              ...(rawGuestAccessToken
                ? { guestOrderAccessToken: rawGuestAccessToken }
                : {}),
            },
          });

          if (normalizedIdempotencyKey) {
            if (typeof tx.update === 'function') {
              await tx.update(
                CheckoutIdempotency,
                { key: normalizedIdempotencyKey },
                {
                  status: CheckoutIdempotencyStatus.COMPLETED,
                  orderId: savedOrder.id,
                  calculatedTotal: savedOrder.totalAmount,
                  response: responseBody as any,
                },
              );
            } else if (typeof tx.findOne === 'function') {
              const idemp = await tx.findOne(CheckoutIdempotency, {
                where: { key: normalizedIdempotencyKey },
              });
              if (idemp) {
                idemp.status = CheckoutIdempotencyStatus.COMPLETED;
                idemp.orderId = savedOrder.id;
                idemp.calculatedTotal = savedOrder.totalAmount;
                idemp.response = responseBody as any;
                await tx.save(CheckoutIdempotency, idemp);
              }
            }
          }

          // Persistir en Outbox solo cuando la compra no queda pendiente de pago online (WOMPI emite tras webhook)
          if (!isWompiCheckout && this.outboxService) {
            await this.outboxService.enqueue(tx, {
              aggregateId: savedOrder.id,
              eventType: ORDER_STATUS_CHANGED,
              correlationId: checkoutCorrelationId,
              payload: {
                eventId: crypto.randomUUID(),
                correlationId: checkoutCorrelationId,
                orderId: savedOrder.id,
                orderNumber: savedOrder.orderNumber,
                customerId: savedOrder.customerId ?? null,
                previousStatus: OrderStatus.NEW,
                newStatus: savedOrder.status || OrderStatus.NEW,
                changedById: userId || null,
                changedAt: new Date(),
              },
            });
          }

          return responseBody;
        }),
      );

      if (paymentMethod !== PaymentMethod.WOMPI) {
        if (this.outboxService) {
          this.outboxService.processPendingEvents().catch(() => {});
        }

        if (createdOrder) {
          const domainEvent = new OrderStatusChangedEvent({
            orderId: createdOrder.id,
            orderNumber: createdOrder.orderNumber,
            customerId: createdOrder.customerId ?? null,
            previousStatus: OrderStatus.NEW,
            newStatus: createdOrder.status || OrderStatus.NEW,
            changedById: userId || null,
            correlationId: checkoutCorrelationId ?? undefined,
          });
          this.eventsPublisher?.publishOrderStatusChanged(domainEvent);
        }
      }

      for (const item of updatedInventories) {
        this.checkAndEmitInventoryStockEvent(item.inventory, item.productId);
      }

      if (
        paymentMethod === PaymentMethod.WOMPI &&
        this.wompiLinkInitiationService &&
        createdOrder &&
        (result as any)?.data?.paymentAttemptId &&
        (result as any)?.data?.paymentId
      ) {
        const linkResult =
          await this.wompiLinkInitiationService.initiateLinkForAttempt({
            order: {
              id: createdOrder.id,
              orderNumber: createdOrder.orderNumber,
              totalAmount: createdOrder.totalAmount,
            },
            payment: {
              id: (result as any).data.paymentId,
              amount: createdOrder.totalAmount,
              currency: 'USD',
              status: PaymentStatus.PENDING,
            },
            paymentAttemptId: (result as any).data.paymentAttemptId,
            reservationExpiresAt: (result as any).data.reservationExpiresAt
              ? new Date((result as any).data.reservationExpiresAt)
              : null,
            onDefinitiveFailure: async (failedOrderId: string) => {
              if (this.inventoryCoordinator) {
                await this.inventoryCoordinator.releaseOrderReservations(
                  failedOrderId,
                  undefined,
                  checkoutCorrelationId ?? undefined,
                );
              }
            },
          });

        (result as any).data = CheckoutResponseDto.buildSafeResponse({
          isGuest: !customerId,
          data: {
            ...(result as any).data,
            attemptStatus: linkResult.paymentAttemptStatus,
            paymentAttemptStatus: linkResult.paymentAttemptStatus,
            paymentUrl: linkResult.paymentUrl,
            expiresAt:
              linkResult.paymentLinkExpiresAt ??
              (result as any).data.expiresAt ??
              (result as any).data.reservationExpiresAt,
            paymentLinkExpiresAt: linkResult.paymentLinkExpiresAt,
            pendingExternalSync: linkResult.pendingExternalSync,
          },
        }).data;
      }

      if (normalizedIdempotencyKey) {
        const createdData = (result as any)?.data;
        const guestToken =
          typeof createdData?.guestOrderAccessToken === 'string'
            ? createdData.guestOrderAccessToken
            : null;
        this.logCheckoutIdempotencyEvent(
          'checkout_idempotency_created',
          {
            idempotencyKey: normalizedIdempotencyKey,
            correlationId: checkoutCorrelationId,
            orderId: createdOrder?.id ?? null,
            orderNumber: createdData?.orderNumber ?? null,
            paymentId: createdData?.paymentId ?? null,
            paymentAttemptId: createdData?.paymentAttemptId ?? null,
            paymentAttemptStatus: createdData?.paymentAttemptStatus ?? null,
            merchantReference: createdData?.merchantReference ?? null,
          },
          [guestToken, xCartToken],
        );
      }

      return result;
    } catch (err: any) {
      if (
        normalizedIdempotencyKey &&
        (err.code === '23505' ||
          err.message?.includes('unique constraint') ||
          err.message?.includes('duplicate key'))
      ) {
        const existing = await this.idempotencyRepository.findOne({
          where: { key: normalizedIdempotencyKey },
        });
        if (existing) {
          this.assertIdempotencyRecordOwnership(
            existing,
            customerId ?? userId ?? null,
          );
          if (existing.requestHash !== requestHash) {
            this.logCheckoutIdempotencyEvent(
              'checkout_idempotency_conflict',
              {
                idempotencyKey: normalizedIdempotencyKey,
                orderId: existing.orderId ?? null,
                code: OrderErrorCode.IDEMPOTENCY_KEY_REUSED,
              },
              [xCartToken],
            );
            throw new ConflictException({
              success: false,
              code: OrderErrorCode.IDEMPOTENCY_KEY_REUSED,
              message:
                'La Idempotency-Key ya ha sido utilizada con un payload diferente.',
              error: {
                code: OrderErrorCode.IDEMPOTENCY_KEY_REUSED,
                message:
                  'La Idempotency-Key ya ha sido utilizada con un payload diferente.',
              },
            });
          }
          if (existing.status === CheckoutIdempotencyStatus.PROCESSING) {
            this.logCheckoutIdempotencyEvent(
              'checkout_idempotency_race_processing',
              {
                idempotencyKey: normalizedIdempotencyKey,
                orderId: existing.orderId ?? null,
              },
              [xCartToken],
            );
            throw new ConflictException({
              success: false,
              code: OrderErrorCode.CHECKOUT_ALREADY_PROCESSING,
              message:
                'El checkout asociado a esta solicitud todavía está siendo procesado.',
              error: {
                code: OrderErrorCode.CHECKOUT_ALREADY_PROCESSING,
                message:
                  'El checkout asociado a esta solicitud todavía está siendo procesado.',
              },
            });
          }
          if (existing.status === CheckoutIdempotencyStatus.COMPLETED) {
            return this.resolveIdempotentCheckoutReplay(existing, xCartToken);
          }
        }
      }
      if (err instanceof HttpException) {
        throw err;
      }
      if (err instanceof PaymentAttemptDomainError) {
        throw new ConflictException({
          success: false,
          code: OrderErrorCode.PAYMENT_INVARIANT_VIOLATION,
          message:
            'No fue posible inicializar el intento de pago para la orden.',
          error: {
            code: OrderErrorCode.PAYMENT_INVARIANT_VIOLATION,
            message:
              'No fue posible inicializar el intento de pago para la orden.',
          },
        });
      }
      this.logger.error(
        `CHECKOUT_PERSISTENCE_ERROR: ${err instanceof Error ? err.message : String(err)}`,
        err instanceof Error ? err.stack : undefined,
      );
      throw new InternalServerErrorException({
        success: false,
        code: 'CHECKOUT_PERSISTENCE_ERROR',
        message:
          'No fue posible completar el registro del pedido. Intente nuevamente.',
        error: {
          code: 'CHECKOUT_PERSISTENCE_ERROR',
          message:
            'No fue posible completar el registro del pedido. Intente nuevamente.',
        },
      });
    }
  }

  private async resolveTransactionUtcNow(tx: EntityManager): Promise<Date> {
    if (typeof (tx as any)?.query === 'function') {
      try {
        const rows = await (tx as any).query('SELECT NOW() AS utc_now');
        const raw = Array.isArray(rows) ? rows[0]?.utc_now : undefined;
        if (raw) {
          const parsed = new Date(raw);
          if (Number.isFinite(parsed.getTime())) {
            return parsed;
          }
        }
      } catch {
        // Fallback seguro a reloj UTC del proceso cuando el mock no soporta SQL crudo
      }
    }
    return new Date();
  }

  private logCheckoutIdempotencyEvent(
    event: string,
    payload: Record<string, unknown>,
    extraSecrets: readonly (string | null | undefined)[] = [],
  ): void {
    const sanitized = sanitizeWompiLogPayload(
      { event, ...payload },
      extraSecrets,
    );
    this.logger.log(JSON.stringify(sanitized));
  }

  private async resolveIdempotentCheckoutReplay(
    existing: CheckoutIdempotency,
    xCartToken?: string,
  ): Promise<any> {
    const baseResponse = existing.response;
    const baseData =
      baseResponse && typeof baseResponse === 'object'
        ? baseResponse.data
        : null;
    const guestToken =
      typeof baseData?.guestOrderAccessToken === 'string'
        ? baseData.guestOrderAccessToken
        : null;
    const secrets = [guestToken, xCartToken];
    const paymentId =
      typeof baseData?.paymentId === 'string' ? baseData.paymentId : null;

    if (!paymentId || !this.paymentAttemptRepository) {
      this.logCheckoutIdempotencyEvent(
        'checkout_idempotency_replay',
        {
          idempotencyKey: existing.key,
          orderId: existing.orderId ?? null,
          orderNumber: baseData?.orderNumber ?? null,
          merchantReference: baseData?.merchantReference ?? null,
        },
        secrets,
      );
      return baseResponse;
    }

    const attempts =
      await this.paymentAttemptRepository.findByPaymentId(paymentId);
    const latestAttempt =
      Array.isArray(attempts) && attempts.length > 0
        ? attempts[attempts.length - 1]
        : null;

    if (!latestAttempt) {
      this.logCheckoutIdempotencyEvent(
        'checkout_idempotency_replay',
        {
          idempotencyKey: existing.key,
          orderId: existing.orderId ?? null,
          orderNumber: baseData?.orderNumber ?? null,
          paymentId,
          merchantReference: baseData?.merchantReference ?? null,
        },
        secrets,
      );
      return baseResponse;
    }

    const expiresMs =
      latestAttempt.expiresAt instanceof Date
        ? latestAttempt.expiresAt.getTime()
        : new Date(latestAttempt.expiresAt).getTime();
    const isWithinUtcValidity =
      Number.isFinite(expiresMs) && expiresMs > Date.now();

    let replayData: Record<string, unknown> = {
      ...(baseData || {}),
      paymentAttemptId: latestAttempt.id,
      paymentAttemptStatus: latestAttempt.status,
      merchantReference: latestAttempt.merchantReference,
    };

    if (latestAttempt.status === PaymentAttemptStatus.ACTIVE) {
      if (isWithinUtcValidity && latestAttempt.paymentUrl) {
        replayData = {
          ...replayData,
          paymentUrl: latestAttempt.paymentUrl,
          paymentLinkExpiresAt: new Date(expiresMs).toISOString(),
          paymentLinkExpired: false,
        };
      } else {
        replayData = {
          ...replayData,
          paymentUrl: null,
          paymentLinkExpired: true,
        };
      }
    } else if (
      latestAttempt.status === PaymentAttemptStatus.CREATING ||
      latestAttempt.status === PaymentAttemptStatus.UNKNOWN
    ) {
      replayData = {
        ...replayData,
        paymentUrl: null,
        pendingExternalSync: true,
      };
    } else if (
      latestAttempt.status === PaymentAttemptStatus.EXPIRED ||
      latestAttempt.status === PaymentAttemptStatus.FAILED ||
      latestAttempt.status === PaymentAttemptStatus.DISABLED
    ) {
      replayData = {
        ...replayData,
        paymentUrl: null,
        paymentLinkExpired:
          latestAttempt.status === PaymentAttemptStatus.EXPIRED,
      };
    }

    this.logCheckoutIdempotencyEvent(
      'checkout_idempotency_replay',
      {
        idempotencyKey: existing.key,
        orderId: existing.orderId ?? null,
        orderNumber: baseData?.orderNumber ?? null,
        paymentId,
        paymentAttemptId: latestAttempt.id,
        paymentAttemptStatus: latestAttempt.status,
        merchantReference: latestAttempt.merchantReference,
      },
      secrets,
    );

    return {
      ...baseResponse,
      data: replayData,
    };
  }

  private generateRequestHash(
    checkoutDto: CheckoutDto,
    customerIdentifier?: string | null,
  ): string {
    const normalize = (obj: any): any => {
      if (obj === null || obj === undefined) return null;
      if (obj instanceof Date) return obj.toISOString();
      if (Array.isArray(obj)) {
        return obj.map(normalize);
      }
      if (typeof obj === 'object') {
        const sortedKeys = Object.keys(obj).sort();
        const result: any = {};
        for (const key of sortedKeys) {
          if (obj[key] === undefined) continue;
          result[key] = normalize(obj[key]);
        }
        return result;
      }
      return obj;
    };

    const normalizedPayload = JSON.stringify(
      normalize({
        customerFingerprint:
          customerIdentifier ||
          checkoutDto.contact?.email?.toLowerCase().trim() ||
          null,
        source: checkoutDto.source,
        items: checkoutDto.items,
        contact: checkoutDto.contact,
        delivery: checkoutDto.delivery,
        paymentMethod: checkoutDto.paymentMethod,
      }),
    );

    return crypto.createHash('sha256').update(normalizedPayload).digest('hex');
  }

  private async generateUniqueOrderNumber(
    attempt = 1,
    manager?: EntityManager,
  ): Promise<string> {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let value = '';
    const bytes = crypto.randomBytes(8);
    for (let i = 0; i < 8; i++) {
      value += chars[bytes[i] % chars.length];
    }
    const repo =
      typeof manager?.getRepository === 'function'
        ? manager.getRepository(Order)
        : this.orderRepository;
    const exists = await repo.findOne({ where: { orderNumber: value } });
    if (exists) {
      if (attempt >= 5) {
        throw new InternalServerErrorException(
          'No se pudo generar un orderNumber único después de varios intentos',
        );
      }
      return this.generateUniqueOrderNumber(attempt + 1, manager);
    }
    return value;
  }

  async findOne(id: string): Promise<Order> {
    const order = await this.orderRepository.findOne({
      where: { id },
      relations: [
        'items',
        'delivery',
        'delivery.branch',
        'customer',
        'guestCustomer',
        'statusHistory',
      ],
    });
    if (!order) {
      throw new NotFoundException(`Order with id ${id} not found`);
    }
    return order;
  }

  /**
   * Consulta pública autorizada por orderNumber de 8 caracteres (Requerimientos 4 a 12)
   */
  async findOneByOrderNumber(
    orderNumber: string,
    user?: any,
    accessToken?: string,
  ): Promise<Partial<Order>> {
    const order = await this.orderRepository.findOne({
      where: { orderNumber },
      relations: [
        'items',
        'delivery',
        'delivery.branch',
        'customer',
        'guestCustomer',
        'statusHistory',
      ],
    });

    if (!order) {
      throw new NotFoundException({
        success: false,
        error: {
          code: 'ORDER_NOT_FOUND',
          message: 'El pedido solicitado no existe',
        },
      });
    }

    let isAuthorized = false;

    // 1. Verificación de JWT Administrativo (RBAC)
    if (
      user &&
      (user.role === 'ADMIN' ||
        (Array.isArray(user.roles) && user.roles.includes('ADMIN')) ||
        (Array.isArray(user.permissions) &&
          user.permissions.includes('orders:read')))
    ) {
      isAuthorized = true;
    }

    // 2. Verificación de JWT de Cliente (Ownership)
    if (!isAuthorized && user && user.id) {
      if (order.customerId && order.customerId === user.id) {
        isAuthorized = true;
      } else {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'ORDER_FORBIDDEN',
            message: 'No tiene autorización para consultar este pedido',
          },
        });
      }
    }

    // 3. Verificación de Pedido Invitado (customerId = null) vía X-Order-Access-Token
    if (!isAuthorized && !order.customerId) {
      if (!accessToken) {
        throw new UnauthorizedException({
          success: false,
          error: {
            code: 'ORDER_ACCESS_TOKEN_REQUIRED',
            message:
              'Se requiere un token de acceso para consultar este pedido',
          },
        });
      }

      const tokenHash = crypto
        .createHash('sha256')
        .update(accessToken)
        .digest('hex');
      if (
        order.guestOrderAccessTokenHash &&
        tokenHash === order.guestOrderAccessTokenHash
      ) {
        isAuthorized = true;
      } else {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'ORDER_FORBIDDEN',
            message: 'No tiene autorización para consultar este pedido',
          },
        });
      }
    }

    if (!isAuthorized) {
      throw new ForbiddenException({
        success: false,
        error: {
          code: 'ORDER_FORBIDDEN',
          message: 'No tiene autorización para consultar este pedido',
        },
      });
    }

    const sanitizedOrder: any = {
      ...order,
      canCancel: user ? canCancelOrder(order, user) : false,
    };
    delete sanitizedOrder.guestOrderAccessTokenHash;

    return sanitizedOrder;
  }

  /**
   * Normaliza el rol del actor a partir del payload del usuario autenticado.
   */
  private resolveActorRole(
    actor: any,
  ): 'ADMIN' | 'CAJERO' | 'BODEGA' | 'CLIENTE' | 'OTHER' {
    if (!actor || typeof actor === 'string') {
      return 'ADMIN'; // Fallback permisivo para invocaciones internas directas o IDs simples
    }

    if (actor.type === 'CUSTOMER') {
      return 'CLIENTE';
    }

    const roles: string[] = [];
    if (Array.isArray(actor.roles)) {
      roles.push(
        ...actor.roles.map((r: any) =>
          typeof r === 'string' ? r : r?.name || '',
        ),
      );
    }
    if (actor.rol && typeof actor.rol === 'string') {
      roles.push(actor.rol);
    }

    const normalizedRoles = roles.map((r) => r.toUpperCase());

    if (normalizedRoles.some((r) => r === 'CLIENTE' || r === 'CUSTOMER')) {
      return 'CLIENTE';
    }

    if (
      normalizedRoles.some(
        (r) => r === 'ADMIN' || r === 'SUPERADMIN' || r === 'ADMINISTRADOR',
      ) ||
      (Array.isArray(actor.permissions) &&
        actor.permissions.includes('orders:update'))
    ) {
      return 'ADMIN';
    }

    if (
      normalizedRoles.some(
        (r) => r === 'CAJERO' || r === 'CASHIER' || r === 'VENDEDOR',
      )
    ) {
      return 'CAJERO';
    }

    if (
      normalizedRoles.some(
        (r) => r === 'BODEGA' || r === 'WAREHOUSE' || r === 'EMPLEADO',
      )
    ) {
      return 'BODEGA';
    }

    return 'OTHER';
  }

  /**
   * Valida si el rol del actor tiene autorización para realizar la transición de estados.
   */
  private validateRoleStatusTransition(
    role: 'ADMIN' | 'CAJERO' | 'BODEGA' | 'CLIENTE' | 'OTHER',
    oldStatus: OrderStatus,
    newStatus: OrderStatus,
  ): void {
    if (role === 'ADMIN') {
      return;
    }

    if (role === 'CLIENTE') {
      if (newStatus !== OrderStatus.CANCELLED) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message:
              'Los clientes sólo están autorizados para cancelar sus propios pedidos',
          },
        });
      }
      if (oldStatus !== OrderStatus.NEW && oldStatus !== OrderStatus.PENDING) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message:
              'No es posible cancelar el pedido porque ya se encuentra en preparación avanzada o en ruta',
          },
        });
      }
      return;
    }

    if (role === 'CAJERO') {
      const isAllowed =
        (oldStatus === OrderStatus.READY_FOR_PICKUP &&
          newStatus === OrderStatus.DELIVERED) ||
        (oldStatus === OrderStatus.NEW && newStatus === OrderStatus.PENDING) ||
        (newStatus === OrderStatus.CANCELLED &&
          (oldStatus === OrderStatus.NEW ||
            oldStatus === OrderStatus.PENDING ||
            oldStatus === OrderStatus.READY_FOR_PICKUP));

      if (!isAllowed) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message: `El rol CAJERO no está autorizado para realizar la transición de ${oldStatus} a ${newStatus}`,
          },
        });
      }
      return;
    }

    if (role === 'BODEGA') {
      const isAllowed =
        (oldStatus === OrderStatus.NEW && newStatus === OrderStatus.PENDING) ||
        (oldStatus === OrderStatus.PENDING &&
          newStatus === OrderStatus.READY_FOR_PICKUP) ||
        (oldStatus === OrderStatus.PENDING &&
          newStatus === OrderStatus.ON_ROUTE) ||
        (oldStatus === OrderStatus.ON_ROUTE &&
          newStatus === OrderStatus.DELIVERED) ||
        (newStatus === OrderStatus.CANCELLED &&
          (oldStatus === OrderStatus.NEW || oldStatus === OrderStatus.PENDING));

      if (!isAllowed) {
        throw new ForbiddenException({
          success: false,
          error: {
            code: 'FORBIDDEN_ROLE_TRANSITION',
            message: `El rol BODEGA no está autorizado para realizar la transición de ${oldStatus} a ${newStatus}`,
          },
        });
      }
      return;
    }

    throw new ForbiddenException({
      success: false,
      error: {
        code: 'FORBIDDEN_ROLE',
        message:
          'No tienes permisos suficientes para actualizar estados de pedidos',
      },
    });
  }

  /**
   * Valida la asignación de sucursal entre el actor y la orden.
   */
  private validateBranchScope(
    role: 'ADMIN' | 'CAJERO' | 'BODEGA' | 'CLIENTE' | 'OTHER',
    actorBranchId: string | null,
    orderBranchId: string | null,
  ): void {
    if (role === 'ADMIN' || role === 'CLIENTE') {
      return;
    }

    if (actorBranchId && orderBranchId && actorBranchId !== orderBranchId) {
      throw new ForbiddenException({
        success: false,
        error: {
          code: 'FORBIDDEN_BRANCH_MISMATCH',
          message:
            'No tiene autorización para gestionar pedidos pertenecientes a otra sucursal',
        },
      });
    }
  }

  /**
   * Valida propiedad del pedido si el actor es un cliente.
   */
  private validateCustomerOwnership(
    role: 'ADMIN' | 'CAJERO' | 'BODEGA' | 'CLIENTE' | 'OTHER',
    actorId: string | null,
    orderCustomerId: string | null | undefined,
  ): void {
    if (role !== 'CLIENTE') {
      return;
    }

    if (!orderCustomerId || orderCustomerId !== actorId) {
      throw new ForbiddenException({
        success: false,
        error: {
          code: 'FORBIDDEN_CUSTOMER_MISMATCH',
          message: 'No tiene autorización para modificar una orden ajena',
        },
      });
    }
  }

  async updateStatus(
    id: string,
    updateStatusDto: UpdateOrderStatusDto,
    actor?: any,
  ): Promise<Order> {
    const actorId =
      actor?.id || actor?.userId || (typeof actor === 'string' ? actor : null);

    const updatedResult = await this.orderRepository.manager.transaction(
      async (tx) => {
        // Bloquear exclusivamente la fila orders, sin LEFT JOINs opcionales.
        const lockedOrder = await tx.findOne(Order, {
          where: { id },
          lock: { mode: 'pessimistic_write' },
        });
        const order = lockedOrder
          ? await tx.findOne(Order, {
              where: { id },
              relations: ['statusHistory', 'delivery', 'items'],
            })
          : null;

        if (!order) {
          throw new NotFoundException({
            success: false,
            error: {
              code: 'ORDER_NOT_FOUND',
              message: `Orden con ID ${id} no encontrada`,
            },
          });
        }

        return await this.processOrderStateTransition(
          order,
          updateStatusDto,
          actor,
          tx,
        );
      },
    );

    if (!updatedResult.isNoOp) {
      const domainEvent = new OrderStatusChangedEvent({
        orderId: updatedResult.order.id,
        orderNumber: updatedResult.order.orderNumber,
        customerId: updatedResult.order.customerId ?? null,
        previousStatus: updatedResult.oldStatus,
        newStatus: updatedResult.order.status,
        changedById: actorId,
        correlationId: updatedResult.correlationId || crypto.randomUUID(),
      });
      this.eventsPublisher?.publishOrderStatusChanged(domainEvent);
    }

    if (this.outboxService) {
      this.outboxService.processPendingEvents().catch(() => {});
    }

    return updatedResult.order;
  }

  /**
   * Actualiza el estado de una orden buscando por orderNumber público de 8 caracteres (PATCH /admin/orders/:orderNumber/status)
   */
  async updateStatusByOrderNumber(
    orderNumber: string,
    updateStatusDto: UpdateOrderStatusDto,
    changedByIdOrActor?: string | any,
    explicitActor?: any,
  ): Promise<Order & { domainEvent?: OrderStatusChangedEvent }> {
    if (
      !orderNumber ||
      typeof orderNumber !== 'string' ||
      !orderNumber.trim()
    ) {
      throw new BadRequestException({
        success: false,
        error: {
          code: 'INVALID_ORDER_NUMBER',
          message:
            'El código de orden debe ser una cadena alfanumérica válida de 8 caracteres',
        },
      });
    }

    const actor =
      explicitActor ||
      (typeof changedByIdOrActor === 'object' ? changedByIdOrActor : null);
    const actorId =
      actor?.id ||
      actor?.userId ||
      (typeof changedByIdOrActor === 'string' ? changedByIdOrActor : null);

    let domainEvent: OrderStatusChangedEvent | undefined;

    const updatedResult = await this.orderRepository.manager.transaction(
      async (tx) => {
        const lockedOrder = await tx.findOne(Order, {
          where: { orderNumber },
          lock: { mode: 'pessimistic_write' },
        });
        const order = lockedOrder
          ? await tx.findOne(Order, {
              where: { id: lockedOrder.id },
              relations: ['statusHistory', 'delivery', 'items'],
            })
          : null;

        if (!order) {
          throw new NotFoundException({
            success: false,
            error: {
              code: 'ORDER_NOT_FOUND',
              message: 'El pedido solicitado no existe',
            },
          });
        }

        return await this.processOrderStateTransition(
          order,
          updateStatusDto,
          actor || actorId,
          tx,
        );
      },
    );

    if (!updatedResult.isNoOp) {
      domainEvent = new OrderStatusChangedEvent({
        orderId: updatedResult.order.id,
        orderNumber: updatedResult.order.orderNumber,
        customerId: updatedResult.order.customerId ?? null,
        previousStatus: updatedResult.oldStatus,
        newStatus: updatedResult.order.status,
        changedById: actorId,
        correlationId: updatedResult.correlationId || crypto.randomUUID(),
      });
      this.eventsPublisher?.publishOrderStatusChanged(domainEvent);
      Object.assign(updatedResult.order, { domainEvent });
    }

    if (this.outboxService) {
      this.outboxService.processPendingEvents().catch(() => {});
    }

    return updatedResult.order;
  }

  /**
   * Ejecuta atómicamente la transición de estado centralizada, verificando
   * pertenencia a sucursal, rol autorizado, pago verificado para entrega presencial,
   * consumo de reservas y auditoría.
   */
  private async processOrderStateTransition(
    order: Order,
    updateStatusDto: UpdateOrderStatusDto,
    actor: any,
    tx: EntityManager,
  ): Promise<{
    order: Order;
    oldStatus: OrderStatus;
    correlationId?: string;
    isNoOp: boolean;
  }> {
    if (this.stateTransitionService) {
      return this.stateTransitionService.processOrderStateTransition(
        order,
        updateStatusDto,
        actor,
        tx,
      );
    }

    const { status: newStatus, notes } = updateStatusDto;

    const actorId =
      actor?.id || actor?.userId || (typeof actor === 'string' ? actor : null);
    const actorRole = this.resolveActorRole(actor);
    const actorBranchId = actor?.branchId || actor?.assignedBranchId || null;
    const oldStatus = order.status;

    this.validateCustomerOwnership(actorRole, actorId, order.customerId);

    const orderBranchId = order.delivery?.branchId || null;
    this.validateBranchScope(actorRole, actorBranchId, orderBranchId);

    if (oldStatus === newStatus) {
      return { order, oldStatus, isNoOp: true };
    }

    // 3. Validar transición y roles mediante la máquina de estados centralizada
    const transitionRule = this.getStateMachine().validateTransition(
      oldStatus,
      newStatus,
      order.deliveryMethod,
      actorRole,
    );

    const correlationId = crypto.randomUUID
      ? crypto.randomUUID()
      : Math.random().toString(36).substring(2, 15);

    // 4. Reglas específicas para entrega presencial (PICKUP -> DELIVERED)
    if (
      order.deliveryMethod === DeliveryMethod.PICKUP &&
      newStatus === OrderStatus.DELIVERED
    ) {
      // 4.1. Verificación de pago obligatorio previo o en mostrador
      let payment = order.payment;
      if (!payment) {
        const maybePayment = await tx.findOne(Payment, {
          where: { orderId: order.id },
        });
        if (maybePayment && maybePayment.orderId === order.id) {
          payment = maybePayment;
        }
      }

      if (payment && payment.orderId === order.id) {
        if (payment.status === PaymentStatus.PENDING) {
          if (updateStatusDto.confirmPayment) {
            payment.status = PaymentStatus.APPROVED;
            payment.approvedAt = new Date();
            if (updateStatusDto.paymentReference) {
              payment.externalReference = updateStatusDto.paymentReference;
            }
            await tx.save(Payment, payment);
          } else {
            throw new BadRequestException({
              success: false,
              error: {
                code: 'ORDER_NOT_PAID',
                message:
                  'No se puede entregar una orden con pago pendiente. Debe registrar o confirmar el pago antes de la entrega.',
              },
            });
          }
        } else if (payment.status !== PaymentStatus.APPROVED) {
          throw new BadRequestException({
            success: false,
            error: {
              code: 'INVALID_PAYMENT_STATUS',
              message: `No se puede entregar una orden con estado de pago '${payment.status}'.`,
            },
          });
        }
      }

      // 4.2. Validación de política de entregas parciales
      const hasDeliveredItems =
        updateStatusDto.deliveredItems &&
        updateStatusDto.deliveredItems.length > 0;
      if (hasDeliveredItems) {
        const isPartialQuantity = updateStatusDto.deliveredItems!.some(
          (dItem) => {
            const matching = order.items?.find(
              (i) => i.id === dItem.orderItemId,
            );
            return matching && dItem.quantity < matching.quantity;
          },
        );
        const isPartialLineCount =
          updateStatusDto.deliveredItems!.length < (order.items?.length || 0);

        if (isPartialQuantity || isPartialLineCount) {
          const allowPartial = updateStatusDto.allowPartialDelivery === true;
          if (!allowPartial) {
            throw new BadRequestException({
              success: false,
              error: {
                code: 'PARTIAL_DELIVERY_NOT_ALLOWED',
                message:
                  'La política de entrega no permite entregas parciales para esta sucursal u orden. Se deben entregar todas las líneas completas.',
              },
            });
          }
        }
      }

      // 4.3. Consumo atómico de reservas lógicas y salida física de stock
      await this.consumeOrderReservations(order.id, tx, correlationId);
    }

    // 5. Efectos secundarios atómicos y coordinación de compensación por cancelación
    if (newStatus === OrderStatus.CANCELLED) {
      await this.getCancellationCoordinator().cancelOrder(
        order,
        tx,
        actor,
        notes,
      );
    }

    if (
      transitionRule.sideEffects.includes(
        OrderSideEffect.RELEASE_STOCK_RESERVATIONS,
      )
    ) {
      await this.releaseOrderReservations(order.id, tx);
    }

    if (
      transitionRule.sideEffects.includes(
        OrderSideEffect.CANCEL_PENDING_PAYMENT,
      )
    ) {
      await tx.update(
        Payment,
        { orderId: order.id, status: PaymentStatus.PENDING },
        { status: PaymentStatus.CANCELLED },
      );
    }

    order.status = newStatus;

    const evidenceParts: string[] = [];
    if (notes) {
      evidenceParts.push(notes);
    } else {
      evidenceParts.push(
        newStatus === OrderStatus.DELIVERED &&
          order.deliveryMethod === DeliveryMethod.PICKUP
          ? 'Entrega presencial en mostrador de sucursal confirmada'
          : `Actualización de estado a ${newStatus} ejecutada por ${actorRole}`,
      );
    }
    if (updateStatusDto.pickupVerificationCode) {
      evidenceParts.push(
        `Código retiro: ${updateStatusDto.pickupVerificationCode}`,
      );
    }
    if (updateStatusDto.documentTypePresented) {
      evidenceParts.push(
        `Documento cotejado: ${updateStatusDto.documentTypePresented}`,
      );
    }
    if (updateStatusDto.paymentReference) {
      evidenceParts.push(`Ref. Pago: ${updateStatusDto.paymentReference}`);
    }
    const auditReason = evidenceParts.join(' | ');

    const historyEntry = tx.create(OrderStatusHistory, {
      order,
      statusBefore: oldStatus,
      statusAfter: newStatus,
      changedById: actorId,
      notes: maskSensitiveText(auditReason),
      correlationId,
    });

    await tx.save(Order, order);
    await tx.save(OrderStatusHistory, historyEntry);

    if (this.outboxService) {
      await this.outboxService.enqueue(tx, {
        aggregateId: order.id,
        eventType: ORDER_STATUS_CHANGED,
        correlationId,
        payload: {
          eventId: crypto.randomUUID(),
          correlationId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerId: order.customerId ?? null,
          previousStatus: oldStatus,
          newStatus,
          changedById: actorId ?? null,
          changedAt: new Date(),
          notes: maskSensitiveText(auditReason),
        },
      });
    }

    return { order, oldStatus, correlationId, isNoOp: false };
  }

  /**
   * Valida si la transición entre el estado actual y el nuevo es permitida
   * según la máquina de estados canónica y el método de entrega de la orden.
   */
  private isValidTransition(
    currentStatus: OrderStatus,
    newStatus: OrderStatus,
    deliveryMethod: DeliveryMethod,
  ): boolean {
    if (currentStatus === newStatus) return true;
    try {
      this.getStateMachine().validateTransition(
        currentStatus,
        newStatus,
        deliveryMethod,
      );
      return true;
    } catch {
      return false;
    }
  }

  async checkoutPreview(
    checkoutDto: CheckoutDto,
    userId?: string,
    xCartToken?: string,
  ): Promise<any> {
    if (this.pricingService) {
      return this.pricingService.checkoutPreview(
        checkoutDto,
        userId,
        xCartToken,
        this.orderRepository.manager,
      );
    }

    const { source, items, contact, delivery, paymentMethod } = checkoutDto;

    // 1. Validar método de pago según política Ecommerce y modalidad de entrega
    if (this.paymentMethodPolicy) {
      this.paymentMethodPolicy.assertAllowedForNewCheckout(
        paymentMethod,
        delivery.deliveryType,
      );
    } else if (
      paymentMethod === PaymentMethod.PAY_AT_STORE &&
      delivery.deliveryType === DeliveryType.HOME_DELIVERY
    ) {
      throw new BadRequestException({
        message: 'Combinación de método de pago y tipo de entrega no permitida',
        code: 'INVALID_PAYMENT_COMBINATION',
      });
    } else if (
      paymentMethod !== PaymentMethod.WOMPI &&
      paymentMethod !== PaymentMethod.PAY_AT_STORE
    ) {
      throw new BadRequestException({
        message: `El método de pago '${String(paymentMethod)}' no está soportado para nuevas compras en Ecommerce.`,
        code: 'UNSUPPORTED_ECOMMERCE_PAYMENT_METHOD',
      });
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
        sum += parseInt(cleanDui[i]) * (9 - i);
      }
      const rem = sum % 10;
      const validator = rem === 0 ? 0 : 10 - rem;
      if (validator !== parseInt(cleanDui[8])) {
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

    // 4. Mapear DeliveryType (DTO) a DeliveryMethod (entidad) y validar territorialidad/sucursales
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
      } = require('../../common/utils/address.util');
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
    const cartRepository = this.orderRepository.manager.getRepository(Cart);
    let userCart: Cart | null = null;

    if (source === CheckoutSource.BUY_NOW) {
      if (!items || items.length === 0) {
        throw new BadRequestException(
          'Los ítems son obligatorios cuando source es BUY_NOW',
        );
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
        // CartItem.unitPrice expone salePrice y no incluye el descuento
        // vigente. Solo comparar cuando existe una referencia real enviada.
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

      // 5.1 Verificar pertenencia de la variante al producto especificado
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

      // 5.2 Verificar pertenencia de la variante a la sucursal seleccionada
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
      // Consultar reservas activas para la variante bajo cálculo preliminar
      let activeReservations: InventoryReservation[] = [];
      try {
        const mgr = this.orderRepository.manager;
        if (mgr && typeof (mgr as any).createQueryBuilder === 'function') {
          const qb = (mgr as any).createQueryBuilder(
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
          } else if (typeof mgr.find === 'function') {
            activeReservations = await mgr.find(InventoryReservation, {
              where: [
                {
                  inventoryDetailId: variant.inventoryDetail.id,
                  status: ReservationStatus.ACTIVE,
                },
                {
                  inventoryId: variant.inventoryDetail.inventoryId,
                  productId: product.id,
                  status: ReservationStatus.ACTIVE,
                },
              ] as any,
            });
          }
        } else if (mgr && typeof mgr.find === 'function') {
          activeReservations = await mgr.find(InventoryReservation, {
            where: [
              {
                inventoryDetailId: variant.inventoryDetail.id,
                status: ReservationStatus.ACTIVE,
              },
              {
                inventoryId: variant.inventoryDetail.inventoryId,
                productId: product.id,
                status: ReservationStatus.ACTIVE,
              },
            ] as any,
          });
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

      // Recálculo canónico de precios y descuentos vigentes
      const now = new Date();
      let isDiscountActive = false;
      if (product.discount && product.discount > 0) {
        const starts = product.discountStartsAt
          ? new Date(product.discountStartsAt)
          : null;
        const ends = product.discountEndsAt
          ? new Date(product.discountEndsAt)
          : null;
        const hasStarted = !starts || now >= starts;
        const hasNotEnded = !ends || now <= ends;
        if (hasStarted && hasNotEnded) {
          isDiscountActive = true;
        }
      }

      const salePrice = Number(product.salePrice);
      const discountPercentage = isDiscountActive
        ? Number(product.discount || 0)
        : 0;
      const discountAmount = salePrice * (discountPercentage / 100);
      const effectivePrice = Number((salePrice - discountAmount).toFixed(2));
      const lineBaseTotal = Number((salePrice * itemDto.quantity).toFixed(2));
      const lineTotal = Number((effectivePrice * itemDto.quantity).toFixed(2));
      const lineDiscountTotal = Number((lineBaseTotal - lineTotal).toFixed(2));

      totalSubtotal += lineBaseTotal;
      totalDiscount += lineDiscountTotal;
      totalEffective += lineTotal;

      // Detección de fluctuación de precios (PRICE_CHANGED)
      if (
        itemDto.referencePrice !== undefined &&
        Number(itemDto.referencePrice.toFixed(2)) !== effectivePrice
      ) {
        hasPriceChanged = true;
      }

      priceChangedDetails.push({
        variantId: itemDto.variantId,
        salePrice: salePrice.toFixed(2),
        effectivePrice: effectivePrice.toFixed(2),
        quantity: itemDto.quantity,
        lineTotal: lineTotal.toFixed(2),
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

    // 7. Calcular costo de envío y envío gratis
    let shippingTotal = '0.00';
    let freeShippingApplied = false;

    if (deliveryMethod === DeliveryMethod.HOME_DELIVERY) {
      if (totalEffective >= CHECKOUT_CONFIG.FREE_SHIPPING_THRESHOLD) {
        shippingTotal = '0.00';
        freeShippingApplied = true;
      } else {
        shippingTotal = CHECKOUT_CONFIG.STANDARD_SHIPPING_FEE.toFixed(2);
        freeShippingApplied = false;
      }
    } else {
      shippingTotal = '0.00';
      freeShippingApplied = false;
    }

    const total = totalEffective + Number(shippingTotal);

    return {
      success: true,
      data: {
        subtotal: totalSubtotal.toFixed(2),
        discountTotal: totalDiscount.toFixed(2),
        shippingTotal: shippingTotal,
        total: total.toFixed(2),
        freeShippingApplied,
      },
    };
  }

  /**
   * Operación reutilizable para liberar de forma atómica e idempotente
   * las reservas de stock asociadas a una orden cancelada o expirada.
   * (Puntos 7, 8 y 9 del requerimiento).
   */
  async releaseOrderReservations(
    orderId: string,
    manager?: EntityManager,
  ): Promise<{ releasedCount: number }> {
    if (this.inventoryCoordinator) {
      return this.inventoryCoordinator.releaseOrderReservations(
        orderId,
        manager,
      );
    }
    const runInTx = async (tx: EntityManager) => {
      // Adquirir y bloquear reservas de la orden en orden determinista por id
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

      for (const res of reservations) {
        if (res.status === ReservationStatus.RELEASED) {
          // Idempotencia: Si la reserva ya fue liberada, retornar éxito sin cambios adicionales
          continue;
        }

        if (res.status === ReservationStatus.CONSUMED) {
          // Si ya fue consumida definitivamente, impedir su liberación con ConflictException (409)
          throw new ConflictException(
            `La reserva ${res.id} de la orden ${orderId} ya fue consumida y no se puede liberar`,
          );
        }

        if (res.status === ReservationStatus.ACTIVE) {
          // Adquirir bloqueo pesimista sobre el inventario correspondiente
          const inventory = await tx
            .createQueryBuilder(Inventory, 'inv')
            .setLock('pessimistic_write')
            .where('inv.id = :id', { id: res.inventoryId })
            .getOne();

          if (inventory) {
            const currentReserved = Number(inventory.reserved || 0);
            inventory.reserved = Math.max(0, currentReserved - res.quantity);
            await tx.save(Inventory, inventory);
          }

          res.status = ReservationStatus.RELEASED;
          await tx.save(InventoryReservation, res);
          releasedCount++;

          // Registrar movimiento Kardex de liberación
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
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.orderRepository.manager.transaction(runInTx);
  }

  /**
   * Consume reservas lógicas activas y aplica el decremento físico de stock
   * en Inventory y InventoryDetail de forma atómica durante la entrega presencial.
   * La operación es estrictamente idempotente.
   */
  async consumeOrderReservations(
    orderId: string,
    manager?: EntityManager,
    correlationId?: string,
  ): Promise<{ consumedCount: number }> {
    if (this.inventoryCoordinator) {
      return this.inventoryCoordinator.consumeOrderReservations(
        orderId,
        manager,
        correlationId,
      );
    }
    const runInTx = async (tx: EntityManager) => {
      let reservations: InventoryReservation[] = [];
      if (tx.createQueryBuilder) {
        reservations = await tx
          .createQueryBuilder(InventoryReservation, 'res')
          .setLock('pessimistic_write')
          .where('res.orderId = :orderId', { orderId })
          .orderBy('res.id', 'ASC')
          .getMany();
      } else if (tx.find) {
        reservations = await tx.find(InventoryReservation, {
          where: { orderId },
        });
      }

      if (!reservations || reservations.length === 0) {
        return { consumedCount: 0 };
      }

      let consumedCount = 0;

      for (const res of reservations) {
        if (res.status === ReservationStatus.CONSUMED) {
          // Idempotencia: Si ya fue consumida previamente, continuar sin duplicar salida
          continue;
        }

        if (res.status === ReservationStatus.RELEASED) {
          throw new BadRequestException({
            success: false,
            error: {
              code: 'RESERVATION_ALREADY_RELEASED',
              message: `La reserva ${res.id} de la orden ${orderId} fue liberada previamente y no puede ser entregada`,
            },
          });
        }

        if (res.status === ReservationStatus.ACTIVE) {
          let inventory: Inventory | null = null;
          if (tx.createQueryBuilder) {
            inventory = await tx
              .createQueryBuilder(Inventory, 'inv')
              .setLock('pessimistic_write')
              .where('inv.id = :id', { id: res.inventoryId })
              .getOne();
          } else if (tx.findOne) {
            inventory = await tx.findOne(Inventory, {
              where: { id: res.inventoryId },
            });
          }

          let inventoryDetail: InventoryDetail | null = null;
          if (res.inventoryDetailId) {
            if (tx.createQueryBuilder) {
              inventoryDetail = await tx
                .createQueryBuilder(InventoryDetail, 'det')
                .setLock('pessimistic_write')
                .where('det.id = :id', { id: res.inventoryDetailId })
                .getOne();
            } else if (tx.findOne) {
              inventoryDetail = await tx.findOne(InventoryDetail, {
                where: { id: res.inventoryDetailId },
              });
            }
          }

          const stockBefore = inventory ? Number(inventory.stock || 0) : 0;

          if (inventory) {
            const currentReserved = Number(inventory.reserved || 0);
            inventory.reserved = Math.max(0, currentReserved - res.quantity);
            inventory.stock = Math.max(
              0,
              Number(inventory.stock || 0) - res.quantity,
            );
            await tx.save(Inventory, inventory);
          }

          if (inventoryDetail) {
            inventoryDetail.stock = Math.max(
              0,
              Number(inventoryDetail.stock || 0) - res.quantity,
            );
            await tx.save(InventoryDetail, inventoryDetail);
          }

          const stockAfter = inventory ? Number(inventory.stock || 0) : 0;

          res.status = ReservationStatus.CONSUMED;
          await tx.save(InventoryReservation, res);
          consumedCount++;

          const movement = tx.create(InventoryMovement, {
            type: MovementType.OUT,
            quantity: res.quantity,
            stockBefore,
            stockAfter,
            notes: `Consumo definitivo por entrega presencial en sucursal para orden ${orderId}${correlationId ? ` | CorrelationId: ${correlationId}` : ''}`,
            referenceId: orderId,
            channel: MovementChannel.TIENDA_FISICA,
            productId: res.productId,
          });
          await tx.save(InventoryMovement, movement);
        }
      }

      return { consumedCount };
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.orderRepository.manager.transaction(runInTx);
  }

  async checkAndReleaseExpiredReservations(
    manager?: EntityManager,
  ): Promise<{ cancelledOrdersCount: number }> {
    if (this.inventoryCoordinator) {
      return this.inventoryCoordinator.checkAndReleaseExpiredReservations(
        manager,
      );
    }
    const runInTx = async (tx: EntityManager) => {
      const now = new Date();

      // Consultar órdenes expiradas no terminales con bloqueo pesimista (Requerimientos 5 y 11)
      const expiredOrders = await tx
        .createQueryBuilder(Order, 'ord')
        .setLock('pessimistic_write')
        .where('ord.paymentDeadline IS NOT NULL')
        .andWhere('ord.paymentDeadline <= :now', { now })
        .andWhere('ord.status NOT IN (:...terminalStatuses)', {
          terminalStatuses: [OrderStatus.CANCELLED, OrderStatus.DELIVERED],
        })
        .getMany();

      let cancelledOrdersCount = 0;

      for (const expiredOrder of expiredOrders) {
        // Re-verificar PaymentStatus dentro de la transacción para evitar ejecuciones concurrentes
        const payment = await tx.findOne(Payment, {
          where: { orderId: expiredOrder.id },
        });
        if (payment && payment.status !== PaymentStatus.PENDING) {
          continue;
        }

        // Liberación idempotente de reservas de inventario
        await this.releaseOrderReservations(expiredOrder.id, tx);

        // Actualizar estado de orden a CANCELLED
        const statusBefore = expiredOrder.status;
        expiredOrder.status = OrderStatus.CANCELLED;
        await tx.save(Order, expiredOrder);

        // Actualizar estado de pago a CANCELLED
        if (payment) {
          payment.status = PaymentStatus.CANCELLED;
          await tx.save(Payment, payment);
        } else {
          await tx.update(
            Payment,
            { orderId: expiredOrder.id },
            { status: PaymentStatus.CANCELLED },
          );
        }

        // Historial obligatorio de cambio de estado (Requerimiento 2 y 6)
        const history = tx.create(OrderStatusHistory, {
          statusBefore,
          statusAfter: OrderStatus.CANCELLED,
          notes:
            'Cancelación automática por vencimiento de plazo de pago (paymentDeadline de 3 días)',
          changedById: null,
        });
        history.order = expiredOrder;
        await tx.save(OrderStatusHistory, history);

        cancelledOrdersCount++;
      }

      return { cancelledOrdersCount };
    };

    if (manager) {
      return runInTx(manager);
    }
    return this.orderRepository.manager.transaction(runInTx);
  }

  private checkAndEmitInventoryStockEvent(
    inventory: Inventory,
    productId: string,
  ): void {
    if (!this.inventoryEventsPublisher || !inventory) return;

    const currentStock = Number(inventory.stock ?? 0);
    const minStock = Number((inventory as any).minStock ?? 5);
    const targetProductId = productId || inventory.productId || inventory.id;

    if (currentStock <= 0) {
      this.inventoryEventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: targetProductId,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_OUT_OF_STOCK,
        }),
      );
    } else if (currentStock <= minStock) {
      this.inventoryEventsPublisher.publishInventoryStockEvent(
        new InventoryStockEvent({
          inventoryId: inventory.id,
          productId: targetProductId,
          currentStock,
          minStock,
          eventType: TECHNICAL_NOTIFICATION_EVENTS.INVENTORY_LOW_STOCK,
        }),
      );
    }
  }

  /**
   * Expone el estado compuesto de la orden, stock e información financiera del pago.
   * Sin ocultar discrepancias de pasarela ni simular reembolsos no consumados.
   */
  async getCompositeStatus(orderIdOrNumber: string): Promise<{
    orderId: string;
    orderNumber: string;
    orderStatus: OrderStatus;
    financialStatus:
      | 'UNPAID'
      | 'PAID'
      | 'REFUND_PENDING'
      | 'REFUNDED'
      | 'REFUND_FAILED'
      | 'VOIDED';
    stockStatus: 'RESTORED' | 'RESERVED' | 'DEDUCTED' | 'DELIVERED';
    requiresOperationalIntervention: boolean;
    summary: string;
    payment: {
      id?: string;
      status?: PaymentStatus;
      amount?: string;
      currency?: string;
      refundReference?: string | null;
      refundIdempotencyKey?: string | null;
      refundReason?: string | null;
      refundFailedReason?: string | null;
      refundedAt?: Date | null;
      refundPendingAt?: Date | null;
    } | null;
  }> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        orderIdOrNumber,
      );

    const order = await this.orderRepository.findOne({
      where: isUuid
        ? { id: orderIdOrNumber }
        : { orderNumber: orderIdOrNumber },
      relations: ['delivery'],
    });

    if (!order) {
      throw new NotFoundException(`Orden ${orderIdOrNumber} no encontrada`);
    }

    const payment = await this.orderRepository.manager
      .getRepository(Payment)
      .findOne({ where: { orderId: order.id } });

    let financialStatus:
      | 'UNPAID'
      | 'PAID'
      | 'REFUND_PENDING'
      | 'REFUNDED'
      | 'REFUND_FAILED'
      | 'VOIDED' = 'UNPAID';
    if (!payment) {
      financialStatus = 'UNPAID';
    } else if (payment.status === PaymentStatus.APPROVED) {
      financialStatus = 'PAID';
    } else if (payment.status === PaymentStatus.REFUND_PENDING) {
      financialStatus = 'REFUND_PENDING';
    } else if (payment.status === PaymentStatus.REFUNDED) {
      financialStatus = 'REFUNDED';
    } else if (payment.status === PaymentStatus.REFUND_FAILED) {
      financialStatus = 'REFUND_FAILED';
    } else if (payment.status === PaymentStatus.CANCELLED) {
      financialStatus = 'VOIDED';
    } else {
      financialStatus = 'UNPAID';
    }

    let stockStatus: 'RESTORED' | 'RESERVED' | 'DEDUCTED' | 'DELIVERED' =
      'DEDUCTED';
    if (order.status === OrderStatus.CANCELLED) {
      stockStatus = 'RESTORED';
    } else if (order.status === OrderStatus.DELIVERED) {
      stockStatus = 'DELIVERED';
    } else if (order.status === OrderStatus.PENDING && !payment) {
      stockStatus = 'RESERVED';
    } else {
      stockStatus = 'DEDUCTED';
    }

    const requiresOperationalIntervention =
      payment?.status === PaymentStatus.REFUND_FAILED ||
      (order.status === OrderStatus.CANCELLED &&
        payment?.status === PaymentStatus.APPROVED);

    let summary = `Orden ${order.orderNumber} en estado ${order.status}.`;
    if (order.status === OrderStatus.CANCELLED) {
      if (payment?.status === PaymentStatus.REFUND_FAILED) {
        summary = `Pedido cancelado y stock restablecido, pero el reembolso financiero falló (${payment.refundFailedReason || 'Error pasarela'}). Requiere intervención operativa.`;
      } else if (payment?.status === PaymentStatus.REFUND_PENDING) {
        summary = `Pedido cancelado y stock restablecido. Reembolso financiero en proceso de acreditación.`;
      } else if (payment?.status === PaymentStatus.REFUNDED) {
        summary = `Pedido cancelado, stock restablecido y reembolso procesado exitosamente.`;
      } else {
        summary = `Pedido cancelado y reservas/stock liberados sin afectación financiera.`;
      }
    }

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      financialStatus,
      stockStatus,
      requiresOperationalIntervention,
      summary,
      payment: payment
        ? {
            id: payment.id,
            status: payment.status,
            amount: payment.amount,
            currency: payment.currency,
            refundReference: payment.refundReference || null,
            refundIdempotencyKey: payment.refundIdempotencyKey || null,
            refundReason: payment.refundReason || null,
            refundFailedReason: payment.refundFailedReason || null,
            refundedAt: payment.refundedAt || null,
            refundPendingAt: payment.refundPendingAt || null,
          }
        : null,
    };
  }

  /**
   * Cambia la sucursal de retiro de un pedido antes de su preparación,
   * liberando reservas previas y aplicando una nueva verificación y reserva
   * de stock atómica sobre la nueva sucursal.
   */
  async changePickupBranch(
    orderIdentifier: string,
    newBranchId: string,
    actor?: any,
  ): Promise<Order> {
    return await this.orderRepository.manager.transaction(async (tx) => {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          orderIdentifier,
        );
      const whereClause = isUuid
        ? { id: orderIdentifier }
        : { orderNumber: orderIdentifier };

      const order = await tx.findOne(Order, {
        where: whereClause,
        lock: { mode: 'pessimistic_write' },
        relations: ['delivery', 'items'],
      });

      if (!order) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'Orden no encontrada para cambio de sucursal',
        });
      }

      if (order.deliveryMethod !== DeliveryMethod.PICKUP) {
        throw new BadRequestException({
          code: 'INVALID_DELIVERY_METHOD',
          message:
            'Solo se puede cambiar la sucursal en pedidos de retiro en tienda',
        });
      }

      if (
        order.status !== OrderStatus.NEW &&
        order.status !== OrderStatus.PENDING
      ) {
        throw new BadRequestException({
          code: 'ORDER_STATUS_NOT_MODIFIABLE',
          message: `No se puede cambiar la sucursal en estado terminal o avanzado (${order.status})`,
        });
      }

      const newBranch =
        (await tx.findOne(Branch, { where: { id: newBranchId } })) ||
        (await this.branchRepository.findOne({ where: { id: newBranchId } }));

      if (!newBranch) {
        throw new NotFoundException({
          code: 'BRANCH_NOT_FOUND',
          message: `Sucursal destino con ID ${newBranchId} no encontrada`,
        });
      }

      if (!newBranch.isActive || !newBranch.allowsPickup) {
        throw new ConflictException({
          code: 'BRANCH_NOT_AVAILABLE_FOR_PICKUP',
          message:
            'La nueva sucursal seleccionada no está activa o no permite retiros en tienda',
        });
      }

      // Revalidar stock y reservas sobre la nueva sucursal
      await this.releaseOrderReservations(order.id, tx);

      for (const item of order.items || []) {
        let detailInNewBranch: InventoryDetail | null = null;
        if (tx.createQueryBuilder) {
          detailInNewBranch = await tx
            .createQueryBuilder(InventoryDetail, 'det')
            .setLock('pessimistic_write')
            .where('det.sku = :sku AND det.branchId = :branchId', {
              sku: item.sku,
              branchId: newBranch.id,
            })
            .getOne();
        } else if (tx.findOne) {
          detailInNewBranch = await tx.findOne(InventoryDetail, {
            where: { sku: item.sku || '', branchId: newBranch.id },
          });
        }

        if (!detailInNewBranch) {
          throw new ConflictException({
            code: 'BRANCH_MISMATCH',
            message: `El producto ${item.product?.commercialName || item.sku || 'N/A'} no está ofertado en la nueva sucursal seleccionada`,
            details: {
              sku: item.sku,
              branchId: newBranch.id,
            },
          });
        }

        const netAvailable =
          detailInNewBranch.stock - Number(detailInNewBranch.minStock || 0);
        if (netAvailable < item.quantity) {
          throw new ConflictException({
            code: 'STOCK_CONFLICT',
            message: `Stock insuficiente en la nueva sucursal para ${item.sku}. Solicitado: ${item.quantity}, disponible: ${Math.max(0, netAvailable)}`,
            sku: item.sku,
            requested: item.quantity,
            available: Math.max(0, netAvailable),
          });
        }

        let inventory: Inventory | null = null;
        if (tx.findOne) {
          inventory = await tx.findOne(Inventory, {
            where: { id: detailInNewBranch.inventoryId },
          });
        }
        if (inventory) {
          inventory.reserved = Number(inventory.reserved || 0) + item.quantity;
          await tx.save(Inventory, inventory);

          const newRes = tx.create(InventoryReservation, {
            orderId: order.id,
            orderItemId: item.id,
            productId: item.product?.id || '',
            inventoryId: inventory.id,
            inventoryDetailId: detailInNewBranch.id,
            branchId: newBranch.id,
            sku: detailInNewBranch.sku,
            quantity: item.quantity,
            status: ReservationStatus.ACTIVE,
            expiresAt:
              order.paymentDeadline || new Date(Date.now() + 72 * 3600 * 1000),
          });
          await tx.save(InventoryReservation, newRes);
        }
      }

      if (order.delivery) {
        order.delivery.branch = newBranch;
        order.delivery.branchId = newBranch.id;
        order.delivery.branchName = newBranch.name;
        order.delivery.branchAddress = newBranch.address || null;
        order.delivery.branchPhone = newBranch.phone || null;
        await tx.save(OrderDelivery, order.delivery);
      }

      const schedule = 'Lunes a Viernes 08:00 - 17:00, Sábados 08:00 - 12:00';
      order.contactSnapshot = {
        ...(order.contactSnapshot || {}),
        pickupSnapshot: {
          branchId: newBranch.id,
          branchCode: newBranch.code,
          branchName: newBranch.name,
          branchAddress: newBranch.address || null,
          branchPhone: newBranch.phone || null,
          pickupSchedule: schedule,
        },
      };

      await tx.save(Order, order);
      return order;
    });
  }

  /**
   * Consulta el historial detallado de auditoría inmutable de una orden.
   * Permite búsqueda por orderNumber público, id interno (UUID) o correlationId.
   * Vincula pagos y movimientos de inventario bajo correlación unívoca,
   * enmascara PII sensible y valida estrictamente la autorización del solicitante.
   */
  async getAuditHistory(
    orderIdentifier: string,
    actor?: any,
    accessToken?: string,
  ): Promise<{
    orderId: string;
    orderNumber: string;
    currentStatus: OrderStatus;
    correlationId: string | null;
    history: Array<{
      id: string;
      statusBefore: OrderStatus | null;
      statusAfter: OrderStatus;
      changedById: string | null;
      changedByRole: string;
      notes: string | null;
      correlationId: string | null;
      changedAt: Date;
    }>;
    payment: {
      id: string;
      status: PaymentStatus;
      paymentMethod: PaymentMethod;
      amount: string;
      currency: string;
      externalReference: string | null;
      refundReference: string | null;
      refundIdempotencyKey: string | null;
      refundReason: string | null;
      refundFailedReason: string | null;
      approvedAt: Date | null;
      refundedAt: Date | null;
    } | null;
    inventoryMovements: Array<{
      id: string;
      type: MovementType;
      quantity: number;
      channel: MovementChannel;
      notes: string | null;
      referenceId: string | null;
      createdAt: Date;
    }>;
  }> {
    if (
      !orderIdentifier ||
      typeof orderIdentifier !== 'string' ||
      orderIdentifier.trim() === ''
    ) {
      throw new BadRequestException({
        code: 'ORDER_IDENTIFIER_REQUIRED',
        message: 'El identificador de orden es requerido',
      });
    }

    const trimmed = orderIdentifier.trim();
    let order: Order | null = null;
    let matchedCorrelationId: string | null = null;

    // 1. Búsqueda por UUID si cumple el formato
    if (this.isValidUuid(trimmed)) {
      order = await this.orderRepository.findOne({
        where: { id: trimmed },
        relations: ['statusHistory', 'customer', 'guestCustomer'],
      });
    }

    // 2. Búsqueda por orderNumber si no fue encontrado
    if (!order) {
      order = await this.orderRepository.findOne({
        where: { orderNumber: trimmed.toUpperCase() },
        relations: ['statusHistory', 'customer', 'guestCustomer'],
      });
    }

    // 3. Búsqueda por correlationId en OrderStatusHistory si no fue encontrado
    if (!order) {
      const historyRepo =
        this.orderRepository.manager.getRepository(OrderStatusHistory);
      const historyMatch = await historyRepo.findOne({
        where: { correlationId: trimmed },
        relations: ['order'],
      });

      if (historyMatch) {
        matchedCorrelationId = historyMatch.correlationId;
        const resolvedOrderId = historyMatch.order?.id;
        if (resolvedOrderId) {
          order = await this.orderRepository.findOne({
            where: { id: resolvedOrderId },
            relations: ['statusHistory', 'customer', 'guestCustomer'],
          });
        }
      }
    }

    // 4. Si aún no fue encontrado, buscar en Payment por externalReference
    if (!order) {
      const paymentRepo = this.orderRepository.manager.getRepository(Payment);
      const paymentMatch = await paymentRepo.findOne({
        where: { externalReference: trimmed },
      });
      if (paymentMatch && paymentMatch.orderId) {
        order = await this.orderRepository.findOne({
          where: { id: paymentMatch.orderId },
          relations: ['statusHistory', 'customer', 'guestCustomer'],
        });
      }
    }

    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: `No se encontró la orden ni registros de auditoría para la referencia '${trimmed}'`,
      });
    }

    // Autorización (Subtask 6)
    // Personal autorizado: ADMIN, CAJERO, BODEGA, o permiso orders:read
    const isStaff =
      actor &&
      (actor.role === 'ADMIN' ||
        actor.role === 'CAJERO' ||
        actor.role === 'BODEGA' ||
        (Array.isArray(actor.roles) &&
          (actor.roles.includes('ADMIN') ||
            actor.roles.includes('CAJERO') ||
            actor.roles.includes('BODEGA'))) ||
        (Array.isArray(actor.permissions) &&
          actor.permissions.includes('orders:read')));

    // Cliente propietario
    const isOwner =
      actor && actor.id && order.customerId && order.customerId === actor.id;

    // Invitado con token de acceso
    let isGuestAuthorized = false;
    if (!order.customerId && accessToken && order.guestOrderAccessTokenHash) {
      const tokenHash = crypto
        .createHash('sha256')
        .update(accessToken)
        .digest('hex');
      if (tokenHash === order.guestOrderAccessTokenHash) {
        isGuestAuthorized = true;
      }
    }

    if (!isStaff && !isOwner && !isGuestAuthorized) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_AUDIT_ACCESS',
        message:
          'No tiene autorización para visualizar el historial de auditoría de esta orden',
      });
    }

    // Consultar el historial completo con autor y ordenado cronológicamente
    const historyRepo =
      this.orderRepository.manager.getRepository(OrderStatusHistory);
    let historyEntries: OrderStatusHistory[] = [];
    if (typeof historyRepo.find === 'function') {
      historyEntries = await historyRepo.find({
        where: { order: { id: order.id } },
        relations: ['changedBy'],
        order: { changedAt: 'ASC' },
      });
    }

    // Consultar el pago asociado
    const paymentRepo = this.orderRepository.manager.getRepository(Payment);
    let payment: Payment | null = null;
    if (typeof paymentRepo.findOne === 'function') {
      payment = await paymentRepo.findOne({
        where: { orderId: order.id },
      });
    }

    // Consultar movimientos de inventario asociados
    const movementRepo =
      this.orderRepository.manager.getRepository(InventoryMovement);
    let movements: InventoryMovement[] = [];
    if (typeof movementRepo.find === 'function') {
      movements = await movementRepo.find({
        where: { referenceId: order.id },
        order: { createdAt: 'ASC' },
      });
    }

    // Sanitizar y enmascarar PII (Subtask 5)
    const sanitizedHistory = historyEntries.map((h) => ({
      id: h.id,
      statusBefore: h.statusBefore,
      statusAfter: h.statusAfter,
      changedById: isStaff ? h.changedById : null,
      changedByRole:
        (h.changedBy as any)?.role ||
        (Array.isArray(h.changedBy?.roles) && h.changedBy.roles[0]?.name) ||
        (h.changedById ? 'STAFF' : 'SYSTEM'),
      notes: maskSensitiveText(h.notes),
      correlationId: h.correlationId,
      changedAt: h.changedAt,
    }));

    const sanitizedMovements = movements.map((m) => ({
      id: m.id,
      type: m.type,
      quantity: Number(m.quantity),
      channel: m.channel,
      notes: maskSensitiveText(m.notes),
      referenceId: m.referenceId,
      createdAt: m.createdAt,
    }));

    const sanitizedPayment = payment
      ? {
          id: payment.id,
          status: payment.status,
          paymentMethod: payment.paymentMethod,
          amount: payment.amount,
          currency: payment.currency,
          externalReference: payment.externalReference || null,
          refundReference: payment.refundReference || null,
          refundIdempotencyKey: payment.refundIdempotencyKey || null,
          refundReason: maskSensitiveText(payment.refundReason),
          refundFailedReason: maskSensitiveText(payment.refundFailedReason),
          approvedAt: payment.approvedAt || null,
          refundedAt: payment.refundedAt || null,
        }
      : null;

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      currentStatus: order.status,
      correlationId:
        matchedCorrelationId ||
        sanitizedHistory.find((h) => h.correlationId)?.correlationId ||
        payment?.externalReference ||
        null,
      history: sanitizedHistory,
      payment: sanitizedPayment,
      inventoryMovements: sanitizedMovements,
    };
  }

  /**
   * Garantiza la inmutabilidad de los registros históricos impidiendo su modificación.
   */
  async updateStatusHistory(): Promise<never> {
    throw new MethodNotAllowedException(
      'El historial de auditoría de órdenes es estrictamente inmutable (append-only); las operaciones de actualización están prohibidas.',
    );
  }

  /**
   * Garantiza la inmutabilidad de los registros históricos impidiendo su eliminación física.
   */
  async deleteStatusHistory(): Promise<never> {
    throw new MethodNotAllowedException(
      'El historial de auditoría de órdenes es estrictamente inmutable (append-only); el borrado físico está prohibido.',
    );
  }

  async completeStorePickupOrder(
    orderIdOrNumber: string,
    options?: { changedById?: string; notes?: string },
    manager?: EntityManager,
  ): Promise<Order> {
    const runInTx = async (tx: EntityManager) => {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          orderIdOrNumber,
        );

      // 1. Bloqueo pesimista determinista sobre la orden
      let order: Order | null = null;
      try {
        const ordQb = tx.createQueryBuilder
          ? tx.createQueryBuilder(Order, 'ord')
          : null;
        if (ordQb && typeof ordQb.setLock === 'function') {
          ordQb.setLock('pessimistic_write');
          if (isUuid) {
            ordQb.where('ord.id = :id', { id: orderIdOrNumber });
          } else {
            ordQb.where('ord.orderNumber = :orderNumber', {
              orderNumber: orderIdOrNumber,
            });
          }
          if (typeof ordQb.leftJoinAndSelect === 'function') {
            ordQb.leftJoinAndSelect('ord.items', 'items');
          }
          order = await ordQb.getOne();
        } else if (typeof tx.findOne === 'function') {
          order = await tx.findOne(Order, {
            where: isUuid
              ? { id: orderIdOrNumber }
              : { orderNumber: orderIdOrNumber },
            relations: ['items'],
          });
        }
      } catch {
        if (typeof tx.findOne === 'function') {
          order = await tx.findOne(Order, {
            where: isUuid
              ? { id: orderIdOrNumber }
              : { orderNumber: orderIdOrNumber },
            relations: ['items'],
          });
        }
      }

      if (!order) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: `Pedido ${orderIdOrNumber} no encontrado`,
        });
      }

      // 2. Idempotencia: Si la orden ya se encuentra en estado DELIVERED, retornar respuesta exitosa de forma idempotente
      if (order.status === OrderStatus.DELIVERED) {
        return order;
      }

      // 3. Validación formal de la máquina de estados de dominio para retiro en tienda
      if (order.status !== OrderStatus.READY_FOR_PICKUP) {
        throw new BadRequestException({
          success: false,
          error: {
            code: 'INVALID_STATUS_TRANSITION',
            message:
              'Solo pedidos en estado READY_FOR_PICKUP pueden completarse para retiro en tienda',
            details: {
              currentStatus: order.status,
              requestedStatus: OrderStatus.DELIVERED,
            },
          },
        });
      }

      // 4. Adquirir y bloquear reservas asociadas en orden determinista (ORDER BY res.id ASC)
      let reservations: InventoryReservation[] = [];
      try {
        const resQb = tx.createQueryBuilder
          ? tx.createQueryBuilder(InventoryReservation, 'res')
          : null;
        if (resQb && typeof resQb.setLock === 'function') {
          reservations = await resQb
            .setLock('pessimistic_write')
            .where('res.orderId = :orderId', { orderId: order.id })
            .orderBy('res.id', 'ASC')
            .getMany();
        } else if (typeof tx.find === 'function') {
          reservations = await tx.find(InventoryReservation, {
            where: { orderId: order.id },
            order: { id: 'ASC' },
          });
        }
      } catch {
        if (typeof tx.find === 'function') {
          reservations = await tx.find(InventoryReservation, {
            where: { orderId: order.id },
            order: { id: 'ASC' },
          });
        }
      }

      const activeReservations = (reservations || []).filter(
        (r) => r.status === ReservationStatus.ACTIVE,
      );

      if (activeReservations.length === 0) {
        const consumedReservations = (reservations || []).filter(
          (r) => r.status === ReservationStatus.CONSUMED,
        );
        if (consumedReservations.length > 0) {
          return order;
        }
        throw new UnprocessableEntityException({
          code: 'NO_ACTIVE_RESERVATIONS',
          message:
            'No existen reservas activas asociadas al pedido para consumar la entrega',
        });
      }

      // 5. Exigir correspondencia estricta de cantidad con cada ítem del pedido
      const totalOrderedQty = (order.items || []).reduce(
        (sum, item) => sum + Number(item.quantity || 0),
        0,
      );
      const totalReservedQty = activeReservations.reduce(
        (sum, r) => sum + Number(r.quantity || 0),
        0,
      );

      if (
        order.items &&
        order.items.length > 0 &&
        totalOrderedQty !== totalReservedQty
      ) {
        throw new UnprocessableEntityException({
          code: 'RESERVATION_QUANTITY_MISMATCH',
          message: `Discrepancia de cantidades: el pedido requiere ${totalOrderedQty} unidades pero existen ${totalReservedQty} unidades reservadas`,
          details: { totalOrderedQty, totalReservedQty },
        });
      }

      // BE-FIX-INV-10: Bloquear recursos en orden canónico global (branchId -> inventoryId ASC -> detailId ASC)
      const pickupTargets: InventoryLockTarget[] = activeReservations.map(
        (r) => ({
          branchId: r.branchId ?? null,
          inventoryId: r.inventoryId,
          inventoryDetailId: r.inventoryDetailId ?? null,
          productVariantId: r.productVariantId ?? null,
        }),
      );

      const { inventories: lockedInvs, details: detailsMap } =
        await acquireCanonicalInventoryLocks(tx, pickupTargets);

      // 7. Decrementar stock físico una sola vez, emitir Kardex OUT y transicionar a CONSUMED
      for (const res of activeReservations) {
        const detail = res.inventoryDetailId
          ? detailsMap.get(res.inventoryDetailId)
          : null;
        const stockBefore = detail ? Number(detail.stock) : 0;

        if (detail) {
          if (Number(detail.stock) < res.quantity) {
            throw new ConflictException({
              code: 'INSUFFICIENT_STOCK',
              message: `Stock físico insuficiente para la variante ${res.productVariantId || res.sku || detail.id}`,
            });
          }
          detail.stock = Number(detail.stock) - res.quantity;
          await tx.save(InventoryDetail, detail);
        }

        // Sincronizar inventario padre
        if (res.inventoryId) {
          let inv: Inventory | null = lockedInvs.get(res.inventoryId) || null;
          if (!inv && typeof tx.findOne === 'function') {
            inv = await tx.findOne(Inventory, {
              where: { id: res.inventoryId },
            });
          }
          if (inv) {
            inv.stock = Math.max(0, Number(inv.stock || 0) - res.quantity);
            inv.reserved = Math.max(
              0,
              Number(inv.reserved || 0) - res.quantity,
            );
            await tx.save(Inventory, inv);
          }
        }

        // Registrar movimiento Kardex tipo OUT enlazado a la orden
        const movement = tx.create(InventoryMovement, {
          type: MovementType.OUT,
          quantity: res.quantity,
          stockBefore,
          stockAfter: detail
            ? Number(detail.stock)
            : Math.max(0, stockBefore - res.quantity),
          notes: `Consumo definitivo de reserva por entrega de retiro en tienda (${order.orderNumber})`,
          referenceId: order.id,
          channel: MovementChannel.TIENDA_FISICA,
          productId: res.productId,
          inventoryDetailId: res.inventoryDetailId,
        });
        await tx.save(InventoryMovement, movement);

        // Actualizar estado de la reserva a CONSUMED
        res.status = ReservationStatus.CONSUMED;
        await tx.save(InventoryReservation, res);
      }

      // 8. Actualizar orden a DELIVERED y registrar historial
      const oldStatus = order.status;
      order.status = OrderStatus.DELIVERED;

      const historyEntry = tx.create(OrderStatusHistory, {
        order,
        statusBefore: oldStatus,
        statusAfter: OrderStatus.DELIVERED,
        changedById: options?.changedById || null,
        notes:
          options?.notes ||
          'Entrega de retiro en tienda completada y reservas consumidas',
      });

      await tx.save(Order, order);
      await tx.save(OrderStatusHistory, historyEntry);

      return order;
    };

    const finalOrder = manager
      ? await runInTx(manager)
      : await withDeadlockRetry(() =>
          this.orderRepository.manager.transaction(runInTx),
        );

    // 9. Emitir evento de dominio solo si la transacción completó exitosamente
    const domainEvent = new OrderStatusChangedEvent({
      orderId: finalOrder.id,
      orderNumber: finalOrder.orderNumber,
      customerId: finalOrder.customerId ?? null,
      previousStatus: OrderStatus.READY_FOR_PICKUP,
      newStatus: OrderStatus.DELIVERED,
      changedById: options?.changedById || null,
    });
    this.eventsPublisher?.publishOrderStatusChanged(domainEvent);

    return finalOrder;
  }

  /**
   * BE-FIX-INV-05: Servicio transaccional para la cancelación segura e idempotente de pedidos de retiro en tienda.
   * Valida guardas de negocio (no permite cancelar si DELIVERED o reservas CONSUMED),
   * libera reservas activas transicionándolas a RELEASED, decrementa contadores reservados >= 0
   * y emite movimiento Kardex IN bajo bloqueo pesimista ordenado anti-deadlocks.
   */
  async cancelOrder(orderIdentifier: string, actor?: any, reason?: string) {
    const trimmed = (orderIdentifier || '').trim();
    const isUuid = this.isValidUuid(trimmed);
    const actorRole = this.resolveActorRole(actor);
    const actorId =
      actor?.id ??
      actor?.customerId ??
      actor?.userId ??
      (typeof actor === 'string' ? actor : null);

    return this.orderRepository.manager.transaction(async (tx) => {
      const lockedOrder = await tx.findOne(Order, {
        where: isUuid
          ? { id: trimmed }
          : { orderNumber: trimmed.toUpperCase() },
        lock: { mode: 'pessimistic_write' },
      });

      if (!lockedOrder) {
        throw new NotFoundException({
          success: false,
          code: 'ORDER_NOT_FOUND',
          message: 'El pedido solicitado no existe',
          error: {
            code: 'ORDER_NOT_FOUND',
            message: 'El pedido solicitado no existe',
          },
        });
      }

      this.validateCustomerOwnership(
        actorRole,
        actorId,
        lockedOrder.customerId,
      );

      const order =
        (await tx.findOne(Order, {
          where: { id: lockedOrder.id },
          relations: ['items', 'items.product', 'delivery', 'payment'],
        })) ?? lockedOrder;

      const orderBranchId = order.delivery?.branchId || null;
      const actorBranchId = actor?.branchId || actor?.assignedBranchId || null;
      this.validateBranchScope(actorRole, actorBranchId, orderBranchId);

      const effectiveActor = actor ?? { role: 'ADMIN' };
      if (!canCancelOrder(order, effectiveActor)) {
        throw new ConflictException({
          success: false,
          code: 'ORDER_CANNOT_BE_CANCELLED',
          message: 'El pedido no puede cancelarse en su estado actual',
          error: {
            code: 'ORDER_CANNOT_BE_CANCELLED',
            message: 'El pedido no puede cancelarse en su estado actual',
            details: {
              orderId: order.id,
              orderNumber: order.orderNumber,
              status: order.status,
              canCancel: false,
            },
          },
        });
      }

      const outcome = await this.getCancellationCoordinator().cancelOrder(
        order,
        tx,
        effectiveActor,
        reason,
      );

      return {
        ...outcome,
        canCancel: false,
      };
    });
  }

  async cancelStorePickupOrder(
    orderIdOrNumber: string,
    options?: { changedById?: string; notes?: string; actor?: any },
    manager?: EntityManager,
  ): Promise<Order> {
    const runInTx = async (tx: EntityManager) => {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          orderIdOrNumber,
        );

      // 1. Bloqueo pesimista determinista sobre la orden
      let order: Order | null = null;
      try {
        const ordQb = tx.createQueryBuilder
          ? tx.createQueryBuilder(Order, 'ord')
          : null;
        if (ordQb && typeof ordQb.setLock === 'function') {
          ordQb.setLock('pessimistic_write');
          if (isUuid) {
            ordQb.where('ord.id = :id', { id: orderIdOrNumber });
          } else {
            ordQb.where('ord.orderNumber = :orderNumber', {
              orderNumber: orderIdOrNumber,
            });
          }
          if (typeof ordQb.leftJoinAndSelect === 'function') {
            ordQb.leftJoinAndSelect('ord.items', 'items');
          }
          order = await ordQb.getOne();
        } else if (typeof tx.findOne === 'function') {
          order = await tx.findOne(Order, {
            where: isUuid
              ? { id: orderIdOrNumber }
              : { orderNumber: orderIdOrNumber },
            relations: ['items'],
          });
        }
      } catch {
        if (typeof tx.findOne === 'function') {
          order = await tx.findOne(Order, {
            where: isUuid
              ? { id: orderIdOrNumber }
              : { orderNumber: orderIdOrNumber },
            relations: ['items'],
          });
        }
      }

      if (!order) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: `Pedido ${orderIdOrNumber} no encontrado`,
        });
      }

      if (options?.actor) {
        const actorRole = this.resolveActorRole(options.actor);
        const actorId =
          options.actor?.id ??
          options.actor?.customerId ??
          options.actor?.userId ??
          options.changedById ??
          null;
        this.validateCustomerOwnership(actorRole, actorId, order.customerId);
      }

      if (order.status === OrderStatus.CANCELLED) {
        return order;
      }

      // 3. Guarda de negocio: Bloquear cancelaciones post-entrega (DELIVERED)
      if (order.status === OrderStatus.DELIVERED) {
        throw new ConflictException({
          code: 'ORDER_ALREADY_DELIVERED',
          message:
            'No es posible cancelar ni liberar inventario de un pedido ya entregado',
        });
      }

      // 4. Según paymentMethod: restituir stock físico (CARD) o liberar reservas (PAY_AT_STORE)
      const payment =
        order.payment ||
        (typeof tx.findOne === 'function'
          ? await tx.findOne(Payment, { where: { orderId: order.id } })
          : null);
      const isCard =
        (order as any).paymentMethod === PaymentMethod.CARD ||
        payment?.paymentMethod === PaymentMethod.CARD;

      if (isCard) {
        await this.restockCardOrder(
          order.id,
          { changedById: options?.changedById, notes: options?.notes },
          tx,
        );
      } else {
        await this.releaseOrderReservations(order.id, tx);
      }

      if (payment && payment.status === PaymentStatus.APPROVED) {
        payment.status = PaymentStatus.REFUND_PENDING;
        payment.refundPendingAt = new Date();
        payment.refundReference = null;
        payment.refundedAt = null;
        payment.refundIdempotencyKey =
          payment.refundIdempotencyKey || `ref-pickup-${order.id}`;
        payment.refundReason =
          options?.notes ||
          `Solicitud de reembolso por cancelación de retiro ${order.orderNumber || order.id}`;
        await tx.save(Payment, payment);
      } else if (typeof tx.update === 'function') {
        await tx.update(
          Payment,
          { orderId: order.id, status: PaymentStatus.PENDING },
          { status: PaymentStatus.CANCELLED },
        );
      }

      // 6. Transicionar estado a CANCELLED y registrar historial
      const oldStatus = order.status;
      order.status = OrderStatus.CANCELLED;

      const historyEntry = tx.create(OrderStatusHistory, {
        order,
        statusBefore: oldStatus,
        statusAfter: OrderStatus.CANCELLED,
        changedById: options?.changedById || null,
        notes:
          options?.notes ||
          'Cancelación de pedido de retiro en tienda y liberación de reservas',
      });

      await tx.save(Order, order);
      await tx.save(OrderStatusHistory, historyEntry);

      return order;
    };

    const finalOrder = manager
      ? await runInTx(manager)
      : await this.orderRepository.manager.transaction(runInTx);

    // 7. Emitir evento de dominio tras commit exitoso
    const domainEvent = new OrderStatusChangedEvent({
      orderId: finalOrder.id,
      orderNumber: finalOrder.orderNumber,
      customerId: finalOrder.customerId ?? null,
      previousStatus: OrderStatus.READY_FOR_PICKUP,
      newStatus: OrderStatus.CANCELLED,
      changedById: options?.changedById || null,
    });
    this.eventsPublisher?.publishOrderStatusChanged(domainEvent);

    return finalOrder;
  }

  async restockCardOrder(
    orderIdOrNumber: string,
    options?: { changedById?: string; notes?: string },
    manager?: EntityManager,
  ): Promise<{
    success: boolean;
    orderId: string;
    restockedCount: number;
    restockedQuantity: number;
    alreadyRestocked: boolean;
    movements: InventoryMovement[];
  }> {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        orderIdOrNumber,
      );

    const runInTx = async (tx: EntityManager) => {
      // 1. Obtener orden con bloqueo pesimista
      let order: Order | null = null;
      if (typeof tx.createQueryBuilder === 'function') {
        const ordQb = tx.createQueryBuilder(Order, 'ord');
        if (typeof ordQb.setLock === 'function') {
          ordQb.setLock('pessimistic_write');
        }
        if (isUuid) {
          ordQb.where('ord.id = :id', { id: orderIdOrNumber });
        } else {
          ordQb.where('ord.orderNumber = :orderNumber', {
            orderNumber: orderIdOrNumber,
          });
        }
        if (typeof ordQb.leftJoinAndSelect === 'function') {
          ordQb.leftJoinAndSelect('ord.items', 'items');
        }
        order = await ordQb.getOne();
      }
      if (!order && typeof tx.findOne === 'function') {
        order = await tx.findOne(Order, {
          where: isUuid
            ? { id: orderIdOrNumber }
            : { orderNumber: orderIdOrNumber },
          relations: ['items'],
        });
      }

      if (!order) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: `Orden ${orderIdOrNumber} no encontrada para restitución de stock`,
        });
      }

      // 2. Guarda: Bloquear cancelaciones post-entrega (DELIVERED)
      if (order.status === OrderStatus.DELIVERED) {
        throw new ConflictException({
          code: 'ORDER_ALREADY_DELIVERED',
          message:
            'No es posible restituir stock de una orden que ya fue entregada',
        });
      }

      // 3. Localizar movimientos OUT originales asociados a la orden
      let outMovements: InventoryMovement[] = [];
      if (typeof tx.createQueryBuilder === 'function') {
        const movQb = tx
          .createQueryBuilder(InventoryMovement, 'mov')
          .where('mov.referenceId = :refId', { refId: order.id })
          .andWhere('mov.type = :outType', { outType: MovementType.OUT });
        outMovements = await movQb.getMany();
      }
      if (outMovements.length === 0 && typeof tx.find === 'function') {
        outMovements = await tx.find(InventoryMovement, {
          where: {
            referenceId: order.id,
            type: MovementType.OUT,
          },
        });
      }

      if (!outMovements || outMovements.length === 0) {
        throw new BadRequestException({
          code: 'NO_OUT_MOVEMENTS_FOUND',
          message: `No se encontraron movimientos OUT de salida para restituir stock de la orden con tarjeta ${order.id}`,
        });
      }

      let restockedCount = 0;
      let restockedQuantity = 0;
      const compensatoryMovements: InventoryMovement[] = [];

      // 4. Procesar cada movimiento OUT
      for (const outMovement of outMovements) {
        // Verificar si ya existe movimiento compensatorio IN para este outMovement.id (Idempotencia estricta)
        let existingCompensatory: InventoryMovement | null = null;
        if (typeof tx.findOne === 'function') {
          existingCompensatory = await tx.findOne(InventoryMovement, {
            where: {
              referenceId: outMovement.id,
              type: MovementType.IN,
            },
          });
        }

        if (existingCompensatory) {
          continue; // Ya compensado, omitir para garantizar idempotencia
        }

        // Obtener el InventoryDetail asociado bajo bloqueo pesimista
        let detail: InventoryDetail | null = null;
        if (outMovement.inventoryDetailId) {
          if (typeof tx.createQueryBuilder === 'function') {
            const detQb = tx
              .createQueryBuilder(InventoryDetail, 'd')
              .where('d.id = :id', { id: outMovement.inventoryDetailId });
            if (typeof detQb.setLock === 'function') {
              detQb.setLock('pessimistic_write');
            }
            detail = await detQb.getOne();
          }
          if (!detail && typeof tx.findOne === 'function') {
            detail = await tx.findOne(InventoryDetail, {
              where: { id: outMovement.inventoryDetailId },
            });
          }
        }

        // Si el movimiento no tenía inventoryDetailId directo, intentar resolver por producto/inventario
        if (!detail && outMovement.productId) {
          if (typeof tx.createQueryBuilder === 'function') {
            const detQb = tx
              .createQueryBuilder(InventoryDetail, 'd')
              .innerJoin('d.inventory', 'inv')
              .where('inv.productId = :prodId', {
                prodId: outMovement.productId,
              });
            if (typeof detQb.setLock === 'function') {
              detQb.setLock('pessimistic_write');
            }
            detail = await detQb.getOne();
          }
        }

        if (detail) {
          const qty = Number(outMovement.quantity);
          const stockBefore = Number(detail.stock || 0);
          const stockAfter = stockBefore + qty;
          detail.stock = stockAfter;
          await tx.save(InventoryDetail, detail);

          // Sincronizar el inventario padre y producto
          await syncInventoryStockAndProduct(detail.inventoryId, tx);

          // Generar movimiento compensatorio IN enlazado inmutablemente al outMovement.id
          const compMovement = tx.create(InventoryMovement, {
            type: MovementType.IN,
            quantity: qty,
            stockBefore,
            stockAfter,
            notes: `Restitución de stock por cancelación de orden CARD (CANCEL_CARD_ORDER): outMovementId=${outMovement.id}`,
            referenceId: outMovement.id,
            channel: MovementChannel.ECOMMERCE,
            productId: outMovement.productId,
            inventoryDetailId: detail.id,
            createdById: options?.changedById || null,
          });

          const savedComp = await tx.save(InventoryMovement, compMovement);
          compensatoryMovements.push(savedComp);
          restockedCount++;
          restockedQuantity += qty;
        }
      }

      return {
        success: true,
        orderId: order.id,
        restockedCount,
        restockedQuantity,
        alreadyRestocked: restockedCount === 0 && outMovements.length > 0,
        movements: compensatoryMovements,
      };
    };

    return manager
      ? await runInTx(manager)
      : await this.orderRepository.manager.transaction(runInTx);
  }
}
