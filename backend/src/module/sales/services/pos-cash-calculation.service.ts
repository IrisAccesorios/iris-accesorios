import {
  BadRequestException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import Decimal from 'decimal.js';
import { PosDomainException } from '../exceptions/pos-domain.exception';

export interface PosCashCalculationResult {
  amountReceived: number;
  change: number;
}

@Injectable()
export class PosCashCalculationService {
  static readonly MAX_MONETARY_AMOUNT = 99999999.99;

  private toExactCents(value: number, fieldName: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: `${fieldName} debe ser un número finito válido`,
      });
    }

    const dec = new Decimal(value);
    if (dec.isNegative()) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: `${fieldName} no puede ser negativo`,
      });
    }

    if (dec.decimalPlaces() > 2) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: `${fieldName} no puede tener más de 2 decimales`,
      });
    }

    if (dec.gt(PosCashCalculationService.MAX_MONETARY_AMOUNT)) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: `${fieldName} excede el límite máximo permitido (${PosCashCalculationService.MAX_MONETARY_AMOUNT})`,
      });
    }

    const centsDec = dec.times(100);
    const cents = centsDec.toNumber();
    if (!centsDec.isInteger() || !Number.isSafeInteger(cents)) {
      throw new BadRequestException({
        code: 'INVALID_AMOUNT',
        message: `${fieldName} no representa un entero seguro de centavos`,
      });
    }

    return cents;
  }

  calculate(total: number, amountReceived: number): PosCashCalculationResult {
    const totalCents = this.toExactCents(total, 'total');
    if (totalCents <= 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_CHECKOUT_TOTAL',
        message: 'El total a cobrar en checkout POS debe ser mayor a 0',
      });
    }

    const receivedCents = this.toExactCents(amountReceived, 'amountReceived');
    if (receivedCents < totalCents) {
      const definitiveTotal = totalCents / 100;
      const receivedAmount = receivedCents / 100;
      throw PosDomainException.insufficientPayment(
        `El monto recibido ($${receivedAmount.toFixed(2)}) es inferior al total a cobrar ($${definitiveTotal.toFixed(2)})`,
        { total: definitiveTotal, amountReceived: receivedAmount },
      );
    }

    const changeCents = receivedCents - totalCents;
    return {
      amountReceived: receivedCents / 100,
      change: changeCents / 100,
    };
  }
}
