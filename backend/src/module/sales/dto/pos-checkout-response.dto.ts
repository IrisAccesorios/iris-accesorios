import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Sale } from '../entities/sale.entity';
import { PosPaymentMethod } from '../enums/pos-payment-method.enum';
import { PosOrderSummaryDto } from './pos-order-summary.dto';
import { PosSaleDetailResponseDto } from './pos-sale-response.dto';
import { TaxClassification } from '../enums/tax-classification.enum';

export class PosCheckoutResponseDto {
  @ApiProperty({ description: 'ID único UUIDv4 de la venta en POS' })
  id!: string;

  @ApiProperty({ example: 'SALE-20261010-001' })
  saleNumber!: string;

  @ApiPropertyOptional()
  branchId!: string | null;

  @ApiPropertyOptional()
  customerId!: string | null;

  @ApiProperty({ enum: PosPaymentMethod, example: PosPaymentMethod.CASH })
  paymentMethod!: PosPaymentMethod;

  @ApiProperty({ example: '01', description: 'Tipo de documento DTE' })
  dteType!: string;

  @ApiPropertyOptional({
    example: 50.0,
    nullable: true,
    description:
      'Monto recibido entregado por el cliente en pagos CASH (null para CARD o TRANSFER)',
  })
  amountReceived!: number | null;

  @ApiProperty({
    example: 10.9,
    description:
      'Vuelto entregado al cliente en pagos CASH (0 para CARD o TRANSFER)',
  })
  change!: number;

  @ApiProperty({
    type: PosOrderSummaryDto,
    description: 'Resumen consolidado financiero y fiscal',
  })
  summary!: PosOrderSummaryDto;

  @ApiProperty({ example: 46.0 })
  subtotalAmount!: number;

  @ApiProperty({ example: 15.0 })
  discountPercentage!: number;

  @ApiProperty({ example: 6.9 })
  discountAmount!: number;

  @ApiProperty({ example: 34.6 })
  taxableBase!: number;

  @ApiProperty({ example: 4.5 })
  taxIncluded!: number;

  @ApiProperty({ example: 39.1 })
  totalAmount!: number;

  @ApiProperty({ example: 'COMPLETED' })
  status!: string;

  @ApiProperty({ type: [PosSaleDetailResponseDto] })
  details!: PosSaleDetailResponseDto[];

  @ApiProperty()
  createdAt!: Date;

  static fromEntity(
    sale: Sale,
    transientCash?: { amountReceived: number | null; change: number },
  ): PosCheckoutResponseDto {
    const dto = new PosCheckoutResponseDto();
    dto.id = sale.id;
    dto.saleNumber = sale.saleNumber;
    dto.branchId = sale.branchId ?? null;
    dto.customerId = sale.customerId ?? null;
    dto.paymentMethod =
      (sale.paymentMethod as PosPaymentMethod) ?? PosPaymentMethod.CASH;
    dto.dteType = sale.dteType ?? '01';
    const resolvedCash = transientCash ?? {
      amountReceived:
        dto.paymentMethod === PosPaymentMethod.CASH &&
        sale.amountReceived != null
          ? Number(sale.amountReceived)
          : null,
      change:
        dto.paymentMethod === PosPaymentMethod.CASH
          ? Number(sale.changeAmount ?? 0)
          : 0,
    };
    dto.amountReceived =
      dto.paymentMethod === PosPaymentMethod.CASH
        ? resolvedCash.amountReceived
        : null;
    dto.change =
      dto.paymentMethod === PosPaymentMethod.CASH ? resolvedCash.change : 0;
    dto.subtotalAmount = Number(sale.subtotalAmount ?? sale.totalAmount);
    dto.discountPercentage = Number(sale.discountPercentage ?? 0);
    dto.discountAmount = Number(sale.discountAmount ?? 0);
    dto.taxableBase = Number(sale.taxableBase ?? 0);
    dto.taxIncluded = Number(sale.taxIncluded ?? 0);
    dto.totalAmount = Number(sale.totalAmount);
    dto.status = sale.status;
    dto.createdAt = sale.createdAt;

    dto.summary = {
      subtotal: dto.subtotalAmount,
      discount: dto.discountAmount,
      taxableBase: dto.taxableBase,
      taxIncluded: dto.taxIncluded,
      exemptAmount: Number(sale.exemptAmount ?? 0),
      nonSubjectAmount: Number(sale.nonSubjectAmount ?? 0),
      total: dto.totalAmount,
    };

    const rawDetails = Array.isArray(sale.details) ? sale.details : [];
    dto.details = rawDetails.map((d) => ({
      id: d.id,
      itemType: d.itemType,
      productId: d.productId ?? null,
      variantId: d.variantId ?? null,
      serviceId: d.serviceId ?? null,
      itemName: d.itemName,
      sku: d.sku ?? null,
      unitPrice: Number(d.unitPrice),
      quantity: d.quantity,
      originalSubtotal: Number(
        d.originalSubtotal ?? Number(d.unitPrice) * d.quantity,
      ),
      discountAmount: Number(d.discountAmount ?? 0),
      subtotal: Number(d.subtotal),
      taxClassification: d.taxClassification ?? TaxClassification.TAXABLE,
      taxableBase: Number(d.taxableBase ?? 0),
      taxIncluded: Number(d.taxIncluded ?? 0),
      notes: d.notes ?? null,
      createdAt: d.createdAt,
    }));

    return dto;
  }
}
