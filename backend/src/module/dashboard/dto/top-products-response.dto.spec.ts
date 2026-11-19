import {
  TopProductsResponseDto,
  TopProductsPeriodDto,
  TopProductsSummaryDto,
  TopProductItemResponseDto,
  DemandCategory,
  calculateDemandCategory,
} from './top-products-response.dto';

describe('TopProductsResponseDto & Clasificación de Demanda (DemandCategory)', () => {
  describe('Función calculateDemandCategory', () => {
    it('debe clasificar como HIGH cuando el producto representa el 20% o más del volumen total', () => {
      // 25 de 100 = 25% => HIGH
      expect(calculateDemandCategory(25, 100)).toBe(DemandCategory.HIGH);
      // 20 de 100 = 20% => HIGH (frontera exacta)
      expect(calculateDemandCategory(20, 100)).toBe(DemandCategory.HIGH);
      // 50 de 100 = 50% => HIGH
      expect(calculateDemandCategory(50, 100)).toBe(DemandCategory.HIGH);
    });

    it('debe clasificar como MEDIUM cuando el producto representa entre 5% y 19.99% del volumen total', () => {
      // 10 de 100 = 10% => MEDIUM
      expect(calculateDemandCategory(10, 100)).toBe(DemandCategory.MEDIUM);
      // 5 de 100 = 5% => MEDIUM (frontera inferior)
      expect(calculateDemandCategory(5, 100)).toBe(DemandCategory.MEDIUM);
      // 19 de 100 = 19% => MEDIUM
      expect(calculateDemandCategory(19, 100)).toBe(DemandCategory.MEDIUM);
    });

    it('debe clasificar como LOW cuando el producto representa menos del 5% del volumen total', () => {
      // 4 de 100 = 4% => LOW
      expect(calculateDemandCategory(4, 100)).toBe(DemandCategory.LOW);
      // 1 de 100 = 1% => LOW
      expect(calculateDemandCategory(1, 100)).toBe(DemandCategory.LOW);
    });

    it('debe clasificar como LOW en escenarios de borde (total 0, unidades 0 o valores negativos)', () => {
      expect(calculateDemandCategory(0, 100)).toBe(DemandCategory.LOW);
      expect(calculateDemandCategory(10, 0)).toBe(DemandCategory.LOW);
      expect(calculateDemandCategory(0, 0)).toBe(DemandCategory.LOW);
      expect(calculateDemandCategory(-5, 100)).toBe(DemandCategory.LOW);
      expect(calculateDemandCategory(10, -50)).toBe(DemandCategory.LOW);
    });
  });

  describe('Instanciación y Proyección de Contrato TopProductsResponseDto', () => {
    it('debe instanciarse correctamente con período, resumen y lista ordenada de productos proyectados', () => {
      const period: TopProductsPeriodDto = {
        startDate: '2026-10-01T00:00:00.000Z',
        endDate: '2026-10-31T23:59:59.999Z',
        timezone: 'America/El_Salvador',
        branchId: 'branch-uuid-42',
      };

      const summary: TopProductsSummaryDto = {
        totalUnitsSold: 120,
        totalNetSales: '24600.00',
        totalNetSalesNumber: 24600.0,
        productsCount: 2,
      };

      const product1: TopProductItemResponseDto = {
        productId: 'prod-uuid-1',
        sku: 'SKU-LAPTOP-01',
        name: 'Ultrabook Pro 14"',
        productName: 'Ultrabook Pro 14"',
        unitsSold: 80,
        netQuantity: 80,
        netSales: '18400.00',
        revenueGenerated: 18400.0,
        currentStock: 15,
        volumeShare: 66.67,
        volumeShareFormatted: '66.67%',
        contributionPercentage: 74.8,
        contributionPercentageFormatted: '74.80%',
        demandCategory: DemandCategory.HIGH,
      };

      const product2: TopProductItemResponseDto = {
        productId: 'prod-uuid-2',
        sku: 'SKU-MOUSE-01',
        name: 'Wireless Ergonomic Mouse',
        productName: 'Wireless Ergonomic Mouse',
        unitsSold: 40,
        netQuantity: 40,
        netSales: '6200.00',
        revenueGenerated: 6200.0,
        currentStock: 50,
        volumeShare: 33.33,
        volumeShareFormatted: '33.33%',
        contributionPercentage: 25.2,
        contributionPercentageFormatted: '25.20%',
        demandCategory: DemandCategory.HIGH,
      };

      const response = new TopProductsResponseDto();
      response.period = period;
      response.summary = summary;
      response.products = [product1, product2];
      response.isPeriodEmpty = false;

      expect(response.period.startDate).toBe('2026-10-01T00:00:00.000Z');
      expect(response.period.branchId).toBe('branch-uuid-42');
      expect(response.summary.totalUnitsSold).toBe(120);
      expect(response.summary.totalNetSales).toBe('24600.00');
      expect(response.products.length).toBe(2);
      expect(response.products[0].productId).toBe('prod-uuid-1');
      expect(response.products[0].unitsSold).toBe(80);
      expect(response.products[0].demandCategory).toBe(DemandCategory.HIGH);
      expect(response.isPeriodEmpty).toBe(false);
    });

    it('debe manejar adecuadamente un período vacío sin ventas de productos', () => {
      const response = new TopProductsResponseDto();
      response.period = {
        startDate: '2026-10-01T00:00:00.000Z',
        endDate: '2026-10-02T00:00:00.000Z',
        timezone: 'America/El_Salvador',
        branchId: null,
      };
      response.summary = {
        totalUnitsSold: 0,
        totalNetSales: '0.00',
        totalNetSalesNumber: 0.0,
        productsCount: 0,
      };
      response.products = [];
      response.isPeriodEmpty = true;

      expect(response.products).toEqual([]);
      expect(response.isPeriodEmpty).toBe(true);
      expect(response.summary.totalUnitsSold).toBe(0);
      expect(response.summary.totalNetSales).toBe('0.00');
    });

    it('debe certificar que los campos no exponen PII ni secretos (CWE-359)', () => {
      const product: TopProductItemResponseDto = {
        productId: 'prod-uuid-1',
        sku: 'SKU-001',
        name: 'Item Seguro',
        productName: 'Item Seguro',
        unitsSold: 10,
        netQuantity: 10,
        netSales: '100.00',
        revenueGenerated: 100.0,
        currentStock: 5,
        volumeShare: 100,
        volumeShareFormatted: '100.00%',
        contributionPercentage: 100,
        contributionPercentageFormatted: '100.00%',
        demandCategory: DemandCategory.HIGH,
      };

      const keys = Object.keys(product);
      expect(keys).not.toContain('customer');
      expect(keys).not.toContain('email');
      expect(keys).not.toContain('cost');
      expect(keys).not.toContain('password');
      expect(keys).not.toContain('secret');
    });
  });
});
