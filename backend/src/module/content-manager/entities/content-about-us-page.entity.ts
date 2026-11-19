import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  Index,
  Check,
} from 'typeorm';
import { AboutUsPageStatus } from '../enums/about-us.enum';
import { ContentAboutUsBlock } from './content-about-us-block.entity';

@Entity('content_about_us_page')
@Check('chk_about_us_singleton', '"singleton_key" = 1')
@Check('chk_about_us_page_status', `"status" IN ('DRAFT', 'PUBLISHED')`)
@Index('uq_about_us_singleton', ['singletonKey'], { unique: true })
export class ContentAboutUsPage {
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
    name: 'status',
    type: 'varchar',
    length: 20,
    default: AboutUsPageStatus.DRAFT,
    nullable: false,
  })
  status!: AboutUsPageStatus;

  @Column({
    name: 'published_at',
    type: 'timestamptz',
    nullable: true,
  })
  publishedAt!: Date | null;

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

  @OneToMany(() => ContentAboutUsBlock, (block) => block.page, {
    cascade: true,
  })
  blocks!: ContentAboutUsBlock[];
}
