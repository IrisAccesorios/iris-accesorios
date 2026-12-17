import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DeliveryType } from '../../../orders/enums/delivery-type.enum';
import { PaymentMethod } from '../../enums/payment-method.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { WompiConfigService } from '../config/wompi-config.service';
import { parseStrictEnvBoolean } from '../config/wompi-env.validators';

/**
 * Taxonomía objetivo de métodos de pago para el canal Ecommerce tras la migración BE-WOMPI-06.
 * Mantiene `CARD` únicamente como valor histórico de solo lectura y reserva `WOMPI`
 * como único método online habilitado para nuevas compras.
 */
export enum TargetEcommercePaymentMethod {
  WOMPI = 'WOMPI',
  PAY_AT_STORE = 'PAY_AT_STORE',
  CARD = 'CARD',
}

export interface EcommercePaymentMethodPolicyOptions {
  /**
   * Indica si el negocio (Iris) autoriza temporalmente `PAY_AT_STORE`.
   * Cuando está habilitado, solo puede usarse con `STORE_PICKUP`.
   */
  allowPayAtStore?: boolean;
  /**
   * Permite sobreescribir el feature flag `WOMPI_ENABLED` en pruebas unitarias aisladas.
   */
  wompiEnabled?: boolean;
}

export interface HistoricalPaymentReadView {
  paymentMethod: string;
  status: PaymentStatus;
  amount: string;
  currency: string;
  isHistoricalReadOnly: boolean;
  requiresWompiSync: boolean;
  cardLastFour: string | null;
  cardBrand: string | null;
}

/**
 * Política de dominio desacoplada para validar métodos de pago del canal Ecommerce.
 * Lista para enchufarse en `OrdersService` / `OrderPricingService` en BE-WOMPI-13
 * sin acoplarse al canal POS (`PosPaymentMethod`).
 *
 * Regla de fallo seguro:
 * - Si `WOMPI_ENABLED=false`, rechaza `WOMPI` como no disponible y mantiene
 *   bloqueado `CARD` de forma permanente (nunca vuelve a aprobar `CARD` simulado).
 */
@Injectable()
export class EcommercePaymentMethodPolicy {
  private readonly allowPayAtStoreFlag: boolean;
  private readonly wompiEnabledFlag: boolean;

  constructor(
    @Optional()
    private readonly configService?: ConfigService,
    @Optional()
    private readonly wompiConfigService?: WompiConfigService,
  ) {
    if (this.wompiConfigService) {
      this.allowPayAtStoreFlag = this.wompiConfigService.isPayAtStoreEnabled();
      this.wompiEnabledFlag = this.wompiConfigService.isEnabled();
      return;
    }

    const rawPayAtStore =
      this.configService?.get<unknown>('ECOMMERCE_PAY_AT_STORE_ENABLED') ??
      this.configService?.get<unknown>('ECOMMERCE_ALLOW_PAY_AT_STORE');
    const parsedPayAtStore = parseStrictEnvBoolean(rawPayAtStore, false);
    this.allowPayAtStoreFlag =
      typeof parsedPayAtStore === 'boolean' ? parsedPayAtStore : false;

    const rawWompiEnabled = this.configService?.get<unknown>('WOMPI_ENABLED');
    const parsedWompiEnabled = parseStrictEnvBoolean(rawWompiEnabled, false);
    this.wompiEnabledFlag =
      typeof parsedWompiEnabled === 'boolean' ? parsedWompiEnabled : false;
  }

  public isWompiEnabled(
    options?: EcommercePaymentMethodPolicyOptions,
  ): boolean {
    if (options?.wompiEnabled !== undefined) {
      return options.wompiEnabled;
    }
    return this.wompiEnabledFlag;
  }

  public isPayAtStoreAuthorized(
    options?: EcommercePaymentMethodPolicyOptions,
  ): boolean {
    if (options?.allowPayAtStore !== undefined) {
      return options.allowPayAtStore;
    }
    return this.allowPayAtStoreFlag;
  }

  public getAvailableMethodsForDelivery(
    deliveryType: DeliveryType | 'HOME_DELIVERY' | 'STORE_PICKUP',
    options?: EcommercePaymentMethodPolicyOptions,
  ): Array<
    | TargetEcommercePaymentMethod.WOMPI
    | TargetEcommercePaymentMethod.PAY_AT_STORE
  > {
    const methods: Array<
      | TargetEcommercePaymentMethod.WOMPI
      | TargetEcommercePaymentMethod.PAY_AT_STORE
    > = [];

    if (this.isWompiEnabled(options)) {
      methods.push(TargetEcommercePaymentMethod.WOMPI);
    }

    if (
      deliveryType === DeliveryType.STORE_PICKUP &&
      this.isPayAtStoreAuthorized(options)
    ) {
      methods.push(TargetEcommercePaymentMethod.PAY_AT_STORE);
    }

    return methods;
  }

