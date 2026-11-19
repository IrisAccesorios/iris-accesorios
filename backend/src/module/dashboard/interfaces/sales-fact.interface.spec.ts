import {
  SalesFact,
  SalesLineFact,
  SalesSourceType,
  SalesChannelType,
  SalesLineKind,
  validateSalesFactIntegrity,
} from './sales-fact.interface';

describe('SalesFactInterface - Contrato de Dominio Analítico Omnicanal (POS vs E-commerce)', () => {
  const validMockFact: SalesFact = {
    transactionId: 'tx-payment-uuid-1234',
    sourceType: SalesSourceType.ECOMMERCE,
    sourceId: 'order-uuid-5678',
    sourceNumber: 'A7K29P4Q',
    paidAt: new Date('2026-10-12T20:30:00.000Z'),
    channel: SalesChannelType.ONLINE,
    branchId: 'branch-uuid-san-salvador',
    customerId: 'customer-uuid-001',
    currency: 'USD',
    subtotalAmount: 100.0,
    discountAmount: 10.0,
    taxAmount: 11.5,
    totalAmount: 101.5, // (100 - 10) + 11.50
    netRevenueAmount: 90.0,
    lines: [
      {
        lineId: 'item-line-1',
        kind: SalesLineKind.PRODUCT,
        itemId: 'prod-uuid-999',
        sku: 'SHIRT-SLV-M',
        itemName: 'Camisa Formal Manga Larga',
        quantity: 2,
        listPriceSnapshot: 50.0,
        discountSnapshot: 5.0,
        netUnitPriceSnapshot: 45.0,
        subtotalAmount: 90.0,
        historicalCost: null, // Conforme a directriz D-02: null si no existe snapshot
      },
    ],
    metadata: {
      paymentMethod: 'CARD',
      cardBrand: 'VISA',
    },
  };

  it('debe validar exitosamente un SalesFact completo y conforme a NIIF 15', () => {
    const result = validateSalesFactIntegrity(validMockFact);
    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('debe admitir ventas de POS físico con canal PHYSICAL y cliente anónimo (customerId: null)', () => {
    const posFact: SalesFact = {
      ...validMockFact,
      sourceType: SalesSourceType.POS,
      channel: SalesChannelType.PHYSICAL,
      customerId: null, // Venta en caja a cliente no registrado
      metadata: {
        cashierId: 'caja-01',
        terminalId: 'pos-term-05',
      },
    };

    const result = validateSalesFactIntegrity(posFact);
    expect(result.isValid).toBe(true);
    expect(posFact.customerId).toBeNull();
    expect(posFact.sourceType).toBe(SalesSourceType.POS);
    expect(posFact.channel).toBe(SalesChannelType.PHYSICAL);
  });

  it('debe soportar la regla antimanipulación asignando UNKNOWN a ventas sin origen trazable', () => {
    const legacyFact: SalesFact = {
      ...validMockFact,
      channel: SalesChannelType.UNKNOWN,
    };

    const result = validateSalesFactIntegrity(legacyFact);
    expect(result.isValid).toBe(true);
    expect(legacyFact.channel).toBe(SalesChannelType.UNKNOWN);
  });

  it('debe rechazar un SalesFact con transactionId vacío o fecha de pago inválida', () => {
    const invalidFact: SalesFact = {
      ...validMockFact,
      transactionId: '',
      paidAt: new Date('fecha-invalida'),
    };

    const result = validateSalesFactIntegrity(invalidFact);
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain('transactionId no puede estar vacío');
    expect(result.errors).toContain('paidAt debe ser una fecha UTC válida');
  });

  it('debe rechazar un SalesFact que no contenga líneas facturadas', () => {
    const noLinesFact: SalesFact = {
      ...validMockFact,
      lines: [],
    };

    const result = validateSalesFactIntegrity(noLinesFact);
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      'SalesFact debe contener al menos una línea en lines[]',
    );
  });

  it('debe rechazar líneas con cantidad menor o igual a cero', () => {
    const invalidLineFact: SalesFact = {
      ...validMockFact,
      lines: [
        {
          lineId: 'line-0',
          kind: SalesLineKind.PRODUCT,
          itemId: 'prod-1',
          sku: 'SKU-0',
          quantity: 0, // Invalido
          netUnitPriceSnapshot: 10.0,
          subtotalAmount: 0,
          historicalCost: null,
        },
      ],
    };

    const result = validateSalesFactIntegrity(invalidLineFact);
    expect(result.isValid).toBe(false);
    expect(result.errors).toContain(
      'lines[0].quantity debe ser mayor que cero',
    );
  });

  it('debe soportar ítems clasificados como SERVICE (fletes, servicios técnicos o garantías)', () => {
    const serviceLine: SalesLineFact = {
      lineId: 'service-line-1',
      kind: SalesLineKind.SERVICE,
      itemId: 'srv-shipping-01',
      sku: 'SRV-DELIVERY',
      itemName: 'Servicio de Despacho Domiciliar',
      quantity: 1,
      netUnitPriceSnapshot: 5.0,
      subtotalAmount: 5.0,
      historicalCost: null,
    };

    const factWithService: SalesFact = {
      ...validMockFact,
      lines: [...validMockFact.lines, serviceLine],
    };

    const result = validateSalesFactIntegrity(factWithService);
    expect(result.isValid).toBe(true);
    expect(factWithService.lines[1].kind).toBe(SalesLineKind.SERVICE);
  });
});
