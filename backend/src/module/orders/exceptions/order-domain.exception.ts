import { HttpException, HttpStatus } from '@nestjs/common';
import {
  OrderErrorCode,
  ORDER_ERROR_HTTP_STATUS_MAP,
} from '../enums/order-error-code.enum';
import { OrderStatus } from '../enums/order-status.enum';

export interface OrderItemErrorDetail {
  productId?: string;
  variantId?: string;
  itemId?: string;
  sku?: string;
  productName?: string;
  requestedQuantity?: number;
  availableStock?: number;
  cartPrice?: number | string;
  currentPrice?: number | string;
  [key: string]: any;
}

/**
 * Excepción estándar de dominio para errores del módulo de órdenes.
 * Garantiza respuestas homogéneas para Web Frontend y POS, aplicando
 * sanitización de seguridad y exclusión estricta de trazas internas o SQL.
 */
export class OrderDomainException extends HttpException {
  public readonly errorCode: OrderErrorCode;
  public readonly isAuthorized: boolean;

  constructor(
    errorCode: OrderErrorCode,
    message: string,
    statusOverride?: HttpStatus,
    rawDetails?: any,
    isAuthorized: boolean = true,
  ) {
    const statusCode =
      statusOverride ??
      ORDER_ERROR_HTTP_STATUS_MAP[errorCode] ??
      HttpStatus.BAD_REQUEST;

    const sanitizedDetails = OrderDomainException.sanitizeDetails(
      rawDetails,
      isAuthorized,
    );

    super(
      {
        success: false,
        error: {
          code: errorCode,
          message,
          ...(sanitizedDetails !== undefined
            ? { details: sanitizedDetails }
            : {}),
        },
      },
      statusCode,
    );

    this.errorCode = errorCode;
    this.isAuthorized = isAuthorized;
  }

  /**
   * Sanitiza los detalles técnicos. Si el cliente no posee autorización completa,
   * elimina identificadores internos como itemId y variantId para evitar enumeración.
   * Siempre excluye trazas de pila (stacks) y consultas SQL.
   */
  public static sanitizeDetails(details: any, isAuthorized: boolean): any {
    if (details === undefined || details === null) {
      return undefined;
    }

    if (typeof details !== 'object') {
      return details;
    }

    let cloned = JSON.parse(JSON.stringify(details));

    // Exclusión incondicional de trazas internas y SQL
    if ('stack' in cloned) {
      delete cloned.stack;
    }
    if ('sql' in cloned) {
      delete cloned.sql;
    }
    if ('query' in cloned) {
      delete cloned.query;
    }

    // Si no está autorizado, eliminar o enmascarar itemId y variantId
    if (!isAuthorized) {
      if (Array.isArray(cloned)) {
        cloned = cloned.map((item) =>
          this.stripInternalIdentifiers(item, false),
        );
      } else if (Array.isArray(cloned.items)) {
        cloned.items = cloned.items.map((item: any) =>
          this.stripInternalIdentifiers(item, false),
        );
      } else {
        cloned = this.stripInternalIdentifiers(cloned, false);
      }
    }

    return cloned;
  }

  private static stripInternalIdentifiers(
    obj: any,
    isAuthorized: boolean,
  ): any {
    if (!obj || typeof obj !== 'object') return obj;
    if (!isAuthorized) {
      delete obj.itemId;
      delete obj.variantId;
      delete obj.inventoryDetailId;
      delete obj.inventoryId;
    }
    return obj;
  }

  // --- Constructores Factory de Errores de Dominio ---

  public static stockConflict(
    items: OrderItemErrorDetail[] | any,
    isAuthorized: boolean = true,
    message = 'Stock insuficiente para uno o más productos solicitados',
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.STOCK_CONFLICT,
      message,
      HttpStatus.CONFLICT,
      Array.isArray(items) ? { items } : items,
      isAuthorized,
    );
  }

  public static priceChanged(
    items: OrderItemErrorDetail[] | any,
    isAuthorized: boolean = true,
    message = 'El precio de uno o más productos ha variado respecto a su carrito',
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.PRICE_CHANGED,
      message,
      HttpStatus.CONFLICT,
      Array.isArray(items) ? { items } : items,
      isAuthorized,
    );
  }

  public static branchMismatch(
    details: any,
    isAuthorized: boolean = true,
    message = 'Uno o más productos no pertenecen o no están disponibles en la sucursal seleccionada',
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.BRANCH_MISMATCH,
      message,
      HttpStatus.CONFLICT,
      details,
      isAuthorized,
    );
  }

  public static paymentFailed(
    message = 'El pago fue rechazado por la pasarela de pagos',
    details?: any,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.PAYMENT_FAILED,
      message,
      HttpStatus.UNPROCESSABLE_ENTITY,
      details,
      true,
    );
  }

  public static cannotCancelTerminalOrder(
    orderNumber: string,
    currentStatus: OrderStatus,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.CANNOT_CANCEL_TERMINAL_ORDER,
      `No se puede cancelar la orden ${orderNumber} porque se encuentra en estado terminal '${currentStatus}'`,
      HttpStatus.CONFLICT,
      { orderNumber, currentStatus },
      true,
    );
  }

  public static orderStatusNotModifiable(
    orderNumber: string,
    currentStatus: OrderStatus,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.ORDER_STATUS_NOT_MODIFIABLE,
      `La orden ${orderNumber} se encuentra en estado terminal '${currentStatus}' y no admite más transiciones`,
      HttpStatus.CONFLICT,
      { orderNumber, currentStatus },
      true,
    );
  }

  public static forbiddenRoleTransition(
    message = 'El rol del usuario no tiene autorización para realizar la transición solicitada',
    details?: any,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.FORBIDDEN_ROLE_TRANSITION,
      message,
      HttpStatus.FORBIDDEN,
      details,
      true,
    );
  }

  public static forbiddenBranchMismatch(
    message = 'No tiene autorización para interactuar con pedidos asignados a otra sucursal',
    details?: any,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.FORBIDDEN_BRANCH_MISMATCH,
      message,
      HttpStatus.FORBIDDEN,
      details,
      true,
    );
  }

  public static forbiddenCustomerMismatch(
    message = 'No tiene autorización para acceder o modificar pedidos pertenecientes a otro cliente',
    details?: any,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.FORBIDDEN_CUSTOMER_MISMATCH,
      message,
      HttpStatus.FORBIDDEN,
      details,
      true,
    );
  }

  public static orderNotFound(identifier: string): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.ORDER_NOT_FOUND,
      `Orden no encontrada para el identificador '${identifier}'`,
      HttpStatus.NOT_FOUND,
      { identifier },
      true,
    );
  }

  public static branchNotAvailableForPickup(
    branchNameOrId: string,
    details?: any,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.BRANCH_NOT_AVAILABLE_FOR_PICKUP,
      `La sucursal '${branchNameOrId}' no se encuentra activa o no está habilitada para retiro en tienda`,
      HttpStatus.UNPROCESSABLE_ENTITY,
      details,
      true,
    );
  }

  public static validationError(
    message = 'Los datos proporcionados en la solicitud son inválidos',
    details?: any,
  ): OrderDomainException {
    return new OrderDomainException(
      OrderErrorCode.VALIDATION_ERROR,
      message,
      HttpStatus.UNPROCESSABLE_ENTITY,
      details,
      true,
    );
  }
}

