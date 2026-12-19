import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Sale } from '../entities/sale.entity';
import { PosItemType } from '../enums/pos-item-type.enum';
import { TaxClassification } from '../enums/tax-classification.enum';
import { PosOrderSummaryDto } from './pos-order-summary.dto';

export class PosSaleDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: PosItemType })
  itemType!: PosItemType;

  @ApiPropertyOptional()
  productId!: string | null;

  @ApiPropertyOptional()
  variantId!: string | null;

  @ApiPropertyOptional()
  serviceId!: string | null;

  @ApiProperty()
  itemName!: string;

  @ApiPropertyOptional()
  sku!: string | null;

  @ApiProperty({
    example: 25.0,
    description: 'Precio unitario congelado (IVA incluido)',
  })
  unitPrice!: number;

  @ApiProperty({ example: 2 })
  quantity!: number;

  @ApiProperty({
    example: 50.0,
    description: 'Subtotal original previo al descuento',
  })
  originalSubtotal!: number;

  @ApiProperty({
    example: 5.0,
    description: 'Monto de descuento asignado a la línea',
  })
  discountAmount!: number;

  @ApiProperty({ example: 45.0, description: 'Subtotal final con descuento' })
  subtotal!: number;

  @ApiProperty({ enum: TaxClassification, example: TaxClassification.TAXABLE })
  taxClassification!: TaxClassification;

  @ApiProperty({ example: 39.82, description: 'Base imponible de la línea' })
  taxableBase!: number;

  @ApiProperty({
    example: 5.18,
    description: 'IVA 13/113 incluido en la línea',
  })
  taxIncluded!: number;

  @ApiPropertyOptional()
  notes!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class PosSaleResponseDto {
  @ApiProperty({ description: 'ID único UUIDv4 de la venta' })
  id!: string;

  @ApiProperty({ example: 'SALE-20261010-001' })
  saleNumber!: string;

  @ApiPropertyOptional()
  branchId!: string | null;

  @ApiPropertyOptional()
  customerId!: string | null;

  @ApiProperty({
    type: PosOrderSummaryDto,
    description: 'Resumen financiero y tributario del ticket',
  })
  summary!: PosOrderSummaryDto;

  @ApiProperty({
    example: 100.0,
    description: 'Subtotal acumulado antes de descuentos',
  })
  subtotalAmount!: number;

  @ApiProperty({ example: 10.0, description: 'Porcentaje de descuento global' })
  discountPercentage!: number;

  @ApiProperty({ example: 10.0, description: 'Monto total descontado' })
  discountAmount!: number;

  @ApiProperty({ example: 79.65, description: 'Base imponible total' })
  taxableBase!: number;

  @ApiProperty({
    example: 10.35,
    description: 'IVA 13% incluido total (fórmula 13/113)',
  })
  taxIncluded!: number;

  @ApiProperty({
    example: 90.0,
    description: 'Monto total final consolidado de la venta',
  })
  totalAmount!: number;

  @ApiProperty({ example: 'COMPLETED' })
  status!: string;

  @ApiProperty({ type: [PosSaleDetailResponseDto] })
  details!: PosSaleDetailResponseDto[];

  @ApiProperty()
  createdAt!: Date;

  static fromEntity(sale: Sale): PosSaleResponseDto {
    const dto = new PosSaleResponseDto();
    dto.id = sale.id;
    dto.saleNumber = sale.saleNumber;
    dto.branchId = sale.branchId ?? null;
    dto.customerId = sale.customerId ?? null;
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