  /**
   * Determina si un método persistido corresponde a un registro histórico de solo lectura.
   */
  public isHistoricalReadOnlyMethod(
    method: string | null | undefined,
  ): boolean {
    return (
      String(method || '')
        .trim()
        .toUpperCase() === PaymentMethod.CARD
    );
  }

  /**
   * Indica si el método requiere orquestación con Wompi El Salvador.
   */
  public requiresOnlineGateway(method: string | null | undefined): boolean {
    return (
      String(method || '')
        .trim()
        .toUpperCase() === TargetEcommercePaymentMethod.WOMPI
    );
  }

  /**
   * Valida si un método de pago está permitido para una nueva compra Ecommerce
   * según el canal, el feature flag `WOMPI_ENABLED`, la modalidad de entrega y
   * la autorización de `PAY_AT_STORE`.
   */
  public assertAllowedForNewCheckout(
    method: string | null | undefined,
    deliveryType: DeliveryType | 'HOME_DELIVERY' | 'STORE_PICKUP',
    options?: EcommercePaymentMethodPolicyOptions,
  ):
    | TargetEcommercePaymentMethod.WOMPI
    | TargetEcommercePaymentMethod.PAY_AT_STORE {
    const normalized = String(method || '')
      .trim()
      .toUpperCase();

    if (normalized === TargetEcommercePaymentMethod.CARD) {
      throw new BadRequestException({
        code: 'HISTORICAL_PAYMENT_METHOD_DEPRECATED',
        message:
          'El método de pago CARD es histórico de solo lectura y está deshabilitado permanentemente para nuevas compras en Ecommerce.',
      });
    }

    if (normalized === TargetEcommercePaymentMethod.WOMPI) {
      if (!this.isWompiEnabled(options)) {
        throw new BadRequestException({
          code: 'WOMPI_PAYMENT_DISABLED',
          message:
            'El pago en línea con Wompi está deshabilitado temporalmente (WOMPI_ENABLED=false).',
        });
      }
      return TargetEcommercePaymentMethod.WOMPI;
    }

    if (normalized === TargetEcommercePaymentMethod.PAY_AT_STORE) {
      if (deliveryType === DeliveryType.HOME_DELIVERY) {
        throw new BadRequestException({
          code: 'INVALID_PAYMENT_COMBINATION',
          message:
            'El método PAY_AT_STORE está bloqueado para entregas a domicilio (HOME_DELIVERY); solo se admite en STORE_PICKUP.',
        });
      }

      if (!this.isPayAtStoreAuthorized(options)) {
        throw new BadRequestException({
          code: 'PAY_AT_STORE_DISABLED_BY_POLICY',
          message:
            'El método PAY_AT_STORE no está autorizado actualmente para nuevas compras Ecommerce.',
        });
      }

      return TargetEcommercePaymentMethod.PAY_AT_STORE;
    }

    throw new BadRequestException({
      code: 'UNSUPPORTED_ECOMMERCE_PAYMENT_METHOD',
      message: `El método de pago '${method || ''}' no está soportado para nuevas compras en Ecommerce. Único método online permitido: WOMPI.`,
    });
  }

  /**
   * Proyecta de forma pura e inmutable la vista de lectura de un pago histórico
   * (incluyendo órdenes legadas con `PaymentMethod.CARD`) sin alterar su estado
   * ni disparar llamadas a Wompi.
   */
  public toReadOnlyOrderPaymentView(payment: {
    paymentMethod: PaymentMethod | string;
    status: PaymentStatus;
    amount: string;
    currency?: string | null;
    cardLastFour?: string | null;
    cardBrand?: string | null;
  }): HistoricalPaymentReadView {
    const isHistorical = this.isHistoricalReadOnlyMethod(payment.paymentMethod);

    return Object.freeze({
      paymentMethod: String(payment.paymentMethod),
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency || 'USD',
      isHistoricalReadOnly: isHistorical,
      requiresWompiSync: this.requiresOnlineGateway(payment.paymentMethod),
      cardLastFour: payment.cardLastFour ?? null,
      cardBrand: payment.cardBrand ?? null,
    });
  }
}
