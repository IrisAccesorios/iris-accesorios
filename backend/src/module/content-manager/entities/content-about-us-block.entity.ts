import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Check,
} from 'typeorm';
import { AboutUsBlockType } from '../enums/about-us.enum';
import { ContentAboutUsPage } from './content-about-us-page.entity';
import { ContentMediaAsset } from './content-media-asset.entity';

/**
 * Regla arquitectónica:
 * draft y published son snapshots estrictamente independientes;
 * las mutaciones en el draft nunca deben impactar el contenido publicado
 * hasta la ejecución explícita de publicación.
 */
@Entity('content_about_us_block')
@Check('chk_about_us_block_type', `"type" IN ('HISTORY', 'MISSION', 'VISION')`)
@Index('uq_about_us_block_page_type', ['pageId', 'type'], { unique: true })
@Index('idx_about_us_block_page_id', ['pageId'])
@Index('idx_about_us_block_draft_image', ['draftImageAssetId'])
@Index('idx_about_us_block_published_image', ['publishedImageAssetId'])
export class ContentAboutUsBlock {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    name: 'page_id',
    type: 'uuid',
    nullable: false,
  })
  pageId!: string;

  @ManyToOne(() => ContentAboutUsPage, (page) => page.blocks, {
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  })
  @JoinColumn({ name: 'page_id' })
  page!: ContentAboutUsPage;

  @Column({
    name: 'type',
    type: 'varchar',
    length: 20,
    nullable: false,
  })
  type!: AboutUsBlockType;

  @Column({
    name: 'draft_text',
    type: 'text',
    nullable: true,
  })
  draftText!: string | null;

  @Column({
    name: 'draft_image_asset_id',
    type: 'uuid',
    nullable: true,
  })
  draftImageAssetId!: string | null;

  @ManyToOne(() => ContentMediaAsset, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @JoinColumn({ name: 'draft_image_asset_id' })
  draftImageAsset!: ContentMediaAsset | null;

  @Column({
    name: 'published_text',
    type: 'text',
    nullable: true,
  })
  publishedText!: string | null;

  @Column({
    name: 'published_image_asset_id',
    type: 'uuid',
    nullable: true,
  })
  publishedImageAssetId!: string | null;

  @ManyToOne(() => ContentMediaAsset, {
    nullable: true,
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @JoinColumn({ name: 'published_image_asset_id' })
  publishedImageAsset!: ContentMediaAsset | null;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updatedAt!: Date;
}
