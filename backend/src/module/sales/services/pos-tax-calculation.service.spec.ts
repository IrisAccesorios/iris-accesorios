import { Test, TestingModule } from '@nestjs/testing';
import {
  PosTaxCalculationService,
  TaxCalculationLineInput,
} from './pos-tax-calculation.service';
import { TaxClassification } from '../enums/tax-classification.enum';

describe('PosTaxCalculationService - Motor de Cálculo Financiero y Tributario', () => {
  let taxService: PosTaxCalculationService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PosTaxCalculationService],
    }).compile();

    taxService = module.get<PosTaxCalculationService>(PosTaxCalculationService);
  });

  it('debe calcular exactamente el caso de negocio: $28.00 + $18.00 con 15% desc => Total $39.10, IVA incluido $4.50, Base $34.60', () => {
    // NOTA: El valor de $44.18 correspondía a la premisa descartada de recargar un 13% de IVA adicional sobre precios finales de catálogo.
    const lines: TaxCalculationLineInput[] = [
      {
        unitPrice: 28.0,
        quantity: 1,
        taxClassification: TaxClassification.TAXABLE,
      },
      {
        unitPrice: 18.0,
        quantity: 1,
        taxClassification: TaxClassification.TAXABLE,
      },
    ];

    const result = taxService.calculate(lines, 15);

    expect(result.summary.subtotal).toBe(46.0);
    expect(result.summary.discount).toBe(6.9);
    expect(result.summary.total).toBe(39.1);
    expect(result.summary.taxIncluded).toBe(4.5);
    expect(result.summary.taxableBase).toBe(34.6);
    expect(result.summary.exemptAmount).toBe(0.0);
    expect(result.summary.nonSubjectAmount).toBe(0.0);

    // Verificación de consistencia entre resumen y suma de líneas
    const sumLineSubtotals = result.lines.reduce(
      (acc, curr) => acc + curr.subtotal,
      0,
    );
    const sumLineTaxes = result.lines.reduce(
      (acc, curr) => acc + curr.taxIncluded,
      0,
    );

    expect(Number(sumLineSubtotals.toFixed(2))).toBe(result.summary.total);
    expect(Number(sumLineTaxes.toFixed(2))).toBe(result.summary.taxIncluded);
  });

  it('debe calcular correctamente totales sin descuento (0%)', () => {
    const lines: TaxCalculationLineInput[] = [
      {
        unitPrice: 100.0,
        quantity: 2,
        taxClassification: TaxClassification.TAXABLE,
      },
    ];

    const result = taxService.calculate(lines, 0);

    expect(result.summary.subtotal).toBe(200.0);
    expect(result.summary.discount).toBe(0.0);
    expect(result.summary.total).toBe(200.0);
    expect(result.summary.taxIncluded).toBe(23.01); // 200 * 13/113 = 23.0088 -> 23.01
    expect(result.summary.taxableBase).toBe(176.99); // 200 - 23.01 = 176.99
  });

  it('debe probar descuentos del 10%, 15% y 20% manteniendo exactitud monetaria', () => {
    const lines: TaxCalculationLineInput[] = [
      {
        unitPrice: 50.0,
        quantity: 2,
        taxClassification: TaxClassification.TAXABLE,
      },
    ]; // Subtotal: 100.00

    const res10 = taxService.calculate(lines, 10);
    expect(res10.summary.discount).toBe(10.0);
    expect(res10.summary.total).toBe(90.0);

    const res15 = taxService.calculate(lines, 15);
    expect(res15.summary.discount).toBe(15.0);
    expect(res15.summary.total).toBe(85.0);

    const res20 = taxService.calculate(lines, 20);
    expect(res20.summary.discount).toBe(20.0);
    expect(res20.summary.total).toBe(80.0);
  });

  it('debe calcular correctamente carritos mixtos (PRODUCT + SERVICE)', () => {
    const lines: TaxCalculationLineInput[] = [
      {
        unitPrice: 40.0,
        quantity: 1,
        taxClassification: TaxClassification.TAXABLE,
      }, // Producto
      {
        unitPrice: 15.0,
        quantity: 1,
        taxClassification: TaxClassification.TAXABLE,
      }, // Servicio
    ];

    const result = taxService.calculate(lines, 10);

    expect(result.summary.subtotal).toBe(55.0);
    expect(result.summary.discount).toBe(5.5);
    expect(result.summary.total).toBe(49.5);
    expect(result.summary.taxIncluded).toBe(5.69); // 49.5 * 13/113 = 5.6946 -> 5.69
    expect(result.summary.taxableBase).toBe(43.81); // 49.5 - 5.69 = 43.81
  });

  it('no debe aplicar fórmula de IVA 13/113 a ítems EXEMPT o NON_SUBJECT', () => {
    const lines: TaxCalculationLineInput[] = [
      {
        unitPrice: 100.0,
        quantity: 1,
        taxClassification: TaxClassification.TAXABLE,
      },
      {
        unitPrice: 50.0,
        quantity: 1,
        taxClassification: TaxClassification.EXEMPT,
      },
      {
        unitPrice: 20.0,
        quantity: 1,
        taxClassification: TaxClassification.NON_SUBJECT,
      },
    ];

    const result = taxService.calculate(lines, 0);

    expect(result.summary.subtotal).toBe(170.0);
    expect(result.summary.discount).toBe(0.0);
    expect(result.summary.total).toBe(170.0);
    expect(result.summary.exemptAmount).toBe(50.0);
    expect(result.summary.nonSubjectAmount).toBe(20.0);
    expect(result.summary.taxIncluded).toBe(11.5); // Solo sobre los $100 gravados (100 * 13/113 = 11.504 -> 11.50)
    expect(result.summary.taxableBase).toBe(88.5); // 100 - 11.50 = 88.50
  });

  it('debe ajustar centavos en líneas gravadas pequeñas sin generar IVA negativo ni mayor al subtotal', () => {
    const lines: TaxCalculationLineInput[] = Array.from({ length: 10 }, () => ({
      unitPrice: 0.04,
      quantity: 1,
      taxClassification: TaxClassification.TAXABLE,
    }));

    const result = taxService.calculate(lines, 0);

    expect(result.summary.subtotal).toBe(0.4);
    expect(result.summary.total).toBe(0.4);
    expect(result.summary.taxIncluded).toBe(0.05);
    expect(result.summary.taxableBase).toBe(0.35);

    for (const line of result.lines) {
      expect(line.taxIncluded).toBeGreaterThanOrEqual(0);
      expect(line.taxIncluded).toBeLessThanOrEqual(line.subtotal);
      expect(line.taxableBase).toBeGreaterThanOrEqual(0);
    }

    const sumTaxes = result.lines.reduce((acc, l) => acc + l.taxIncluded, 0);
    expect(Number(sumTaxes.toFixed(2))).toBe(result.summary.taxIncluded);
  });

  it('debe distribuir descuento por mayor resto preservando exentos y no sujetos', () => {
    const lines: TaxCalculationLineInput[] = [
      {
        unitPrice: 10.01,
        quantity: 1,
        taxClassification: TaxClassification.TAXABLE,
      },
      {
        unitPrice: 10.01,
        quantity: 1,
        taxClassification: TaxClassification.EXEMPT,
      },
      {
        unitPrice: 10.01,
        quantity: 1,
        taxClassification: TaxClassification.NON_SUBJECT,
      },
    ];

    const result = taxService.calculate(lines, 10);

    const sumSubtotals = result.lines.reduce((acc, l) => acc + l.subtotal, 0);
    expect(Number(sumSubtotals.toFixed(2))).toBe(result.summary.total);
    expect(result.summary.exemptAmount).toBe(result.lines[1].subtotal);
    expect(result.summary.nonSubjectAmount).toBe(result.lines[2].subtotal);
    expect(result.lines[1].taxIncluded).toBe(0);
    expect(result.lines[2].taxIncluded).toBe(0);
  });

  it('calcula IVA incluido y base imponible exactos para total 17.50 sin descuento', () => {
    const result = taxService.calculate(
      [
        {
          unitPrice: 17.5,
          quantity: 1,
          taxClassification: TaxClassification.TAXABLE,
        },
      ],
      0,
    );

    expect(result.summary.subtotal).toBe(17.5);
    expect(result.summary.discount).toBe(0);
    expect(result.summary.total).toBe(17.5);
    expect(result.summary.taxIncluded).toBe(2.01);
    expect(result.summary.taxableBase).toBe(15.49);
  });
});
