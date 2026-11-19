import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm';
import {
  LegalDocumentType,
  LegalDocumentStatus,
} from '../enums/legal-document.enum';

/**
 * NOTA ARQUITECTÓNICA (Subtarea 18):
 * El TDD v1 adopta JSONB estructurado en lugar de cadenas HTML crudas para evitar vectores XSS.
 * Cualquier migración futura a HTML enriquecido requiere revisión formal de contrato.
 */
@Entity('content_legal_document')
@Check('chk_content_legal_doc_type', `"type" IN ('TERMS', 'PRIVACY')`)
@Check('chk_content_legal_doc_status', `"status" IN ('DRAFT', 'PUBLISHED')`)
@Index('idx_legal_doc_type_status', ['type', 'status'])
@Index('uq_content_legal_document_type', ['type'], { unique: true })
export class ContentLegalDocument {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    name: 'type',
    type: 'varchar',
    length: 20,
    unique: true,
  })
  type!: LegalDocumentType;

  @Column({
    name: 'draft_content',
    type: 'jsonb',
  })
  draftContent!: Record<string, any>;

  @Column({
    name: 'published_content',
    type: 'jsonb',
    nullable: true,
  })
  publishedContent!: Record<string, any> | null;

  @Column({
    name: 'status',
    type: 'varchar',
    length: 20,
    default: LegalDocumentStatus.DRAFT,
  })
  status!: LegalDocumentStatus;

  @Column({
    name: 'published_at',
    type: 'timestamptz',
    nullable: true,
  })
  publishedAt!: Date | null;

  @UpdateDateColumn({
    name: 'last_updated_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  lastUpdatedAt!: Date;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  createdAt!: Date;
}
