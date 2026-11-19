/**
 * CONTRATO DE DOMINIO ANALÍTICO: HECHOS DE VENTA NORMALIZADOS (SALES FACTS)
 *
 * Arquitectura de Capas de Datos y Transacciones POS / E-Commerce
 * Proyecto: Enterprise Digital Transform — Backend Core
 *
 * ============================================================================
 * 1. FUENTES DE VERDAD INMUTABLES Y MAPEO DE ENTIDADES TRANSACCIONALES AUDITADAS
 * ============================================================================
 *
 * El módulo analítico y el motor financiero consumen esta interfaz unificada
 * abstrayendo la procedencia de la venta (E-Commerce web/móvil vs. POS físico).
 *
 * Mapeo de Entidades Relacionales en PostgreSQL:
 * 1. `Order` (tabla 'orders'):
 *    - Representa la cabecera transaccional de venta.
 *    - Campos mapeados: `id` (sourceId), `orderNumber` (sourceNumber), `subtotal` (subtotalAmount),
 *      `discountTotal` (discountAmount), `totalAmount` (totalAmount), `customerId` (customerId).
 * 2. `Payment` (tabla 'payments') — REVENUE RECOGNITION GATE:
 *    - Constituye el evento financiero vinculante que devenga el ingreso (NIIF 15).
 *    - Solo pedidos con `payments.status = 'APPROVED'` y `orders.status NOT IN ('CANCELLED')` califican.
 *    - Campos mapeados: `transactionId` / `id` (transactionId), `approvedAt` (paidAt), `currency` (currency).
 * 3. `OrderItem` (tabla 'order_items'):
 *    - Detalle granular de renglones con snapshots congelados de catálogo.
 *    - Campos mapeados: `id` (lineId), `productId` (itemId), `quantity` (quantity),
 *      `unitPrice` (netUnitPriceSnapshot), `salePriceSnapshot` (listPriceSnapshot), `sku` (sku).
 * 4. `Branch` (tabla 'branches') & `OrderDelivery` (tabla 'order_deliveries'):
 *    - Determina la territorialidad y sucursal (`branch_id`).
 * 5. `Customer` (tabla 'customers') & `GuestCustomer` (tabla 'guest_customers'):
 *    - Atribución de lealtad y compradores registrados vs. invitados.
 *
 * ============================================================================
 * 2. REGLA ANTIMANIPULACIÓN Y TRATAMIENTO DE COSTOS FALTANTES
 * ============================================================================
 * - `channel`: Si el registro no tiene origen certificado, se asigna 'UNKNOWN' (prohibido falsear como ONLINE).
 * - `historicalCost`: Si `order_items` no congeló el costo de compra unitario, DEBE ser `null`.
 *   Prohibido asumir $0.00 conforme al dictamen de conciliación D-02.
 */

/**
 * Discriminador del sistema de origen transaccional.
 */
export enum SalesSourceType {
  /** Venta originada en la plataforma web / tienda virtual */
  ECOMMERCE = 'ECOMMERCE',
  /** Venta capturada en terminal de caja / punto de venta presencial */
  POS = 'POS',
}

/**
 * Canal de comercialización normalizado según la política antimanipulación.
 */
export enum SalesChannelType {
  /** Venta física presencial en sucursal o caja */
  PHYSICAL = 'PHYSICAL',
  /** Venta digital a través de canales web, app o e-commerce */
  ONLINE = 'ONLINE',
  /** Registro histórico o huérfano sin trazabilidad certificable */
  UNKNOWN = 'UNKNOWN',
}

/**
 * Clasificación de la naturaleza del ítem transaccionado.
 */
export enum SalesLineKind {
  /** Mercancía física sujeta a control de existencias e inventario */
  PRODUCT = 'PRODUCT',
  /** Concepto intangible (flete, instalación, garantía, servicio técnico) */
  SERVICE = 'SERVICE',
}

