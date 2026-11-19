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
import { ContentServiceStatus } from '../enums/content-service-status.enum';

export { ContentServiceStatus };

@Entity('content_service')
@Check('chk_content_service_position', '"position" BETWEEN 1 AND 6')
@Check('chk_content_service_status', `"status" IN ('DRAFT', 'PUBLISHED')`)
@Index('uq_content_service_position', ['position'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('idx_content_service_status_pos', ['status', 'position'], {
  where: '"deleted_at" IS NULL',
})
@Index('idx_content_service_deleted_at', ['deletedAt'])
@Index('idx_content_service_image_asset_id', ['imageAssetId'])
export class ContentService {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    name: 'image_asset_id',
    type: 'uuid',
    nullable: true,
  })
  imageAssetId!: string | null;

  @ManyToOne(() => ContentMediaAsset, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @JoinColumn({ name: 'image_asset_id' })
  imageAsset!: ContentMediaAsset | null;

  @Column({
    name: 'title',
    type: 'varchar',
    length: 120,
    nullable: false,
  })
  title!: string;

  @Column({
    name: 'description',
    type: 'varchar',
    length: 1000,
    nullable: false,
  })
  description!: string;

  @Column({
    name: 'position',
    type: 'smallint',
    nullable: false,
  })
  position!: number;

  @Column({
    name: 'status',
    type: 'varchar',
    length: 20,
    default: ContentServiceStatus.DRAFT,
    nullable: false,
  })
  status!: ContentServiceStatus;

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
