import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PosCashCalculationService } from './pos-cash-calculation.service';
import { PosTaxCalculationService } from './pos-tax-calculation.service';
import { TaxClassification } from '../enums/tax-classification.enum';

describe('PosCashCalculationService - Motor de Cálculo Monetario en Efectivo', () => {
  let cashService: PosCashCalculationService;
  let taxService: PosTaxCalculationService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PosCashCalculationService, PosTaxCalculationService],
    }).compile();

    cashService = module.get<PosCashCalculationService>(
      PosCashCalculationService,
    );
    taxService = module.get<PosTaxCalculationService>(PosTaxCalculationService);
  });

  it('para total 17.50 calcula cambio exacto: 17.50 -> 0, 20.00 -> 2.5 y 17.49 -> INSUFFICIENT_PAYMENT', () => {
    expect(cashService.calculate(17.5, 17.5)).toEqual({
      amountReceived: 17.5,
      change: 0,
    });
    expect(cashService.calculate(17.5, 20.0)).toEqual({
      amountReceived: 20,
      change: 2.5,
    });

    try {
      cashService.calculate(17.5, 17.49);
      fail('Debió lanzar INSUFFICIENT_PAYMENT');
    } catch (err: any) {
      expect(err).toBeInstanceOf(UnprocessableEntityException);
      expect(err.getResponse()).toMatchObject({
        code: 'INSUFFICIENT_PAYMENT',
      });
    }
  });

  it('evita imprecisiones binarias en decimales sensibles como 0.30 y 0.31', () => {
    expect(cashService.calculate(0.3, 0.31)).toEqual({
      amountReceived: 0.31,
      change: 0.01,
    });
    expect(cashService.calculate(0.1, 0.3)).toEqual({
      amountReceived: 0.3,
      change: 0.2,
    });
  });

  it('integra el caso fiscal: subtotal 46.00, desc 15% (6.90), total 39.10, IVA incluido 4.50 y recibido 50.00 -> cambio 10.90', () => {
    const taxResult = taxService.calculate(
      [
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
      ],
      15,
    );

    expect(taxResult.summary.subtotal).toBe(46);
    expect(taxResult.summary.discount).toBe(6.9);
    expect(taxResult.summary.total).toBe(39.1);
    expect(taxResult.summary.taxIncluded).toBe(4.5);

    const cashResult = cashService.calculate(taxResult.summary.total, 50.0);
    expect(cashResult).toEqual({
      amountReceived: 50,
      change: 10.9,
    });
  });

  it('rechaza valores con más de 2 decimales, negativos, NaN, Infinity, no numéricos y montos sobre el límite', () => {
    const invalidInputs: any[] = [
      17.501,
      0.305,
      -1,
      NaN,
      Infinity,
      -Infinity,
      '20.00',
      null,
      undefined,
      PosCashCalculationService.MAX_MONETARY_AMOUNT + 0.01,
    ];

    for (const invalid of invalidInputs) {
      expect(() => cashService.calculate(10, invalid)).toThrow(
        BadRequestException,
      );
    }

    expect(() => cashService.calculate(10.123, 20)).toThrow(
      BadRequestException,
    );
    expect(() => cashService.calculate(NaN, 20)).toThrow(BadRequestException);
    expect(() => cashService.calculate(Infinity, 20)).toThrow(
      BadRequestException,
    );
    expect(() => cashService.calculate(-5, 20)).toThrow(BadRequestException);
  });

  it('acepta el monto límite del dominio y rechaza total <= 0 (incluyendo descuento 100%)', () => {
    expect(
      cashService.calculate(
        PosCashCalculationService.MAX_MONETARY_AMOUNT,
        PosCashCalculationService.MAX_MONETARY_AMOUNT,
      ),
    ).toEqual({
      amountReceived: PosCashCalculationService.MAX_MONETARY_AMOUNT,
      change: 0,
    });

    expect(() => cashService.calculate(0, 10)).toThrow(
      UnprocessableEntityException,
    );

    const tax100 = taxService.calculate(
      [
        {
          unitPrice: 25,
          quantity: 1,
          taxClassification: TaxClassification.TAXABLE,
        },
      ],
      100,
    );
    expect(tax100.summary.total).toBe(0);
    expect(() => cashService.calculate(tax100.summary.total, 10)).toThrow(
      UnprocessableEntityException,
    );
  });

  it('recalcula cambio o rechaza INSUFFICIENT_PAYMENT si el total definitivo cambia respecto al cálculo local', () => {
    expect(() => cashService.calculate(20.0, 18.5)).toThrow(
      UnprocessableEntityException,
    );
    expect(cashService.calculate(20.0, 25.0)).toEqual({
      amountReceived: 25,
      change: 5,
    });
  });
});
