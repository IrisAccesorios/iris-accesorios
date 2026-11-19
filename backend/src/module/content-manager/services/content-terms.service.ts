import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { ContentLegalDocument } from '../entities/content-legal-document.entity';
import {
  LegalDocumentType,
  LegalDocumentStatus,
  LegalBlockType,
} from '../enums/legal-document.enum';
import { UpdateLegalDocumentDto } from '../dto/update-legal-document.dto';
import { TermsAdminResponseDto } from '../dto/terms-admin-response.dto';
import { PublicTermsResponseDto } from '../dto/public-terms-response.dto';
import { AuditService } from './audit.service';
import { CurrentUserContext } from '../interfaces/user-context.interface';

/**
 * Servicio de gestión documental para los Términos y Condiciones institucionales.
 * Maneja el ciclo de vida de borradores (draft), promoción atómica con bloqueo pesimista
 * y entrega sanitizada para el storefront público.
 */
@Injectable()
export class ContentTermsService {
  private readonly logger = new Logger(ContentTermsService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ContentLegalDocument)
    private readonly legalDocRepository: Repository<ContentLegalDocument>,
    private readonly auditService: AuditService,
  ) {}

  private computeHash(data: any): string {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(data))
      .digest('hex');
  }

  /**
   * Obtiene la versión administrativa de Términos y Condiciones, exponiendo
   * estrictamente el snapshot de borrador (draftContent) y metadatos de auditoría.
   */
  async getAdminTerms(): Promise<TermsAdminResponseDto> {
    const document = await this.legalDocRepository.findOne({
      where: { type: LegalDocumentType.TERMS },
    });

    if (!document) {
      throw new NotFoundException(
        'Documento de Términos y Condiciones no inicializado',
      );
    }

    return TermsAdminResponseDto.fromEntity(document);
  }

  /**
   * Actualiza el snapshot de borrador asegurando la regla de aislamiento estricto:
   * solo muta draftContent sin alterar publishedContent, status ni publishedAt.
   * Registra evento de auditoría con hash SHA-256 del contenido.
   */
  async updateTermsDraft(
    dto: UpdateLegalDocumentDto,
    userContext?: CurrentUserContext,
  ): Promise<TermsAdminResponseDto> {
    const document = await this.legalDocRepository.findOne({
      where: { type: LegalDocumentType.TERMS },
    });

    if (!document) {
      throw new NotFoundException(
        'Documento de Términos y Condiciones no inicializado',
      );
    }

    document.draftContent = dto.content;

    const savedDocument = await this.legalDocRepository.save(document);

    const draftHash = this.computeHash(dto.content);

    await this.auditService.log({
      action: 'UPDATE_TERMS_DRAFT',
      resource: 'content_legal_document',
      resourceId: savedDocument.id,
      userContext,
      metadata: {
        documentType: LegalDocumentType.TERMS,
        draftContentHashSha256: draftHash,
        sectionsCount: dto.content.sections?.length ?? 0,
      },
    });

    return TermsAdminResponseDto.fromEntity(savedDocument);
  }

  /**
   * Promueve atómicamente el borrador a la versión publicada bajo bloqueo pesimista
   * de escritura (pessimistic_write). Clona profundamente el snapshot para romper referencias
   * en memoria y actualiza publishedAt con el instante UTC actual.
   * Si el contenido es idéntico al publicado actualmente, preserva el versionId y publishedAt (idempotencia).
   * Si el contenido cambió, genera un nuevo versionId y registra el snapshot previo para auditoría histórica.
   */
  async publishTerms(userContext?: CurrentUserContext): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let publishedDocumentId: string;
    let publishedSnapshotHash: string;
    let publishedTimestamp: Date;

    try {
      const document = await queryRunner.manager
        .createQueryBuilder(ContentLegalDocument, 'legalDoc')
        .setLock('pessimistic_write')
        .where('legalDoc.type = :type', { type: LegalDocumentType.TERMS })
        .getOne();

      if (!document) {
        throw new NotFoundException(
          'Documento de Términos y Condiciones no inicializado',
        );
      }

      const draft = document.draftContent;
      const isValid = this.validateUsefulContent(draft);

      if (!isValid) {
        throw new ConflictException(
          'No se pueden publicar Términos y Condiciones vacíos o sin secciones válidas',
        );
      }

      const isIdentical =
        document.publishedContent &&
        this.computeHash({
          title: document.publishedContent.title,
          sections: document.publishedContent.sections,
        }) ===
          this.computeHash({
            title: draft.title,
            sections: draft.sections,
          });

      const snapshot = JSON.parse(JSON.stringify(draft));
      publishedTimestamp = new Date();

      if (isIdentical && document.publishedContent?.versionId) {
        snapshot.versionId = document.publishedContent.versionId;
        snapshot.documentType = LegalDocumentType.TERMS;
        snapshot._versionHistory =
          document.publishedContent._versionHistory || [];
        document.publishedContent = snapshot;
        publishedTimestamp = document.publishedAt || publishedTimestamp;
      } else {
        const newVersionId = crypto.randomUUID();
        const previousHistory = Array.isArray(
          document.publishedContent?._versionHistory,
        )
          ? [...document.publishedContent._versionHistory]
          : [];

        if (document.publishedContent) {
          const prevVersionId =
            document.publishedContent.versionId ||
            this.computeHash({
              title: document.publishedContent.title,
              sections: document.publishedContent.sections,
            }).substring(0, 16);

          previousHistory.push({
            versionId: prevVersionId,
            documentType: LegalDocumentType.TERMS,
            publishedAt: document.publishedAt
              ? document.publishedAt.toISOString()
              : publishedTimestamp.toISOString(),
            title: document.publishedContent.title,
            sections: document.publishedContent.sections,
          });
        }

        snapshot.versionId = newVersionId;
        snapshot.documentType = LegalDocumentType.TERMS;
        snapshot._versionHistory = previousHistory;
        document.publishedContent = snapshot;
        document.publishedAt = publishedTimestamp;
      }

      document.status = LegalDocumentStatus.PUBLISHED;

      await queryRunner.manager.save(ContentLegalDocument, document);
      await queryRunner.commitTransaction();

      publishedDocumentId = document.id;
      publishedSnapshotHash = this.computeHash(snapshot);
    } catch (error) {
      await queryRunner.rollbackTransaction();
      this.logger.error(
        `Fallo al publicar Términos y Condiciones: ${error instanceof Error ? error.message : error}`,
      );
      throw error;
    } finally {
      await queryRunner.release();
    }

    await this.auditService.log({
      action: 'PUBLISH_TERMS',
      resource: 'content_legal_document',
      resourceId: publishedDocumentId,
      userContext,
      metadata: {
        documentType: LegalDocumentType.TERMS,
        publishedAtUtc: publishedTimestamp.toISOString(),
        publishedSnapshotHashSha256: publishedSnapshotHash,
      },
    });
  }

  async getPublicTerms(): Promise<PublicTermsResponseDto> {
    const document = await this.legalDocRepository.findOne({
      where: { type: LegalDocumentType.TERMS },
    });

    if (
      !document ||
      document.status !== LegalDocumentStatus.PUBLISHED ||
      !document.publishedContent ||
      !document.publishedAt
    ) {
      throw new NotFoundException(
        'Los Términos y Condiciones aún no han sido publicados',
      );
    }

    return PublicTermsResponseDto.fromEntity(document);
  }

  private validateUsefulContent(content: any): boolean {
    if (!content || typeof content !== 'object') {
      return false;
    }

    if (!Array.isArray(content.sections) || content.sections.length === 0) {
      return false;
    }

    for (const section of content.sections) {
      if (!section || typeof section !== 'object') {
        return false;
      }

      if (
        !section.heading ||
        typeof section.heading !== 'string' ||
        section.heading.trim() === ''
      ) {
        return false;
      }

      if (!Array.isArray(section.blocks) || section.blocks.length === 0) {
        return false;
      }

      let hasUsefulBlock = false;
      for (const block of section.blocks) {
        if (!block || typeof block !== 'object') continue;

        if (block.type === LegalBlockType.PARAGRAPH) {
          if (typeof block.text === 'string' && block.text.trim().length > 0) {
            hasUsefulBlock = true;
          }
        } else if (
          block.type === LegalBlockType.BULLET_LIST ||
          block.type === LegalBlockType.NUMBERED_LIST
        ) {
          if (
            Array.isArray(block.items) &&
            block.items.length > 0 &&
            block.items.some(
              (item: any) => typeof item === 'string' && item.trim().length > 0,
            )
          ) {
            hasUsefulBlock = true;
          }
        }
      }

      if (!hasUsefulBlock) {
        return false;
      }
    }

    return true;
  }
}