/**
 * Hecho de línea o renglón individual dentro de una venta normalizada.
 * Inmutable y desacoplado del esquema de base de datos relacional.
 */
export interface SalesLineFact {
  /** Identificador único del renglón en la fuente original */
  readonly lineId: string;

  /** Naturaleza del concepto facturado: PRODUCT (mercancía) o SERVICE (intangible) */
  readonly kind: SalesLineKind;

  /** Identificador UUID del producto o servicio (`productId` o `serviceId`) */
  readonly itemId: string;

  /** Código SKU inmutable congelado al momento de la venta */
  readonly sku: string | null;

  /** Nombre o descripción del ítem congelado al momento de la venta */
  readonly itemName?: string | null;

  /** Cantidad de unidades facturadas (entero o decimal para granel) */
  readonly quantity: number;

  /** Precio de lista original antes de descuentos (`salePriceSnapshot`) */
  readonly listPriceSnapshot?: number;

  /** Descuento unitario o prorrateado aplicado a este ítem */
  readonly discountSnapshot?: number;

  /** Precio unitario neto efectivo tras aplicar promociones (`unitPrice` / `netUnitPriceSnapshot`) */
  readonly netUnitPriceSnapshot: number;

  /** Subtotal del renglón: `quantity * netUnitPriceSnapshot` */
  readonly subtotalAmount: number;

  /**
   * Costo histórico unitario de adquisición congelado al momento de la venta (`unit_cost_snapshot`).
   *
   * REGLA CONTABLE ESTRICTA (Directriz D-02):
   * Si la fuente no congeló el costo histórico, este campo DEBE ser estrictamente `null`.
   * Queda prohibido asumir costo cero ($0.00) para evitar márgenes ficticios del 100%.
   */
  readonly historicalCost: number | null;
}

/**
 * Hecho atómico de venta normalizado (Sales Fact) para el Data Warehouse y Analítica.
 *
 * Representa una transacción comercial devengada y validada contablemente,
 * unificando ventas procedentes de E-commerce y terminales POS.
 */
export interface SalesFact {
  /**
   * Identificador único de la transacción contable o cobro aprobado.
   * Proviene de `payments.transaction_id` o `payments.id`.
   */
  readonly transactionId: string;

  /**
   * Sistema transaccional de origen (ECOMMERCE o POS).
   */
  readonly sourceType: SalesSourceType;

  /**
   * Identificador único de la orden o venta en la fuente emisora (`orders.id` o `pos_sales.id`).
   */
  readonly sourceId: string;

  /**
   * Número de orden, ticket o folio comercial visible para el cliente (ej. `orders.order_number`).
   */
  readonly sourceNumber?: string;

  /**
   * Momento exacto de captura contable y aprobación del pago en UTC.
   * Proviene de `payments.approved_at` (o instante de corte vinculante).
   * Determina la imputación temporal en los gráficos y métricas del Dashboard.
   */
  readonly paidAt: Date;

  /**
   * Canal de venta auditado: PHYSICAL, ONLINE o UNKNOWN.
   */
  readonly channel: SalesChannelType;

  /**
   * Sucursal física asociada a la venta (caja emisora en POS o sucursal de pickup en E-commerce).
   * `null` para ventas web de despacho nacional sin sucursal asignada.
   */
  readonly branchId: string | null;

  /**
   * Identificador UUID del cliente registrado (`orders.customer_id`).
   * `null` si la venta fue realizada por un cliente invitado o anónimo de caja.
   */
  readonly customerId: string | null;

  /**
   * Código de moneda ISO 4217 de la transacción (ej. 'USD').
   */
  readonly currency: string;

  /**
   * Importe bruto de catálogo antes de descuentos y fletes: sumatoria de precios de lista.
   */
  readonly subtotalAmount: number;

  /**
   * Total de deducciones y promociones otorgadas (a nivel de ítem y de orden general).
   */
  readonly discountAmount: number;

