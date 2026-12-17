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
import { PosPaymentMethod } from '../enums/pos-payment-method.enum';

@Entity('sale_payments')
@Index(['saleId'])
export class SalePayment {
  @ApiProperty({ description: 'Identificador único UUIDv4 del pago de venta' })
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'sale_id', type: 'uuid', nullable: false })
  saleId!: string;

  @ManyToOne(() => Sale, (sale) => sale.payments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sale_id' })
  sale!: Sale;

  @ApiProperty({ enum: PosPaymentMethod, example: PosPaymentMethod.CASH })
  @Column({
    name: 'payment_method',
    type: 'enum',
    enum: PosPaymentMethod,
    enumName: 'pos_payment_method_enum',
    nullable: false,
  })
  paymentMethod!: PosPaymentMethod;

  @ApiProperty({
    example: 39.1,
    description: 'Monto total cobrado en la transacción',
  })
  @Column({
    name: 'amount',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: false,
  })
  amount!: number;

  @ApiPropertyOptional({
    example: 50.0,
    description: 'Monto en efectivo entregado por el cliente',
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
    description: 'Vuelto entregado al cliente (CASH)',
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

  @ApiPropertyOptional({
    example: 'REF-987654',
    description: 'Número de comprobante o referencia bancaria (TRANSFER/CARD)',
  })
  @Column({
    name: 'reference_number',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  referenceNumber!: string | null;

  @ApiPropertyOptional({
    example: '4242',
    description: 'Últimos 4 dígitos de la tarjeta (PCI-DSS compliant)',
  })
  @Column({
    name: 'card_last_four',
    type: 'varchar',
    length: 4,
    nullable: true,
  })
  cardLastFour!: string | null;

  @ApiPropertyOptional({
    example: 'VISA',
    description: 'Marca de la tarjeta (VISA, MASTERCARD, etc.)',
  })
  @Column({ name: 'card_brand', type: 'varchar', length: 50, nullable: true })
  cardBrand!: string | null;

  @ApiPropertyOptional({
    example: 'AUTH-123456',
    description: 'Código de autorización del POS',
  })
  @Column({ name: 'auth_code', type: 'varchar', length: 50, nullable: true })
  authCode!: string | null;

  @ApiProperty({ example: 'COMPLETED' })
  @Column({
    type: 'varchar',
    length: 30,
    default: 'COMPLETED',
    nullable: false,
  })
  status!: string;

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ApiProperty()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
