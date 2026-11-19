import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm';

@Entity('content_footer_config')
@Check('chk_footer_singleton', '"singleton_key" = 1')
@Index('uq_footer_singleton', ['singletonKey'], { unique: true })
export class ContentFooterConfig {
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
    name: 'address',
    type: 'varchar',
    length: 500,
    nullable: true,
  })
  address!: string | null;

  @Column({
    name: 'email',
    type: 'varchar',
    length: 254,
    nullable: true,
  })
  email!: string | null;

  @Column({
    name: 'phone',
    type: 'varchar',
    length: 40,
    nullable: true,
  })
  phone!: string | null;

  @Column({
    name: 'facebook_url',
    type: 'varchar',
    length: 2048,
    nullable: true,
  })
  facebookUrl!: string | null;

  @Column({
    name: 'instagram_url',
    type: 'varchar',
    length: 2048,
    nullable: true,
  })
  instagramUrl!: string | null;

  @Column({
    name: 'tiktok_url',
    type: 'varchar',
    length: 2048,
    nullable: true,
  })
  tiktokUrl!: string | null;

  @Column({
    name: 'x_url',
    type: 'varchar',
    length: 2048,
    nullable: true,
  })
  xUrl!: string | null;

  @Column({
    name: 'description',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  description!: string | null;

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
