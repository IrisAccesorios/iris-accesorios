import { DataSource, SelectQueryBuilder } from 'typeorm';
import {
  FinancialAggregationService,
  FinancialTransactionRecord,
  TaxRegime,
  CurrencyHandlingMode,
  CurrencyMismatchException,
  DecimalStringTransformer,
} from './financial-aggregation.service';
import { Order } from '../../orders/entities/order.entity';
import { PaymentStatus } from '../../payments/enums/payment-status.enum';
import { OrderStatus } from '../../orders/enums/order-status.enum';

describe('FinancialAggregationService & Precision Transformers', () => {
  let service: FinancialAggregationService;

  beforeEach(() => {
    service = new FinancialAggregationService();
  });

  describe('1. Modelo de Cálculo Contable y Fórmulas Aprobadas', () => {
    it('debe calcular collectedGross, discounts, tax y netRevenue bajo régimen TAX_INCLUDED (IVA 13%)', () => {
      // 3 órdenes en USD con montos típicos
      const records: FinancialTransactionRecord[] = [
        {
          id: 'ord-1',
          currency: 'USD',
          capturedGross: '113.00', // $100 base + $13 IVA
          orderDiscount: '0.00',
          itemDiscounts: '0.00',
          deliveryCost: '0.00',
        },
        {
          id: 'ord-2',
          currency: 'USD',
          capturedGross: '226.00', // $200 base + $26 IVA
          orderDiscount: '10.00', // Descuento global
          itemDiscounts: '5.00', // Descuento en ítems
          deliveryCost: '0.00',
        },
      ];

      const result = service.aggregateFinancialRecords(records, {
        baseCurrency: 'USD',
        taxRegime: TaxRegime.TAX_INCLUDED,
        taxRate: '0.13',
      });

      // collectedGross = 113.00 + 226.00 = 339.00
      expect(result.collectedGross).toBe('339.00');
      // discounts = 0 + 10.00 + 5.00 = 15.00
      expect(result.discounts).toBe('15.00');
      // Base imponible y Tax calculados con Decimal.js
      expect(typeof result.tax).toBe('string');
      expect(typeof result.netRevenue).toBe('string');
      // netRevenue = collectedGross - discounts - tax
      const netDec = Number(result.netRevenue);
      const discDec = Number(result.discounts);
      const taxDec = Number(result.tax);
      const grossDec = Number(result.collectedGross);

      expect(Math.round((netDec + discDec + taxDec) * 100) / 100).toBe(
        grossDec,
      );
      expect(result.isReconciled).toBe(true);
      expect(result.salesCount).toBe(2);
      expect(result.baseCurrency).toBe('USD');
      expect(result.breakdown.orderLevelDiscounts).toBe('10.00');
      expect(result.breakdown.itemLevelDiscounts).toBe('5.00');
    });

    it('debe calcular correctamente bajo régimen TAX_EXCLUDED (impuesto añadido sobre subtotal)', () => {
      const records: FinancialTransactionRecord[] = [
        {
          id: 'ord-10',
          currency: 'USD',
          capturedGross: '115.00',
          orderDiscount: '15.00',
          itemDiscounts: '0.00',
          taxAmount: '13.00', // Impuesto explícito
        },
      ];

      const result = service.aggregateFinancialRecords(records, {
        baseCurrency: 'USD',
        taxRegime: TaxRegime.TAX_EXCLUDED,
        taxRate: '0.13',
      });

      expect(result.collectedGross).toBe('115.00');
      expect(result.discounts).toBe('15.00');
      expect(result.tax).toBe('13.00');
      // netRevenue = 115.00 - 15.00 - 13.00 = 87.00
      expect(result.netRevenue).toBe('87.00');
      expect(result.isReconciled).toBe(true);
    });

    it('debe retornar ceros formateados como strings cuando la lista de registros está vacía', () => {
      const result = service.aggregateFinancialRecords([]);

      expect(result.collectedGross).toBe('0.00');
      expect(result.discounts).toBe('0.00');
      expect(result.tax).toBe('0.00');
      expect(result.netRevenue).toBe('0.00');
      expect(result.salesCount).toBe(0);
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('2. Manejo de Moneda y Protección Contra Divisas Cruzadas', () => {
    it('debe lanzar CurrencyMismatchException en modo STRICT_REJECT ante divisas no coincidentes', () => {
      const records: FinancialTransactionRecord[] = [
        {
          id: 'ord-usd-1',
          currency: 'USD',
          capturedGross: '100.00',
        },
        {
          id: 'ord-eur-2',
          currency: 'EUR', // Divisa cruzada no homologada
          capturedGross: '85.00',
        },
      ];

      expect(() =>
        service.aggregateFinancialRecords(records, {
          baseCurrency: 'USD',
          currencyHandlingMode: CurrencyHandlingMode.STRICT_REJECT,
        }),
      ).toThrow(CurrencyMismatchException);
    });

    it('debe aislar la transacción foránea en cuarentena en modo ISOLATE_RECORD sin detener el cálculo de USD', () => {
      const records: FinancialTransactionRecord[] = [
        {
          id: 'ord-usd-1',
          currency: 'USD',
          capturedGross: '100.00',
          orderDiscount: '0.00',
        },
        {
          id: 'ord-btc-2',
          currency: 'BTC',
          capturedGross: '0.0015',
        },
        {
          id: 'ord-usd-3',
          currency: 'USD',
          capturedGross: '200.00',
          orderDiscount: '10.00',
        },
      ];

      const result = service.aggregateFinancialRecords(records, {
        baseCurrency: 'USD',
        currencyHandlingMode: CurrencyHandlingMode.ISOLATE_RECORD,
      });

      // Solo suma las 2 órdenes en USD (100.00 + 200.00 = 300.00)
      expect(result.collectedGross).toBe('300.00');
      expect(result.discounts).toBe('10.00');
      expect(result.salesCount).toBe(2);
      expect(result.isolatedRecords).toBeDefined();
      expect(result.isolatedRecords).toHaveLength(1);
      expect(result.isolatedRecords![0].id).toBe('ord-btc-2');
      expect(result.isolatedRecords![0].currency).toBe('BTC');
      expect(result.isolatedRecords![0].reason).toContain(
        'no coincide con la moneda base',
      );
    });
  });

  describe('3. Precisión Decimal Numérica y Serialización JSON en Cadenas de Texto', () => {
    it('debe erradicar errores de redondeo de coma flotante IEEE 754 (ej. 0.1 + 0.2 = 0.30)', () => {
      // Clásico escenario IEEE 754: 0.1 + 0.2 en floats produce 0.30000000000000004
      const records: FinancialTransactionRecord[] = [
        {
          id: 'ord-f1',
          currency: 'USD',
          capturedGross: 0.1,
          orderDiscount: 0.05,
        },
        {
          id: 'ord-f2',
          currency: 'USD',
          capturedGross: 0.2,
          orderDiscount: 0.05,
        },
      ];

      const result = service.aggregateFinancialRecords(records, {
        baseCurrency: 'USD',
        taxRate: '0.00', // Sin impuestos para aislar sumas
      });

      // collectedGross debe ser estrictamente "0.30", NO "0.30000000000000004"
      expect(result.collectedGross).toBe('0.30');
      expect(result.discounts).toBe('0.10');
      expect(result.netRevenue).toBe('0.20');

      // Garantizar que todos los valores monetarios son cadenas de texto exactas
      expect(typeof result.collectedGross).toBe('string');
      expect(typeof result.discounts).toBe('string');
      expect(typeof result.tax).toBe('string');
      expect(typeof result.netRevenue).toBe('string');
    });

    it('DecimalStringTransformer debe convertir valores a string con 2 decimales para TypeORM', () => {
      const transformer = new DecimalStringTransformer(2);

      // Conversión 'to' (persistencia a DB)
      expect(transformer.to(1250.5)).toBe('1250.50');
      expect(transformer.to('1250.5')).toBe('1250.50');
      expect(transformer.to('100.999')).toBe('101.00'); // ROUND_HALF_UP
      expect(transformer.to(null)).toBeNull();
      expect(transformer.to(undefined)).toBeNull();

      // Conversión 'from' (lectura desde DB)
      expect(transformer.from('450.7')).toBe('450.70');
      expect(transformer.from(450.7)).toBe('450.70');
      expect(transformer.from(null)).toBeNull();
      expect(transformer.from(undefined)).toBeNull();
    });
  });

  describe('4. Consultas TypeORM con Tipos Físicos PostgreSQL NUMERIC/DECIMAL', () => {
    let mockQb: any;
    let mockDataSource: Partial<DataSource>;

    beforeEach(() => {
      mockQb = {
        innerJoin: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn(),
      };

      mockDataSource = {
        getRepository: jest.fn().mockReturnValue({
          createQueryBuilder: jest.fn().mockReturnValue(mockQb),
        }),
      };
    });

    it('debe construir la consulta SQL utilizando CAST a NUMERIC(14, 2) y filtros de temporalidad aprobados', () => {
      const options = {
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
        baseCurrency: 'USD',
        branchId: 'branch-1',
      };

      service.buildDatabaseAggregationQuery(
        mockDataSource as DataSource,
        options,
      );

      expect(mockQb.select).toHaveBeenCalledWith(
        'CAST(COALESCE(SUM(p.amount), 0) AS NUMERIC(14, 2))',
        'collectedGross',
      );
      expect(mockQb.addSelect).toHaveBeenCalledWith(
        'CAST(COALESCE(SUM(o.discount_total), 0) AS NUMERIC(14, 2))',
        'orderDiscounts',
      );
      expect(mockQb.addSelect).toHaveBeenCalledWith(
        'CAST(COALESCE(SUM(o.delivery_cost), 0) AS NUMERIC(14, 2))',
        'deliveryCosts',
      );
      expect(mockQb.addSelect).toHaveBeenCalledWith(
        'COUNT(DISTINCT o.id)',
        'salesCount',
      );

      // Verificación de filtros
      expect(mockQb.where).toHaveBeenCalledWith('p.status = :approvedStatus', {
        approvedStatus: PaymentStatus.APPROVED,
      });
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'o.status != :cancelledStatus',
        { cancelledStatus: OrderStatus.CANCELLED },
      );
      expect(mockQb.andWhere).toHaveBeenCalledWith('p.approved_at IS NOT NULL');
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'p.currency = :baseCurrency',
        { baseCurrency: 'USD' },
      );
      expect(mockQb.andWhere).toHaveBeenCalledWith('d.branch_id = :branchId', {
        branchId: 'branch-1',
      });
    });

    it('debe ejecutar aggregateFromDatabase y retornar el resumen financiero serializado como strings', async () => {
      mockQb.getRawOne.mockResolvedValue({
        collectedGross: '11300.00',
        orderDiscounts: '500.00',
        deliveryCosts: '200.00',
        salesCount: '45',
      });

      const options = {
        startUtc: new Date('2026-10-01T06:00:00.000Z'),
        endUtcExclusive: new Date('2026-11-01T06:00:00.000Z'),
        baseCurrency: 'USD',
        taxRegime: TaxRegime.TAX_INCLUDED,
        taxRate: '0.13',
      };

      const result = await service.aggregateFromDatabase(
        mockDataSource as DataSource,
        options,
      );

      expect(result.collectedGross).toBe('11300.00');
      expect(result.discounts).toBe('500.00');
      expect(typeof result.tax).toBe('string');
      expect(typeof result.netRevenue).toBe('string');
      expect(result.salesCount).toBe(45);
      expect(result.isReconciled).toBe(true);
      expect(result.baseCurrency).toBe('USD');
    });
  });
});
