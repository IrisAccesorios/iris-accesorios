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
import { Inventory } from './inventory.entity';
import { InventoryDetail } from './inventory-detail.entity';
import { ProductVariantConfig } from '../../products/entities/product-variant-config.entity';
import { ReservationStatus } from '../enums/reservation-status.enum';

@Entity('inventory_reservations')
@Index(['orderId', 'status'])
@Index(['inventoryDetailId', 'status'])
@Index(['inventoryDetailId', 'status', 'expiresAt'])
@Index(['variantId', 'status', 'expiresAt'])
@Index(['productVariantId', 'status'])
@Index(['branchId', 'productVariantId', 'status'])
@Index(['branchId', 'status', 'expiresAt'])
export class InventoryReservation {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ApiProperty({ example: 'uuid-de-la-orden' })
  @Index()
  @Column({ name: 'order_id', type: 'uuid', nullable: false })
  orderId!: string;

  @ApiPropertyOptional({ example: 'uuid-del-order-item' })
  @Index()
  @Column({ name: 'order_item_id', type: 'uuid', nullable: true })
  orderItemId?: string | null;

  @ApiProperty({ example: 'uuid-del-producto' })
  @Index()
  @Column({ name: 'product_id', type: 'uuid', nullable: false })
  productId!: string;

  @ApiPropertyOptional({ example: 'uuid-de-la-variante' })
  @Index()
  @Column({ name: 'product_variant_id', type: 'uuid', nullable: true })
  productVariantId!: string | null;

  @ApiPropertyOptional({ type: () => ProductVariantConfig })
  @ManyToOne(() => ProductVariantConfig, {
    onDelete: 'RESTRICT',
    nullable: true,
  })
  @JoinColumn({ name: 'product_variant_id' })
  productVariant!: ProductVariantConfig | null;

  @ApiPropertyOptional({ example: 'uuid-de-la-variante-legacy' })
  @Index()
  @Column({ name: 'variant_id', type: 'uuid', nullable: true })
  variantId!: string | null;

  @ApiPropertyOptional({ type: () => InventoryDetail })
  @ManyToOne(() => InventoryDetail, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'inventory_detail_id' })
  inventoryDetail!: InventoryDetail | null;

  @ApiPropertyOptional({ example: 'uuid-del-detalle-de-inventario' })
  @Index()
  @Column({ name: 'inventory_detail_id', type: 'uuid', nullable: true })
  inventoryDetailId!: string | null;

  @ApiPropertyOptional({ example: 'uuid-de-la-sucursal' })
  @Index()
  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId!: string | null;

  @ApiPropertyOptional({ example: 'SKU-SHIRT-M-RED' })
  @Column({ name: 'sku', type: 'varchar', length: 100, nullable: true })
  sku!: string | null;

  @ApiProperty({ example: false })
  @Column({ name: 'is_ambiguous', type: 'boolean', default: false })
  isAmbiguous!: boolean;

  @ApiPropertyOptional({ example: null })
  @Column({ name: 'audit_notes', type: 'text', nullable: true })
  auditNotes!: string | null;

  @ApiProperty({ type: () => Inventory })
  @ManyToOne(() => Inventory, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'inventory_id' })
  inventory!: Inventory;

  @Index()
  @Column({ name: 'inventory_id', type: 'uuid', nullable: false })
  inventoryId!: string;

  @ApiProperty({ example: 2 })
  @Column({ type: 'integer', nullable: false, default: 0 })
  quantity!: number;

  @ApiProperty({ enum: ReservationStatus, default: ReservationStatus.ACTIVE })
  @Index()
  @Column({
    type: 'enum',
    enum: ReservationStatus,
    default: ReservationStatus.ACTIVE,
  })
  status!: ReservationStatus;

  @ApiProperty()
  @Index()
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: false })
  expiresAt!: Date;

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ApiProperty()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
