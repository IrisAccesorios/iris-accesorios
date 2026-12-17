import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SaleDetail } from './sale-detail.entity';
import { SalePayment } from './sale-payment.entity';
import { PosPaymentMethod } from '../enums/pos-payment-method.enum';
import { DteType } from '../enums/dte-type.enum';

@Entity('sales')
@Index(['saleNumber'])
@Index(['createdAt'])
export class Sale {
  @ApiProperty({ description: 'Identificador único UUIDv4 de la venta' })
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ApiProperty({ example: 'SALE-20261010-001' })
  @Column({
    name: 'sale_number',
    type: 'varchar',
    length: 50,
    unique: true,
    nullable: false,
  })
  saleNumber!: string;

  @ApiPropertyOptional({ description: 'ID de la sucursal activa' })
  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId!: string | null;

  @ApiPropertyOptional({ description: 'ID del cliente registrado (opcional)' })
  @Column({ name: 'customer_id', type: 'uuid', nullable: true })
  customerId!: string | null;

  @ApiProperty({ enum: PosPaymentMethod, example: PosPaymentMethod.CASH })
  @Column({
    name: 'payment_method',
    type: 'varchar',
    length: 20,
    default: 'CASH',
    nullable: false,
  })
  paymentMethod!: string;

  @ApiProperty({
    enum: DteType,
    example: DteType.FACTURA,
    description: 'Código DTE técnico de 2 dígitos (01: Factura, 03: CCF)',
  })
  @Column({
    name: 'dte_type',
    type: 'varchar',
    length: 2,
    default: '01',
    nullable: false,
  })
  dteType!: string;

  @ApiPropertyOptional({
    example: 50.0,
    description: 'Monto recibido entregado por el cliente',
  })
  @Column({
    name: 'amount_received',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  amountReceived!: number | null;

  @ApiProperty({
    example: 10.9,
    description: 'Monto devuelto como cambio/vuelto',
  })
  @Column({
    name: 'change_amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  changeAmount!: number;

  @ApiProperty({
    example: 100.0,
    description: 'Subtotal acumulado antes de descuentos',
  })
  @Column({
    name: 'subtotal_amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  subtotalAmount!: number;

  @ApiProperty({
    example: 10.0,
    description: 'Porcentaje de descuento global (0 a 100)',
  })
  @Column({
    name: 'discount_percentage',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 0,
    nullable: false,
  })
  discountPercentage!: number;

  @ApiProperty({
    example: 10.0,
    description: 'Monto total descontado en la venta',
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
    example: 79.65,
    description: 'Base imponible (neto gravado sin IVA)',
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
    example: 10.35,
    description: 'IVA 13% incluido (fórmula 13/113)',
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

  @ApiProperty({ example: 0.0, description: 'Monto exento de IVA' })
  @Column({
    name: 'exempt_amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  exemptAmount!: number;

  @ApiProperty({ example: 0.0, description: 'Monto no sujeto a IVA' })
  @Column({
    name: 'non_subject_amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    default: 0,
    nullable: false,
  })
  nonSubjectAmount!: number;

  @ApiProperty({
    example: 90.0,
    description: 'Monto total final consolidado a cobrar',
  })
  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: false,
  })
  totalAmount!: number;

  @ApiProperty({ example: 'COMPLETED' })
  @Column({
    type: 'varchar',
    length: 30,
    default: 'COMPLETED',
    nullable: false,
  })
  status!: string;

  @ApiPropertyOptional({
    description: 'ID del cajero/usuario que procesó la venta',
  })
  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById!: string | null;

  @OneToMany(() => SaleDetail, (detail) => detail.sale, { cascade: true })
  details!: SaleDetail[];

  @OneToMany(() => SalePayment, (payment) => payment.sale, { cascade: true })
  payments!: SalePayment[];

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ApiProperty()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt!: Date | null;
}
