import { BadRequestException } from '@nestjs/common';
import { OrderErrorCode } from '../enums/order-error-code.enum';

export const MAX_CHECKOUT_ITEM_QUANTITY = 99;
export const MAX_CHECKOUT_ITEMS_COUNT = 50;

export const FORBIDDEN_CARD_PAYLOAD_FIELDS: readonly string[] = Object.freeze([
  'card',
  'cardNumber',
  'pan',
  'cvv',
  'cardLastFour',
  'cardBrand',
  'cardToken',
  'simulateSuccess',
]);

export function findForbiddenCardFields(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') {
    return [];
  }

  const record = payload as Record<string, unknown>;
  const found: string[] = [];

  for (const field of FORBIDDEN_CARD_PAYLOAD_FIELDS) {
    if (record[field] !== undefined) {
      found.push(field);
    }
  }

  if (record.card && typeof record.card === 'object') {
    const nested = record.card as Record<string, unknown>;
    for (const field of FORBIDDEN_CARD_PAYLOAD_FIELDS) {
      if (field !== 'card' && nested[field] !== undefined) {
        found.push(`card.${field}`);
      }
    }
  }

  return found;
}

export function assertNoForbiddenCardFields(payload: unknown): void {
  const forbiddenFields = findForbiddenCardFields(payload);
  if (forbiddenFields.length > 0) {
    throw new BadRequestException({
      success: false,
      code: OrderErrorCode.CARD_DATA_NOT_ALLOWED,
      message:
        'No se permite enviar datos de tarjeta ni banderas de simulación en el checkout online.',
      details: {
        forbiddenFields,
      },
      error: {
        code: OrderErrorCode.CARD_DATA_NOT_ALLOWED,
        message:
          'No se permite enviar datos de tarjeta ni banderas de simulación en el checkout online.',
        details: {
          forbiddenFields,
        },
      },
    });
  }
}
