import 'reflect-metadata';
import {
  BadRequestException,
  HttpStatus,
  ValidationPipe,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PosCheckoutDto } from './pos-checkout.dto';
import { PosCheckoutResponseDto } from './pos-checkout-response.dto';
import { PosPaymentMethod } from '../enums/pos-payment-method.enum';
import { PosItemType } from '../enums/pos-item-type.enum';
import { formatValidationErrors } from '../../../common/filters/all-exceptions.filter';

describe('PosCheckoutDto & PosCheckoutResponseDto - Contrato Estricto (BE-POS02-02)', () => {
  const validServiceItem = {
    itemType: PosItemType.SERVICE,
    serviceId: '11111111-1111-4111-8111-111111111111',
    unitPrice: 25.0,
    quantity: 1,
  };

  const createValidationPipe = () =>
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      errorHttpStatusCode: HttpStatus.BAD_REQUEST,
      exceptionFactory: (errors) =>
        new BadRequestException({
          code: 'VALIDATION_ERROR',
          message: 'Los datos enviados no son válidos',
          details: formatValidationErrors(errors),
        }),
    });

  it('acepta CASH válido con máximo 2 decimales y dentro de rango seguro', async () => {
    const pipe = createValidationPipe();
    const dto = await pipe.transform(
      {
        paymentMethod: PosPaymentMethod.CASH,
        amountReceived: 20.5,
        items: [validServiceItem],
      },
      { type: 'body', metatype: PosCheckoutDto },
    );

    expect(dto.paymentMethod).toBe(PosPaymentMethod.CASH);
    expect(dto.amountReceived).toBe(20.5);
  });

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['cadena vacía', ''],
    ['espacios', '   '],
    ['texto', 'veinte'],
    ['notación científica en texto', '1e2'],
    ['booleano true', true],
    ['booleano false', false],
    ['objeto', { amount: 20 }],
    ['arreglo', [20]],
    ['negativo', -10],
    ['cero', 0],
    ['más de 2 decimales número', 17.505],
    ['más de 2 decimales texto', '17.500'],
    ['fuera de rango', 100000000],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])(
    'CASH rechaza amountReceived inválido (%s) con VALIDATION_ERROR en campo amountReceived',
    async (_label, invalidValue) => {
      const pipe = createValidationPipe();
      const payload: Record<string, any> = {
        paymentMethod: PosPaymentMethod.CASH,
        items: [validServiceItem],
      };
      if (invalidValue !== undefined) {
        payload.amountReceived = invalidValue;
      }

      try {
        await pipe.transform(payload, {
          type: 'body',
          metatype: PosCheckoutDto,
        });
        fail('Debió lanzar BadRequestException');
      } catch (err: any) {
        expect(err).toBeInstanceOf(BadRequestException);
        const body = err.getResponse();
        expect(body.code).toBe('VALIDATION_ERROR');
        expect(
          body.details.some((d: any) => d.field === 'amountReceived'),
        ).toBe(true);
      }
    },
  );

  it('rechaza paymentMethod con arreglos, pagos mixtos o valores desconocidos', async () => {
    for (const badMethod of [
      ['CASH'],
      'MIXED',
      'CASH,CARD',
      'BITCOIN',
      { type: 'CASH' },
    ]) {
      const dto = plainToInstance(PosCheckoutDto, {
        paymentMethod: badMethod,
        amountReceived: 20,
        items: [validServiceItem],
      });
      const errors = await validate(dto);
      expect(errors.some((e) => e.property === 'paymentMethod')).toBe(true);
    }
  });

  it('permite CARD y TRANSFER sin amountReceived y PosCheckoutResponseDto devuelve amountReceived=null y change=0', async () => {
    const pipe = createValidationPipe();
    for (const method of [PosPaymentMethod.CARD, PosPaymentMethod.TRANSFER]) {
      const dto = await pipe.transform(
        {
          paymentMethod: method,
          items: [validServiceItem],
        },
        { type: 'body', metatype: PosCheckoutDto },
      );
      expect(dto.paymentMethod).toBe(method);
      expect(dto.amountReceived).toBeUndefined();

      const res = PosCheckoutResponseDto.fromEntity({
        id: 'sale-1',
        saleNumber: 'SALE-001',
        branchId: null,
        customerId: null,
        paymentMethod: method,
        dteType: '01',
        amountReceived: 99,
        changeAmount: 5,
        subtotalAmount: 25,
        discountPercentage: 0,
        discountAmount: 0,
        taxableBase: 22.12,
        taxIncluded: 2.88,
        exemptAmount: 0,
        nonSubjectAmount: 0,
        totalAmount: 25,
        status: 'COMPLETED',
        details: [],
        createdAt: new Date(),
      } as any);

      expect(res.amountReceived).toBeNull();
      expect(res.change).toBe(0);
    }
  });

  it('rechaza campos no permitidos del cliente (totalAmount, change, tax, stock) con HTTP 400', async () => {
    const pipe = createValidationPipe();
    for (const forbiddenField of ['totalAmount', 'change', 'tax', 'stock']) {
      await expect(
        pipe.transform(
          {
            paymentMethod: PosPaymentMethod.CARD,
            items: [validServiceItem],
            [forbiddenField]: 999,
          },
          { type: 'body', metatype: PosCheckoutDto },
        ),
      ).rejects.toThrow(BadRequestException);
    }
  });
});
