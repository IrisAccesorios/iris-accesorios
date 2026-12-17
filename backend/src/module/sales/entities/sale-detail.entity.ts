import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Sale } from './sale.entity';
import { PosItemType } from '../enums/pos-item-type.enum';
import { TaxClassification } from '../enums/tax-classification.enum';

@Entity('sale_details')
@Index(['saleId'])
@Index(['itemType'])
export class SaleDetail {
  @ApiProperty({
    description: 'Identificador único UUIDv4 del detalle de venta',
  })
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'sale_id', type: 'uuid', nullable: false })
  saleId!: string;

  @ManyToOne(() => Sale, (sale) => sale.details, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sale_id' })
  sale!: Sale;

  @ApiProperty({ enum: PosItemType, default: PosItemType.PRODUCT })
  @Column({
    name: 'item_type',
    type: 'enum',
    enum: PosItemType,
    enumName: 'pos_item_type_enum',
    default: PosItemType.PRODUCT,
    nullable: false,
  })
  itemType!: PosItemType;

  @ApiPropertyOptional({ description: 'ID del producto (null si es SERVICE)' })
  @Column({ name: 'product_id', type: 'uuid', nullable: true })
  productId!: string | null;

  @ApiPropertyOptional({
    description: 'ID de la variante (null si es SERVICE o producto simple)',
  })
  @Column({ name: 'variant_id', type: 'uuid', nullable: true })
  variantId!: string | null;

  @ApiPropertyOptional({
    description: 'ID del servicio de catálogo (null si es PRODUCT)',
  })
  @Column({ name: 'service_id', type: 'uuid', nullable: true })
  serviceId!: string | null;

  @ApiProperty({ example: 'Camisa Polo / Mantenimiento Impresora POS' })
  @Column({ name: 'item_name', type: 'varchar', length: 200, nullable: false })
  itemName!: string;

  @ApiPropertyOptional({ example: 'SKU-CAM-M-AZUL' })
  @Column({ type: 'varchar', length: 100, nullable: true })
  sku!: string | null;

  @ApiProperty({
    example: 25.0,
    description: 'Precio unitario congelado/snapshot (IVA incluido)',
  })
  @Column({
    name: 'unit_price',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: false,
  })
  unitPrice!: number;

  // Valor congelado al registrar la venta. Nunca se recalcula con inventario actual.
  @ApiPropertyOptional({
    description: 'Costo unitario histórico de la venta (null para servicios)',
  })
  @Column({
    name: 'unit_cost_snapshot',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    default: null,
  })
  unitCostSnapshot!: number | null;

  @ApiProperty({ example: 2, description: 'Cantidad vendida' })
  @Column({ type: 'integer', nullable: false })
  quantity!: number;

  @ApiProperty({
    example: 50.0,
    description: 'Subtotal original previo al descuento (unitPrice * quantity)',
  })
  @Column({
    name: 'original_subtotal',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  originalSubtotal!: number;

  @ApiProperty({
    example: 5.0,
    description: 'Monto del descuento prorrateado a esta línea',
  })
  @Column({
    name: 'discount_amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  discountAmount!: number;

  @ApiProperty({
    example: 45.0,
    description: 'Subtotal congelado final después de descuento',
  })
  @Column({ type: 'numeric', precision: 10, scale: 2, nullable: false })
  subtotal!: number;

  @ApiProperty({ enum: TaxClassification, default: TaxClassification.TAXABLE })
  @Column({
    name: 'tax_classification',
    type: 'enum',
    enum: TaxClassification,
    enumName: 'pos_tax_classification_enum',
    default: TaxClassification.TAXABLE,
    nullable: false,
  })
  taxClassification!: TaxClassification;

  @ApiProperty({
    example: 39.82,
    description: 'Base imponible para esta línea',
  })
  @Column({
    name: 'taxable_base',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  taxableBase!: number;

  @ApiProperty({
    example: 5.18,
    description: 'Monto de IVA 13/113 asignado a esta línea',
  })
  @Column({
    name: 'tax_included',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  taxIncluded!: number;

  @ApiPropertyOptional({
    example: 'Cliente solicita revisión adicional de cabezal térmico',
  })
  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ApiProperty()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