  /**
   * Débito fiscal / Impuesto al Valor Agregado imputado (ej. 13% IVA en El Salvador).
   * Calculado o registrado contablemente.
   */
  readonly taxAmount: number;

  /**
   * Monto transaccional total efectivamente cobrado y pagado por el cliente (`Cash Inflow`).
   * Incluye mercancía neta, delivery y tributos: `orders.total_amount` o `payments.amount`.
   */
  readonly totalAmount: number;

  /**
   * Ingreso neto devengado para el Estado de Resultados (P&L):
   * Excluye impuestos trasladados (IVA 13%) y costos de flete tercerizados.
   * $\text{netRevenueAmount} = \frac{\text{totalAmount} - \text{deliveryCost}}{1.13}$
   */
  readonly netRevenueAmount: number;

  /**
   * Desglose inmutable de renglones o líneas de venta asociadas.
   */
  readonly lines: ReadonlyArray<SalesLineFact>;

  /**
   * Metadatos adicionales de auditoría (método de pago, pasarela, identificador de caja, etc.).
   */
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/**
 * Opciones para la validación de integridad de un SalesFact.
 */
export interface ValidateSalesFactOptions {
  /**
   * Permite montos negativos si se trata de un reembolso, reverso contable o ajuste.
   * Si fact.metadata?.isRefund === true, se habilita automáticamente.
   */
  readonly allowNegativeAmounts?: boolean;
}

/**
 * Validador de integridad para garantizar que un SalesFact cumpla las reglas de negocio.
 */
export function validateSalesFactIntegrity(
  fact: SalesFact,
  options: ValidateSalesFactOptions = {},
): {
  readonly isValid: boolean;
  readonly errors: ReadonlyArray<string>;
} {
  const errors: string[] = [];

  if (!fact.transactionId || fact.transactionId.trim() === '') {
    errors.push('transactionId no puede estar vacío');
  }

  if (!fact.sourceId || fact.sourceId.trim() === '') {
    errors.push('sourceId no puede estar vacío');
  }

  if (!fact.paidAt || isNaN(fact.paidAt.getTime())) {
    errors.push('paidAt debe ser una fecha UTC válida');
  }

  if (!Object.values(SalesSourceType).includes(fact.sourceType)) {
    errors.push(`sourceType inválido: ${String(fact.sourceType)}`);
  }

  if (!Object.values(SalesChannelType).includes(fact.channel)) {
    errors.push(`channel inválido: ${String(fact.channel)}`);
  }

  const isRefundOrAdjustment =
    options.allowNegativeAmounts === true || fact.metadata?.isRefund === true;

  if (!isRefundOrAdjustment) {
    if (fact.totalAmount < 0) {
      errors.push('totalAmount no puede ser negativo');
    }

    if (fact.subtotalAmount < 0) {
      errors.push('subtotalAmount no puede ser negativo');
    }

    if (fact.discountAmount < 0) {
      errors.push('discountAmount no puede ser negativo');
    }
  }

  if (!fact.lines || fact.lines.length === 0) {
    errors.push('SalesFact debe contener al menos una línea en lines[]');
  } else {
    fact.lines.forEach((line, index) => {
      if (!line.itemId || line.itemId.trim() === '') {
        errors.push(`lines[${index}].itemId no puede estar vacío`);
      }
      if (!isRefundOrAdjustment && line.quantity <= 0) {
        errors.push(`lines[${index}].quantity debe ser mayor que cero`);
      } else if (isRefundOrAdjustment && line.quantity === 0) {
        errors.push(`lines[${index}].quantity no puede ser cero`);
      }
      if (!isRefundOrAdjustment && line.netUnitPriceSnapshot < 0) {
        errors.push(
          `lines[${index}].netUnitPriceSnapshot no puede ser negativo`,
        );
      }
      if (!Object.values(SalesLineKind).includes(line.kind)) {
        errors.push(`lines[${index}].kind inválido: ${String(line.kind)}`);
      }
    });
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}
