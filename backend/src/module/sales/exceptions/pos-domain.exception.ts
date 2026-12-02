import {
  NotFoundException,
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';

export class PosDomainException {
  static notFound(message: string): NotFoundException {
    return new NotFoundException({ code: 'NOT_FOUND', message });
  }

  static invalidQuantity(message: string): BadRequestException {
    return new BadRequestException({ code: 'INVALID_QUANTITY', message });
  }

  static insufficientStock(message: string): ConflictException {
    return new ConflictException({ code: 'INSUFFICIENT_STOCK', message });
  }

  static nonSellable(message: string): UnprocessableEntityException {
    return new UnprocessableEntityException({ code: 'NON_SELLABLE', message });
  }

  static invalidDte(message: string): BadRequestException {
    return new BadRequestException({ code: 'INVALID_DTE', message });
  }

  static insufficientPayment(
    message: string,
    context?: { total?: number; amountReceived?: number },
  ): UnprocessableEntityException {
    const details = context
      ? [
          {
            field: 'amountReceived',
            message,
            total: context.total,
            amountReceived: context.amountReceived,
          },
        ]
      : undefined;

    return new UnprocessableEntityException({
      code: 'INSUFFICIENT_PAYMENT',
      message,
      ...(details ? { details } : {}),
    });
  }
}
