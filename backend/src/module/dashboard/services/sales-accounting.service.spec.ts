import {
  SalesAccountingService,
  mapRefundToSalesFact,
  resolveSalesChannel,
  partitionSalesLinesByInventoryImpact,
  validateHistoricalSoftDelete,
  aggregateSalesFacts,
} from './sales-accounting.service';
import {
  SalesChannelType,
  SalesLineKind,
  SalesSourceType,
} from '../interfaces/sales-fact.interface';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';
import {
  IdempotencyTracker,
  RawOrderInput,
  RawPaymentInput,
  mapOrderToSalesFact,
} from '../mappers/sales-fact.mapper';

describe('SalesAccountingService - Auditoría Contable, Reversos, Canales y Soft-Delete', () => {
  let service: SalesAccountingService;

  beforeEach(() => {
    service = new SalesAccountingService();
  });

  const baseMockOrder: RawOrderInput = {
    id: 'ord-uuid-001',
    orderNumber: 'A7K29P4Q',
    subtotal: '100.00',
    discountTotal: '10.00',
    deliveryCost: '5.00',
    totalAmount: '95.00',
    status: OrderStatus.DELIVERED,
    customerId: 'cust-uuid-100',
    createdAt: new Date('2026-10-01T10:00:00.000Z'),
    delivery: {
      branchId: 'branch-uuid-san-salvador',
      deliveryType: 'PICKUP',
    },
    items: [
      {
        id: 'line-item-1',
        productId: 'prod-uuid-10',
        quantity: 1,
        unitPrice: 50.0,
        subtotal: 50.0,
        sku: 'P-10-M',
        itemName: 'Pantalón Casual',
      },
      {
        id: 'line-item-2',
        productId: 'prod-uuid-20',
        quantity: 2,
        unitPrice: 20.0,
        subtotal: 40.0,
        sku: 'P-20-L',
        itemName: 'Camiseta Básica',
      },
    ],
  };

  const baseApprovedPayment: RawPaymentInput = {
    id: 'pay-uuid-001',
    orderId: 'ord-uuid-001',
    status: PaymentStatus.APPROVED,
    amount: '95.00',
    currency: 'USD',
    transactionId: 'gw-tx-unique-999',
    approvedAt: new Date('2026-10-01T10:05:00.000Z'),
  };

  // =========================================================================
  // 1. TRATAMIENTO CONTABLE DE REVERSOS Y REEMBOLSOS (REFUNDS)
  // =========================================================================
  describe('1. Tratamiento Contable de Reversos y Reembolsos (Refunds)', () => {
    it('debe modelar el reembolso como un SalesFact negativo trazado en la fecha del reverso (refundedAt)', () => {
      const refundDate = new Date('2026-10-15T16:00:00.000Z');
      const refundedPayment: RawPaymentInput = {
        ...baseApprovedPayment,
        status: PaymentStatus.REFUNDED,
        refundedAt: refundDate,
      };

      const refundFact = service.processRefund(baseMockOrder, refundedPayment, {
        refundAmount: '95.00',
        refundApprovedAt: refundDate,
        refundReason: 'Devolución de cliente por talla',
      });

      expect(refundFact).not.toBeNull();
      expect(refundFact!.totalAmount).toBe(-95.0);
      expect(refundFact!.netRevenueAmount).toBeLessThan(0);
      expect(refundFact!.taxAmount).toBeLessThan(0);
      // Imputación temporal en la fecha del reverso, NO en la fecha de la orden original
      expect(refundFact!.paidAt).toEqual(refundDate);
      expect(refundFact!.metadata?.isRefund).toBe(true);
      expect(refundFact!.metadata?.originalTransactionId).toBe(
        'gw-tx-unique-999',
      );
      expect(refundFact!.metadata?.refundReason).toBe(
        'Devolución de cliente por talla',
      );
    });

    it('debe calcular exactamente los montos negativos con IVA (13%) usando Decimal.js', () => {
      const refundDate = new Date('2026-10-15T16:00:00.000Z');
      const refundFact = mapRefundToSalesFact(
        baseMockOrder,
        baseApprovedPayment,
        {
          refundAmount: '113.00',
          refundApprovedAt: refundDate,
          taxRate: 0.13,
        },
      );

      expect(refundFact).not.toBeNull();
      expect(refundFact!.totalAmount).toBe(-113.0);
      // Base imponible: -113 / 1.13 = -100.00
      expect(refundFact!.netRevenueAmount).toBe(-100.0);
      // Débito fiscal IVA deducible: -113 - (-100) = -13.00
      expect(refundFact!.taxAmount).toBe(-13.0);
    });

    it('debe evitar restar dos veces en períodos erróneos (Principio de Devengo)', () => {
      // Venta original devengada el 1 de Octubre (Período A)
      const originalSaleFact = mapOrderToSalesFact(
        baseMockOrder,
        baseApprovedPayment,
      );
      expect(originalSaleFact).not.toBeNull();
      expect(originalSaleFact!.paidAt).toEqual(
        new Date('2026-10-01T10:05:00.000Z'),
      );
      expect(originalSaleFact!.totalAmount).toBe(95.0);

      // Reembolso aprobado el 15 de Octubre (Período B)
      const refundDate = new Date('2026-10-15T14:30:00.000Z');
      const refundFact = service.processRefund(
        baseMockOrder,
        baseApprovedPayment,
        {
          refundAmount: '95.00',
          refundApprovedAt: refundDate,
        },
      );
      expect(refundFact).not.toBeNull();
      expect(refundFact!.paidAt).toEqual(refundDate);

      // Simulación de ventana temporal Período A (1 al 5 de Octubre):
      // Solo contiene la venta original positiva
      const periodAFacts = [originalSaleFact!].filter(
        (f) =>
          f.paidAt >= new Date('2026-10-01T00:00:00.000Z') &&
          f.paidAt <= new Date('2026-10-05T23:59:59.999Z'),
      );
      const aggA = service.aggregateSales(periodAFacts);
      expect(aggA.grossRevenue).toBe(95.0);
      expect(aggA.totalRefunds).toBe(0.0);
      expect(aggA.netRevenue).toBe(95.0);
      expect(aggA.salesCount).toBe(1);

      // Simulación de ventana temporal Período B (10 al 20 de Octubre):
      // Solo contiene el reembolso negativo
      const periodBFacts = [refundFact!].filter(
        (f) =>
          f.paidAt >= new Date('2026-10-10T00:00:00.000Z') &&
          f.paidAt <= new Date('2026-10-20T23:59:59.999Z'),
      );
      const aggB = service.aggregateSales(periodBFacts);
      expect(aggB.grossRevenue).toBe(0.0);
      expect(aggB.totalRefunds).toBe(95.0);
      expect(aggB.netRevenue).toBe(-95.0);
      expect(aggB.refundsCount).toBe(1);

      // Consolidación de ambos períodos (1 al 20 de Octubre): balance cero exacto
      const fullRangeAgg = service.aggregateSales([
        originalSaleFact!,
        refundFact!,
      ]);
      expect(fullRangeAgg.grossRevenue).toBe(95.0);
      expect(fullRangeAgg.totalRefunds).toBe(95.0);
      expect(fullRangeAgg.netRevenue).toBe(0.0);
      expect(fullRangeAgg.netTransactionsCount).toBe(0);
    });

    it('debe asegurar idempotencia ante reintentos de webhooks de reembolso', () => {
      const tracker = new IdempotencyTracker();
      const refundDate = new Date('2026-10-15T16:00:00.000Z');

      const fact1 = service.processRefund(baseMockOrder, baseApprovedPayment, {
        idempotencyTracker: tracker,
        refundApprovedAt: refundDate,
      });
      expect(fact1).not.toBeNull();

      // Segundo reintento con la misma referencia de reverso
      const fact2 = service.processRefund(baseMockOrder, baseApprovedPayment, {
        idempotencyTracker: tracker,
        refundApprovedAt: refundDate,
      });
      expect(fact2).toBeNull(); // Deduplicado exitosamente
    });
  });

  // =========================================================================
  // 2. NORMALIZACIÓN DE CANALES Y REGLA ANTIMANIPULACIÓN
  // =========================================================================
  describe('2. Normalización de Canales de Venta', () => {
    it('debe mapear a PHYSICAL cuando existe evidencia verificada de POS, terminal o cajero', () => {
      expect(
        resolveSalesChannel({
          sourceType: SalesSourceType.POS,
        }),
      ).toBe(SalesChannelType.PHYSICAL);

      expect(
        resolveSalesChannel({
          terminalId: 'pos-terminal-04',
          cashierId: 'caja-principal',
        }),
      ).toBe(SalesChannelType.PHYSICAL);

      expect(
        resolveSalesChannel({
          isPosTerminal: true,
        }),
      ).toBe(SalesChannelType.PHYSICAL);
    });

    it('debe mapear a ONLINE cuando existe evidencia verificada de E-commerce o huella web', () => {
      expect(
        resolveSalesChannel({
          sourceType: SalesSourceType.ECOMMERCE,
        }),
      ).toBe(SalesChannelType.ONLINE);

      expect(
        resolveSalesChannel({
          ipAddress: '190.86.10.25',
          userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        }),
      ).toBe(SalesChannelType.ONLINE);
    });

    it('debe preservar UNKNOWN cuando no existe evidencia que justifique su asunción (Regla Antimanipulación)', () => {
      // Sin evidencia alguna
      expect(resolveSalesChannel(null)).toBe(SalesChannelType.UNKNOWN);
      expect(resolveSalesChannel({})).toBe(SalesChannelType.UNKNOWN);

      // Solo branchId sin indicador de hardware POS ni huella web
      expect(
        resolveSalesChannel({
          branchId: 'branch-uuid-001',
        }),
      ).toBe(SalesChannelType.UNKNOWN);
    });
  });

  // =========================================================================
  // 3. SEPARACIÓN DE SERVICIOS POS FRENTE AL CONTROL DE INVENTARIO
  // =========================================================================
  describe('3. Separación de Servicios POS frente al Control de Inventario', () => {
    it('debe aislar ítems de tipo SERVICE para que no consuman stock en almacén', () => {
      const orderWithService: RawOrderInput = {
        ...baseMockOrder,
        items: [
          {
            id: 'line-product-1',
            productId: 'prod-shirt-01',
            quantity: 3,
            unitPrice: 25.0,
            subtotal: 75.0,
            sku: 'SHIRT-BLU-M',
          },
          {
            id: 'line-service-1',
            productId: 'srv-shipping-01',
            quantity: 1,
            unitPrice: 5.0,
            subtotal: 5.0,
            sku: 'SRV-DELIVERY',
            itemName: 'Servicio de Despacho a Domicilio',
          },
          {
            id: 'line-service-2',
            productId: 'srv-assembly-01',
            quantity: 2,
            unitPrice: 10.0,
            subtotal: 20.0,
            sku: 'SRV-ASSEMBLY',
            itemName: 'Instalación y Ensamblaje',
          },
        ],
      };

      const originalFact = mapOrderToSalesFact(
        orderWithService,
        baseApprovedPayment,
      );
      expect(originalFact).not.toBeNull();

      // Clasificamos manualmente las líneas para simular el etiquetado en POS
      const categorizedLines = originalFact!.lines.map((line) => {
        if (line.sku?.startsWith('SRV-')) {
          return Object.freeze({ ...line, kind: SalesLineKind.SERVICE });
        }
        return line;
      });

      const partition = service.partitionInventoryLines(categorizedLines);

      // Solo 1 renglón de producto físico
      expect(partition.inventoryAffectingLines).toHaveLength(1);
      expect(partition.inventoryAffectingLines[0].itemId).toBe('prod-shirt-01');
      expect(partition.totalPhysicalUnits).toBe(3);

      // 2 conceptos de servicio intangibles aislados
      expect(partition.serviceExemptLines).toHaveLength(2);
      expect(partition.totalServicesCount).toBe(3); // 1 flete + 2 ensamblajes
    });
  });

  // =========================================================================
  // 4. RESPETO AL SOFT-DELETE HISTÓRICO
  // =========================================================================
  describe('4. Respeto al Soft-Delete Histórico', () => {
    it('debe validar la vigencia de ventas históricas aunque el producto haya sido dado de baja lógicamente con posterioridad', () => {
      const saleDate = new Date('2026-05-10T10:00:00.000Z');
      const productDeletedLater = new Date('2026-09-01T15:00:00.000Z');

      const audit = service.validateSoftDeleteConsistency({
        entityId: 'prod-discontinued-uuid',
        deletedAt: productDeletedLater,
        saleOccurredAt: saleDate,
        hasImmutableSnapshot: true,
      });

      expect(audit.isHistoricalSaleValid).toBe(true);
      expect(audit.wasEntitySoftDeleted).toBe(true);
      expect(audit.preservedBySnapshot).toBe(true);
      expect(audit.auditMessage).toContain('Snapshot congelado');
    });

    it('debe mantener la consistencia contable cuando el cliente fue dado de baja posteriormente (GDPR / Anonimización)', () => {
      const saleDate = new Date('2026-08-01T12:00:00.000Z');
      const customerDeletedDate = new Date('2026-10-01T08:00:00.000Z');

      const audit = validateHistoricalSoftDelete({
        entityId: 'cust-uuid-deleted',
        deletedAt: customerDeletedDate,
        saleOccurredAt: saleDate,
        hasImmutableSnapshot: true,
      });

      expect(audit.isHistoricalSaleValid).toBe(true);
      expect(audit.wasEntitySoftDeleted).toBe(true);
    });

    it('debe confirmar entidad activa cuando deletedAt es null o undefined', () => {
      const audit = service.validateSoftDeleteConsistency({
        entityId: 'prod-active-uuid',
        deletedAt: null,
        saleOccurredAt: new Date(),
        hasImmutableSnapshot: true,
      });

      expect(audit.isHistoricalSaleValid).toBe(true);
      expect(audit.wasEntitySoftDeleted).toBe(false);
      expect(audit.softDeletedAt).toBeNull();
    });
  });
});
