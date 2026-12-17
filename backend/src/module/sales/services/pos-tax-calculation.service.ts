import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { TaxClassification } from '../enums/tax-classification.enum';
import { PosOrderSummaryDto } from '../dto/pos-order-summary.dto';

export interface TaxCalculationLineInput {
  unitPrice: number;
  quantity: number;
  taxClassification?: TaxClassification;
}

export interface CalculatedLineResult {
  unitPrice: number;
  quantity: number;
  originalSubtotal: number;
  discountAmount: number;
  subtotal: number;
  taxClassification: TaxClassification;
  taxableBase: number;
  taxIncluded: number;
}

export interface PosTaxBreakdownResult {
  summary: PosOrderSummaryDto;
  lines: CalculatedLineResult[];
}

@Injectable()
export class PosTaxCalculationService {
  /**
   * Realiza el cálculo financiero y tributario determinista con precisión de enteros en centavos.
   * Aplica IVA incluido (13/113) únicamente sobre las líneas clasificadas como TAXABLE (gravadas).
   */
  calculate(
    lines: TaxCalculationLineInput[],
    discountPercentage: number = 0,
  ): PosTaxBreakdownResult {
    const pct = Math.max(0, Math.min(100, discountPercentage));

    if (!lines || lines.length === 0) {
      return {
        summary: {
          subtotal: 0,
          discount: 0,
          taxableBase: 0,
          taxIncluded: 0,
          exemptAmount: 0,
          nonSubjectAmount: 0,
          total: 0,
        },
        lines: [],
      };
    }

    // Convertir a centavos para evitar imprecisiones de coma flotante
    const lineSubtotalsCents: number[] = lines.map((l) => {
      const unitPriceCents = new Decimal(l.unitPrice)
        .times(100)
        .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
        .toNumber();
      return unitPriceCents * l.quantity;
    });

    const subtotalCents = lineSubtotalsCents.reduce((a, b) => a + b, 0);
    const discountCents = new Decimal(subtotalCents)
      .times(pct)
      .div(100)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toNumber();
    const totalCents = subtotalCents - discountCents;

    // Distribución determinista del descuento (algoritmo del mayor resto)
    const lineDiscountsCents: number[] = new Array(lines.length).fill(0);
    if (discountCents > 0 && lines.length > 0) {
      const rawDiscounts = lineSubtotalsCents.map((sub) => sub * (pct / 100));
      const baseDiscounts = rawDiscounts.map((rd) => Math.floor(rd));
      const remainders = rawDiscounts.map((rd, i) => rd - baseDiscounts[i]);

      const sumBase = baseDiscounts.reduce((a, b) => a + b, 0);
      const unassignedCents = discountCents - sumBase;

      const indexed = remainders.map((rem, idx) => ({
        index: idx,
        remainder: rem,
        subtotal: lineSubtotalsCents[idx],
      }));

      indexed.sort((a, b) => {
        if (b.remainder !== a.remainder) return b.remainder - a.remainder;
        return b.subtotal - a.subtotal;
      });

      for (let i = 0; i < unassignedCents; i++) {
        const targetIdx = indexed[i % lines.length].index;
        baseDiscounts[targetIdx] += 1;
      }

      for (let i = 0; i < lines.length; i++) {
        lineDiscountsCents[i] = baseDiscounts[i];
      }
    }

    let taxableTotalCents = 0;
    let exemptTotalCents = 0;
    let nonSubjectTotalCents = 0;

    const calculatedLines: CalculatedLineResult[] = [];
    const lineIvaCentsList: number[] = [];

    for (let i = 0; i < lines.length; i++) {
      const item = lines[i];
      const origSubCents = lineSubtotalsCents[i];
      const discCents = lineDiscountsCents[i];
      const finalSubCents = origSubCents - discCents;
      const classification =
        item.taxClassification ?? TaxClassification.TAXABLE;

      let lineIvaCents = 0;
      if (classification === TaxClassification.TAXABLE) {
        taxableTotalCents += finalSubCents;
        lineIvaCents = Math.round(finalSubCents * (13 / 113));
      } else if (classification === TaxClassification.EXEMPT) {
        exemptTotalCents += finalSubCents;
      } else if (classification === TaxClassification.NON_SUBJECT) {
        nonSubjectTotalCents += finalSubCents;
      }

      lineIvaCentsList.push(lineIvaCents);

      calculatedLines.push({
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        originalSubtotal: origSubCents / 100,
        discountAmount: discCents / 100,
        subtotal: finalSubCents / 100,
        taxClassification: classification,
        taxableBase: (finalSubCents - lineIvaCents) / 100,
        taxIncluded: lineIvaCents / 100,
      });
    }

    // Desglose de IVA a nivel de resumen (fórmula IVA 13/113 sobre total gravado)
    const totalIvaCents = Math.round(taxableTotalCents * (13 / 113));
    const totalTaxableBaseCents = taxableTotalCents - totalIvaCents;

    // Consolidación segura de IVA en líneas gravadas (evita IVA < 0 o IVA > subtotal)
    const sumLineIvaCents = lineIvaCentsList.reduce((a, b) => a + b, 0);
    let ivaDiff = totalIvaCents - sumLineIvaCents;
    if (ivaDiff !== 0 && calculatedLines.length > 0) {
      const taxableIndices = calculatedLines
        .map((l, idx) => ({ l, idx }))
        .filter(({ l }) => l.taxClassification === TaxClassification.TAXABLE)
        .map(({ idx }) => idx);

      if (taxableIndices.length > 0) {
        const lineSubCentsByIdx = calculatedLines.map((l) =>
          new Decimal(l.subtotal).times(100).round().toNumber(),
        );
        const adjustedIva = [...lineIvaCentsList];

        while (ivaDiff > 0) {
          let progressed = false;
          for (const idx of taxableIndices) {
            if (ivaDiff === 0) break;
            if (adjustedIva[idx] < lineSubCentsByIdx[idx]) {
              adjustedIva[idx] += 1;
              ivaDiff -= 1;
              progressed = true;
            }
          }
          if (!progressed) break;
        }

        while (ivaDiff < 0) {
          let progressed = false;
          for (const idx of taxableIndices) {
            if (ivaDiff === 0) break;
            if (adjustedIva[idx] > 0) {
              adjustedIva[idx] -= 1;
              ivaDiff += 1;
              progressed = true;
            }
          }
          if (!progressed) break;
        }

        for (const idx of taxableIndices) {
          calculatedLines[idx].taxIncluded = adjustedIva[idx] / 100;
          calculatedLines[idx].taxableBase =
            (lineSubCentsByIdx[idx] - adjustedIva[idx]) / 100;
        }
      }
    }

    const summary: PosOrderSummaryDto = {
      subtotal: subtotalCents / 100,
      discount: discountCents / 100,
      taxableBase: totalTaxableBaseCents / 100,
      taxIncluded: totalIvaCents / 100,
      exemptAmount: exemptTotalCents / 100,
      nonSubjectAmount: nonSubjectTotalCents / 100,
      total: totalCents / 100,
    };

    return { summary, lines: calculatedLines };
  }
}
