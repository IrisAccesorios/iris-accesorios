import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Index,
  Check,
} from 'typeorm';

@Entity('content_media_asset')
@Check('CHK_content_media_asset_size_bytes', '"size_bytes" > 0')
export class ContentMediaAsset {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    name: 'storage_key',
    type: 'varchar',
    length: 255,
    unique: true,
    nullable: false,
  })
  storageKey!: string;

  @Column({
    name: 'original_name',
    type: 'varchar',
    length: 255,
    nullable: false,
  })
  originalName!: string;

  @Index('IDX_content_media_asset_mime_type')
  @Column({
    name: 'mime_type',
    type: 'varchar',
    length: 120,
    nullable: false,
  })
  mimeType!: string;

  @Column({
    name: 'extension',
    type: 'varchar',
    length: 30,
    nullable: false,
  })
  extension!: string;

  @Column({
    name: 'size_bytes',
    type: 'bigint',
    nullable: false,
    transformer: {
      to: (value: number | string): string => value?.toString(),
      from: (value: string | number): number =>
        typeof value === 'string' ? parseInt(value, 10) : Number(value),
    },
  })
  sizeBytes!: number;

  @Column({
    name: 'width_px',
    type: 'int',
    nullable: true,
  })
  widthPx!: number | null;

  @Column({
    name: 'height_px',
    type: 'int',
    nullable: true,
  })
  heightPx!: number | null;

  @Column({
    name: 'public_url',
    type: 'varchar',
    length: 1000,
    nullable: false,
  })
  publicUrl!: string;

  @Index('IDX_content_media_asset_checksum_sha256')
  @Column({
    name: 'checksum_sha256',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  checksumSha256!: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt!: Date;

  @DeleteDateColumn({
    name: 'deleted_at',
    type: 'timestamptz',
    nullable: true,
  })
  deletedAt!: Date | null;
}
