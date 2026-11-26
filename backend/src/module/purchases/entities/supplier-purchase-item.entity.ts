// src/purchases/entities/supplier-purchase-item.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SupplierPurchase } from './supplier-purchase.entity';

@Index(['purchaseId', 'sku'], { unique: true })
@Entity('supplier_purchase_items')
export class SupplierPurchaseItem {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @Column({ name: 'purchase_id', type: 'uuid' })
  purchaseId!: string;

  /** RN-005: SKU único por compra (índice compuesto purchaseId + sku) */
  @ApiProperty({ example: 'CAM-20260801-001' })
  @Column({ type: 'varchar', length: 100 })
  sku!: string;

  /** RN-004 */
  @ApiPropertyOptional({ example: 'L', nullable: true })
  @Column({ type: 'varchar', length: 50, nullable: true })
  size!: string | null;

  /** RN-004: formato #RRGGBB */
  @ApiPropertyOptional({ example: '#FFFFFF', nullable: true })
  @Column({ type: 'varchar', length: 7, nullable: true })
  color!: string | null;

  @ApiPropertyOptional({ example: 'Oro', nullable: true })
  @Column({ type: 'varchar', length: 100, nullable: true })
  material!: string | null;

  @ApiPropertyOptional({ example: 'Dorado', nullable: true })
  @Column({ name: 'color_base', type: 'varchar', length: 50, nullable: true })
  colorBase!: string | null;

  @ApiPropertyOptional({ example: 'Rojo', nullable: true })
  @Column({ name: 'color_detail', type: 'varchar', length: 50, nullable: true })
  colorDetail!: string | null;

  /** RN-008: entero positivo */
  @ApiProperty({ example: 10 })
  @Column({ type: 'integer' })
  quantity!: number;

  /** RN-009: >= 0 */
  @ApiProperty({ example: 25.5 })
  @Column({ name: 'unit_cost', type: 'numeric', precision: 10, scale: 2 })
  unitCost!: number;

  /** Calculado en Service */
  @ApiProperty({ example: 255.0 })
  @Column({ type: 'numeric', precision: 12, scale: 2 })
  subtotal!: number;

  /** FK al detalle de inventario generado (se establece post-transacción) */
  @ApiPropertyOptional({ format: 'uuid' })
  @Column({ name: 'inventory_detail_id', type: 'uuid', nullable: true })
  inventoryDetailId!: string | null;

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne(() => SupplierPurchase, (p) => p.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'purchase_id' })
  purchase!: SupplierPurchase;
}
