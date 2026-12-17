import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Check,
} from 'typeorm';
import { ContentMediaAsset } from './content-media-asset.entity';

@Entity('content_logo_config')
@Check('chk_logo_singleton', '"singleton_key" = 1')
@Index('uq_logo_placement', ['placement'], { unique: true })
@Index('idx_logo_image_asset_id', ['imageAssetId'])
export class ContentLogoConfig {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    name: 'singleton_key',
    type: 'smallint',
    default: 1,
    nullable: false,
  })
  singletonKey!: number;

  @Column({
    name: 'placement',
    type: 'varchar',
    length: 20,
    default: 'store_header',
  })
  placement!: string;

  @Column({
    name: 'image_asset_id',
    type: 'uuid',
    nullable: false,
  })
  imageAssetId!: string;

  @ManyToOne(() => ContentMediaAsset, {
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
    nullable: false,
  })
  @JoinColumn({ name: 'image_asset_id' })
  imageAsset!: ContentMediaAsset;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt!: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt!: Date;
}
