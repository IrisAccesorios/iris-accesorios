import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Inventory } from './inventory.entity';
import { SupplierPurchaseItem } from '../../purchases/entities/supplier-purchase-item.entity';

@Entity('inventory_details')
@Index(['inventoryId', 'size', 'color'])
@Index(['inventoryId', 'material', 'colorBase', 'colorDetail'])
@Check('stock_non_negative', 'stock >= 0')
@Check('unit_cost_non_negative', 'unit_cost >= 0')
@Check('min_stock_non_negative', 'min_stock >= 0')
@Check('color_hex_format', "color IS NULL OR color ~ '^#[0-9a-fA-F]{6}$'")
export class InventoryDetail {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  // RN-I-008
  @ApiProperty({ example: 'SKU-SHIRT-M-RED' })
  @Column({ type: 'varchar', length: 100, unique: true, nullable: false })
  sku!: string;

  @ApiPropertyOptional({ example: 'M', nullable: true })
  @Column({ type: 'varchar', length: 50, nullable: true })
  size!: string | null;

  @ApiPropertyOptional({ example: '#FF0000', nullable: true })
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

  @ApiProperty({ example: 100 })
  @Column({ type: 'integer', nullable: false, default: 0 })
  stock!: number;

  @ApiProperty({ example: 15.5 })
  @Column({
    name: 'unit_cost',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: false,
    default: 0,
  })
  unitCost!: number;

  // RN-I-005
  @ApiProperty({ example: 10 })
  @Column({ name: 'min_stock', type: 'integer', nullable: false, default: 0 })
  minStock!: number;

  @ApiPropertyOptional({
    example: 2,
    description: 'Stock reservado por pedidos activos',
  })
  reservedStock?: number;

  @ApiPropertyOptional({
    example: 98,
    description: 'Stock disponible real para venta (físico - reservado)',
  })
  availableStock?: number;

  // --- Relaciones ---

  @ApiProperty({ type: () => Inventory })
  @ManyToOne(() => Inventory, (inventory) => inventory.details, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'inventory_id' })
  inventory!: Inventory;

  @Column({ name: 'inventory_id', type: 'uuid' })
  inventoryId!: string;

  @ApiPropertyOptional({ type: () => SupplierPurchaseItem })
  @OneToOne(() => SupplierPurchaseItem, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn({ name: 'purchase_item_id' })
  purchaseItem!: SupplierPurchaseItem | null;

  @Column({ name: 'purchase_item_id', type: 'uuid', nullable: true })
  purchaseItemId!: string | null;

  @ApiPropertyOptional({ example: 'uuid-de-sucursal' })
  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId?: string | null;

  // --- Auditoría ---

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @ApiProperty()
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
