import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Check,
} from 'typeorm';
import { ContentMediaAsset } from './content-media-asset.entity';

@Entity('content_hero_banner')
@Check('chk_content_hero_banner_position', '"position" BETWEEN 1 AND 3')
@Index('idx_hero_banner_image_asset_id', ['imageAssetId'])
@Index('uq_hero_banner_active_position', ['position'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_hero_banner_public_lookup', ['isActive', 'position'], {
  where: '"deleted_at" IS NULL',
})
@Index('idx_hero_banner_deleted_at', ['deletedAt'])
export class ContentHeroBanner {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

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

  @Index('idx_hero_banner_mobile_image_asset_id')
  @Column({ name: 'mobile_image_asset_id', type: 'uuid', nullable: true })
  mobileImageAssetId!: string | null;

  @ManyToOne(() => ContentMediaAsset, { onDelete: 'RESTRICT', nullable: true })
  @JoinColumn({ name: 'mobile_image_asset_id' })
  mobileImageAsset!: ContentMediaAsset | null;

  @Column({
    name: 'link',
    type: 'varchar',
    length: 2048,
    nullable: true,
  })
  link!: string | null;

  @Column({
    name: 'position',
    type: 'smallint',
    nullable: false,
  })
  position!: number;

  @Column({
    name: 'is_active',
    type: 'boolean',
    default: true,
    nullable: false,
  })
  isActive!: boolean;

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

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt!: Date | null;
}
