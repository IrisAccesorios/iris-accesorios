import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { ContentLegalDocument } from '../../content-manager/entities/content-legal-document.entity';
import {
  LegalDocumentStatus,
  LegalDocumentType,
} from '../../content-manager/enums/legal-document.enum';
import { CustomerLegalAcceptance } from '../entities/customer-legal-acceptance.entity';
import { OrderLegalAcceptance } from '../entities/order-legal-acceptance.entity';
import {
  LegalAcceptanceItemDto,
  LegalDocType,
} from '../dto/legal-acceptance.dto';
import {
  LegalAcceptanceRequiredException,
  LegalDocumentNotPublishedException,
  LegalDocumentVersionChangedException,
  LegalReacceptanceRequiredException,
} from '../exceptions/legal-domain.exceptions';

export interface CurrentLegalVersions {
  TERMS: { versionId: string; publishedAt: Date };
  PRIVACY: { versionId: string; publishedAt: Date };
}

export interface LegalDocumentHistoricalVersion {
  documentType: LegalDocType;
  versionId: string;
  title: string;
  publishedAt: string;
  sections: any[];
}

@Injectable()
export class LegalAcceptanceService {
  private readonly logger = new Logger(LegalAcceptanceService.name);

  constructor(
    @InjectRepository(ContentLegalDocument)
    private readonly legalDocRepo: Repository<ContentLegalDocument>,
    @InjectRepository(CustomerLegalAcceptance)
    private readonly customerAcceptanceRepo: Repository<CustomerLegalAcceptance>,
    @InjectRepository(OrderLegalAcceptance)
    private readonly orderAcceptanceRepo: Repository<OrderLegalAcceptance>,
  ) {}

  /**
   * Extrae o calcula de forma determinista el versionId de un documento publicado.
   */
  resolveVersionId(doc: ContentLegalDocument): string {
    if (doc.publishedContent && doc.publishedContent.versionId) {
      return String(doc.publishedContent.versionId);
    }
    const content = doc.publishedContent || doc.draftContent || {};
    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({ title: content.title, sections: content.sections }),
      )
      .digest('hex')
      .substring(0, 16);
  }

  /**
   * Obtiene las versiones vigentes de TERMS y PRIVACY.
   * Lanza LegalDocumentNotPublishedException si alguno no está publicado.
   */
  async getCurrentVersions(): Promise<CurrentLegalVersions> {
    const docs = await this.legalDocRepo.find({
      where: [
        {
          type: LegalDocumentType.TERMS,
          status: LegalDocumentStatus.PUBLISHED,
        },
        {
          type: LegalDocumentType.PRIVACY,
          status: LegalDocumentStatus.PUBLISHED,
        },
      ],
    });

    const termsDoc = docs.find(
      (d) =>
        d.type === LegalDocumentType.TERMS &&
        d.publishedAt &&
        d.publishedContent,
    );
    const privacyDoc = docs.find(
      (d) =>
        d.type === LegalDocumentType.PRIVACY &&
        d.publishedAt &&
        d.publishedContent,
    );

    const missing: string[] = [];
    if (!termsDoc) missing.push(LegalDocType.TERMS);
    if (!privacyDoc) missing.push(LegalDocType.PRIVACY);

    if (missing.length > 0) {
      throw new LegalDocumentNotPublishedException({
        missingDocuments: missing,
      });
    }

    return {
      TERMS: {
        versionId: this.resolveVersionId(termsDoc!),
        publishedAt: termsDoc!.publishedAt!,
      },
      PRIVACY: {
        versionId: this.resolveVersionId(privacyDoc!),
        publishedAt: privacyDoc!.publishedAt!,
      },
    };
  }

  /**
   * Valida que las aceptaciones enviadas cumplan los requisitos de completitud,
   * consentimiento explícito (accepted: true) y coincidencia exacta con versiones vigentes.
   */
  async validateAcceptances(
    acceptances?: LegalAcceptanceItemDto[],
  ): Promise<CurrentLegalVersions> {
    if (
      !acceptances ||
      !Array.isArray(acceptances) ||
      acceptances.length === 0
    ) {
      throw new LegalAcceptanceRequiredException({
        reason: 'ACCEPTANCES_ARRAY_EMPTY',
        required: [LegalDocType.TERMS, LegalDocType.PRIVACY],
      });
    }

    const termsAcceptance = acceptances.find(
      (a) => a.type === LegalDocType.TERMS,
    );
    const privacyAcceptance = acceptances.find(
      (a) => a.type === LegalDocType.PRIVACY,
    );

    const missingTypes: string[] = [];
    if (!termsAcceptance) missingTypes.push(LegalDocType.TERMS);
    if (!privacyAcceptance) missingTypes.push(LegalDocType.PRIVACY);

    if (missingTypes.length > 0) {
      throw new LegalAcceptanceRequiredException({
        reason: 'MISSING_REQUIRED_DOCUMENT_ACCEPTANCE',
        missing: missingTypes,
      });
    }

    const unacceptedTypes: string[] = [];
    if (termsAcceptance!.accepted !== true)
      unacceptedTypes.push(LegalDocType.TERMS);
    if (privacyAcceptance!.accepted !== true)
      unacceptedTypes.push(LegalDocType.PRIVACY);

    if (unacceptedTypes.length > 0) {
      throw new LegalAcceptanceRequiredException({
        reason: 'DOCUMENT_NOT_EXPLICITLY_ACCEPTED',
        unaccepted: unacceptedTypes,
      });
    }

    const currentVersions = await this.getCurrentVersions();

    const versionMismatches: Array<{
      type: LegalDocType;
      sentVersionId: string;
      expectedVersionId: string;
    }> = [];

    if (termsAcceptance!.versionId !== currentVersions.TERMS.versionId) {
      versionMismatches.push({
        type: LegalDocType.TERMS,
        sentVersionId: termsAcceptance!.versionId,
        expectedVersionId: currentVersions.TERMS.versionId,
      });
    }

    if (privacyAcceptance!.versionId !== currentVersions.PRIVACY.versionId) {
      versionMismatches.push({
        type: LegalDocType.PRIVACY,
        sentVersionId: privacyAcceptance!.versionId,
        expectedVersionId: currentVersions.PRIVACY.versionId,
      });
    }

    if (versionMismatches.length > 0) {
      throw new LegalDocumentVersionChangedException({
        affectedDocuments: versionMismatches,
        currentVersions: {
          TERMS: currentVersions.TERMS.versionId,
          PRIVACY: currentVersions.PRIVACY.versionId,
        },
      });
    }

    return currentVersions;
  }

  /**
   * Registra las aceptaciones legales de un cliente B2C.
   * Admite ejecución dentro de una transacción activa vía EntityManager.
   */
  async recordCustomerAcceptances(
    customerId: string,
    acceptances: LegalAcceptanceItemDto[],
    ipAddress?: string | null,
    userAgent?: string | null,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(CustomerLegalAcceptance)
      : this.customerAcceptanceRepo;

    try {
      for (const item of acceptances) {
        if (!item.accepted) continue;

        const existing = await repo.findOne({
          where: {
            customerId,
            documentType: item.type,
            versionId: item.versionId,
          },
        });

        if (!existing) {
          const record = repo.create({
            customerId,
            documentType: item.type,
            versionId: item.versionId,
            acceptedAt: new Date(),
            ipAddress,
            userAgent,
          });
          await repo.save(record);
        }
      }
    } catch (err: any) {
      // Resiliencia: si la tabla aún no existe en Neon (42P01), se registra advertencia sin tumbar la transacción
      if (err?.code === '42P01' || err?.message?.includes('does not exist')) {
        this.logger.warn(
          `Tabla customer_legal_acceptances aún no migrada. Omitiendo inserción relacional directa: ${err.message}`,
        );
      } else {
        throw err;
      }
    }
  }

  /**
   * Verifica si un cliente autenticado tiene aceptadas las versiones vigentes de ambos documentos.
   */
  async checkCustomerAcceptanceStatus(customerId: string): Promise<{
    requiresAcceptance: boolean;
    documents: Array<{
      type: LegalDocType;
      versionId: string;
      currentVersionId: string;
      accepted: boolean;
      acceptedAt?: Date | null;
    }>;
  }> {
    const currentVersions = await this.getCurrentVersions();

    let termsAccepted: CustomerLegalAcceptance | null = null;
    let privacyAccepted: CustomerLegalAcceptance | null = null;

    try {
      termsAccepted = await this.customerAcceptanceRepo.findOne({
        where: {
          customerId,
          documentType: LegalDocType.TERMS,
          versionId: currentVersions.TERMS.versionId,
        },
      });

      privacyAccepted = await this.customerAcceptanceRepo.findOne({
        where: {
          customerId,
          documentType: LegalDocType.PRIVACY,
          versionId: currentVersions.PRIVACY.versionId,
        },
      });
    } catch (err: any) {
      if (err?.code === '42P01' || err?.message?.includes('does not exist')) {
        this.logger.warn('Tabla customer_legal_acceptances no disponible.');
      } else {
        throw err;
      }
    }

    const isTermsOk = !!termsAccepted;
    const isPrivacyOk = !!privacyAccepted;
    const requiresAcceptance = !isTermsOk || !isPrivacyOk;

    return {
      requiresAcceptance,
      documents: [
        {
          type: LegalDocType.TERMS,
          versionId:
            termsAccepted?.versionId || currentVersions.TERMS.versionId,
          currentVersionId: currentVersions.TERMS.versionId,
          accepted: isTermsOk,
          acceptedAt: termsAccepted?.acceptedAt ?? null,
        },
        {
          type: LegalDocType.PRIVACY,
          versionId:
            privacyAccepted?.versionId || currentVersions.PRIVACY.versionId,
          currentVersionId: currentVersions.PRIVACY.versionId,
          accepted: isPrivacyOk,
          acceptedAt: privacyAccepted?.acceptedAt ?? null,
        },
      ],
    };
  }

  /**
   * Bloquea el checkout si el cliente autenticado no ha aceptado las versiones vigentes.
   */
  async assertCustomerCanCheckout(customerId: string): Promise<void> {
    const status = await this.checkCustomerAcceptanceStatus(customerId);
    if (status.requiresAcceptance) {
      const pendingDocs = status.documents.filter((d) => !d.accepted);
      throw new LegalReacceptanceRequiredException({
        reason: 'PENDING_LEGAL_ACCEPTANCE',
        pendingDocuments: pendingDocs.map((d) => ({
          type: d.type,
          currentVersionId: d.currentVersionId,
        })),
      });
    }
  }

  /**
   * Registra las aceptaciones vinculadas a una orden (ej. Guest Checkout o compra de cliente).
   */
  async recordOrderAcceptances(
    orderId: string,
    acceptances: LegalAcceptanceItemDto[],
    ipAddress?: string | null,
    userAgent?: string | null,
    manager?: EntityManager,
  ): Promise<void> {
    const repo = manager
      ? manager.getRepository(OrderLegalAcceptance)
      : this.orderAcceptanceRepo;

    try {
      for (const item of acceptances) {
        if (!item.accepted) continue;

        const existing = await repo.findOne({
          where: {
            orderId,
            documentType: item.type,
            versionId: item.versionId,
          },
        });

        if (!existing) {
          const record = repo.create({
            orderId,
            documentType: item.type,
            versionId: item.versionId,
            acceptedAt: new Date(),
            ipAddress,
            userAgent,
          });
          await repo.save(record);
        }
      }
    } catch (err: any) {
      if (err?.code === '42P01' || err?.message?.includes('does not exist')) {
        this.logger.warn(
          `Tabla order_legal_acceptances aún no migrada. Omitiendo inserción directa: ${err.message}`,
        );
      } else {
        throw err;
      }
    }
  }

  /**
   * Valida el formato del identificador de versión legal.
   */
  isValidVersionIdFormat(versionId: string): boolean {
    if (!versionId || typeof versionId !== 'string') return false;
    const trimmed = versionId.trim();
    return /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed);
  }

  /**
   * Busca los metadatos o contenido histórico de una versión sin lanzar excepciones.
   * Retorna null si el formato es inválido o no existe en el CMS.
   */
  async findLegalVersionMetadata(
    versionId: string,
  ): Promise<LegalDocumentHistoricalVersion | null> {
    if (!this.isValidVersionIdFormat(versionId)) {
      return null;
    }
    const cleanId = versionId.trim();

    try {
      const docs = await this.legalDocRepo.find();
      for (const doc of docs) {
        // 1. Verificar si coincide con la versión publicada actual
        if (
          doc.status === LegalDocumentStatus.PUBLISHED &&
          doc.publishedContent
        ) {
          const currentVerId = this.resolveVersionId(doc);
          const publishedVerId = doc.publishedContent.versionId;
          if (cleanId === currentVerId || cleanId === publishedVerId) {
            return {
              documentType: (doc.publishedContent.documentType ||
                doc.type) as LegalDocType,
              versionId: cleanId,
              title:
                doc.publishedContent.title ||
                (doc.type === LegalDocumentType.TERMS
                  ? 'Términos y condiciones'
                  : 'Política de privacidad'),
              publishedAt: doc.publishedAt
                ? doc.publishedAt.toISOString()
                : doc.publishedContent.publishedAt || new Date().toISOString(),
              sections: doc.publishedContent.sections || [],
            };
          }
        }

        // 2. Verificar en el historial inmutable de versiones del CMS
        if (
          doc.publishedContent &&
          Array.isArray(doc.publishedContent._versionHistory)
        ) {
          const found = doc.publishedContent._versionHistory.find(
            (h: any) => h && h.versionId === cleanId,
          );
          if (found) {
            return {
              documentType: (found.documentType || doc.type) as LegalDocType,
              versionId: found.versionId,
              title:
                found.title ||
                (doc.type === LegalDocumentType.TERMS
                  ? 'Términos y condiciones'
                  : 'Política de privacidad'),
              publishedAt: found.publishedAt
                ? typeof found.publishedAt === 'string'
                  ? found.publishedAt
                  : new Date(found.publishedAt).toISOString()
                : doc.publishedAt
                  ? doc.publishedAt.toISOString()
                  : new Date().toISOString(),
              sections: found.sections || [],
            };
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(
        `Error al consultar versiones de documentos legales: ${err.message}`,
      );
    }

    return null;
  }

  /**
   * Consulta protegida del documento legal histórico por versionId (BE-03).
   * Lanza BadRequestException (400) si el formato es inválido.
   * Lanza NotFoundException (404) si la versión no se encuentra en el historial.
   */
  async findLegalDocumentVersion(
    versionId: string,
  ): Promise<LegalDocumentHistoricalVersion> {
    if (!this.isValidVersionIdFormat(versionId)) {
      throw new BadRequestException({
        code: 'INVALID_LEGAL_VERSION_ID',
        message: 'Identificador de versión legal inválido',
      });
    }

    const version = await this.findLegalVersionMetadata(versionId);
    if (!version) {
      throw new NotFoundException({
        code: 'LEGAL_DOCUMENT_VERSION_NOT_FOUND',
        message:
          'La versión solicitada carece de contenido histórico recuperable',
      });
    }

    return version;
  }

  /**
   * Obtiene el historial de aceptaciones de un cliente para visualización en el ERP (BE-01).
   * Provee documentType, versionId, acceptedAt, publishedAt e historicalContentAvailable.
   */
  async getCustomerAcceptanceHistory(customerId: string): Promise<any[]> {
    let currentVersions: CurrentLegalVersions | null = null;
    try {
      currentVersions = await this.getCurrentVersions();
    } catch {
      // Si no están publicados, aún se retorna el historial
    }

    try {
      const records = await this.customerAcceptanceRepo.find({
        where: { customerId },
        order: { acceptedAt: 'DESC' },
      });

      const history = await Promise.all(
        records.map(async (rec) => {
          const versionInfo = await this.findLegalVersionMetadata(
            rec.versionId,
          );
          return {
            id: rec.id,
            documentType: rec.documentType,
            versionId: rec.versionId,
            acceptedAt: rec.acceptedAt ? rec.acceptedAt : null,
            publishedAt: versionInfo?.publishedAt
              ? new Date(versionInfo.publishedAt)
              : null,
            historicalContentAvailable: !!versionInfo,
            ipAddress: rec.ipAddress,
            userAgent: rec.userAgent,
            isCurrent: currentVersions
              ? currentVersions[rec.documentType]?.versionId === rec.versionId
              : false,
          };
        }),
      );

      return history;
    } catch (err: any) {
      if (err?.code === '42P01' || err?.message?.includes('does not exist')) {
        return [];
      }
      throw err;
    }
  }

  /**
   * Obtiene las aceptaciones asociadas a una orden para visualización en el ERP (BE-01).
   */
  async getOrderAcceptances(orderId: string): Promise<any[]> {
    try {
      const records = await this.orderAcceptanceRepo.find({
        where: { orderId },
        order: { acceptedAt: 'ASC' },
      });

      return await Promise.all(
        records.map(async (rec) => {
          const versionInfo = await this.findLegalVersionMetadata(
            rec.versionId,
          );
          return {
            id: rec.id,
            documentType: rec.documentType,
            versionId: rec.versionId,
            acceptedAt: rec.acceptedAt ? rec.acceptedAt : null,
            publishedAt: versionInfo?.publishedAt
              ? new Date(versionInfo.publishedAt)
              : null,
            historicalContentAvailable: !!versionInfo,
            ipAddress: rec.ipAddress,
            userAgent: rec.userAgent,
          };
        }),
      );
    } catch (err: any) {
      if (err?.code === '42P01' || err?.message?.includes('does not exist')) {
        return [];
      }
      throw err;
    }
  }

  /**
   * Obtiene el detalle de aceptaciones legales de una orden para el ERP (BE-01).
   * Prioriza la evidencia persistida en order_legal_acceptances y la relaciona con su versión en CMS.
   */
  async getOrderLegalAcceptanceDetails(
    orderId: string,
    fallbackSnapshotAcceptances?: any[],
  ): Promise<any[]> {
    let persistedRecords: OrderLegalAcceptance[] = [];
    try {
      persistedRecords = await this.orderAcceptanceRepo.find({
        where: { orderId },
        order: { acceptedAt: 'ASC' },
      });
    } catch (err: any) {
      if (err?.code !== '42P01' && !err?.message?.includes('does not exist')) {
        this.logger.warn(
          `Error al consultar order_legal_acceptances: ${err.message}`,
        );
      }
    }

    const result: any[] = [];
    const processedTypes = new Set<string>();

    for (const rec of persistedRecords) {
      processedTypes.add(rec.documentType);
      const versionInfo = await this.findLegalVersionMetadata(rec.versionId);
      result.push({
        id: rec.id,
        documentType: rec.documentType,
        versionId: rec.versionId,
        acceptedAt: rec.acceptedAt ? rec.acceptedAt : null,
        publishedAt: versionInfo?.publishedAt
          ? new Date(versionInfo.publishedAt)
          : null,
        historicalContentAvailable: !!versionInfo,
        ipAddress: rec.ipAddress,
        userAgent: rec.userAgent,
      });
    }

    // Reconciliar con contactSnapshot.legalAcceptances para órdenes previas o evidencias complementarias
    if (Array.isArray(fallbackSnapshotAcceptances)) {
      for (const item of fallbackSnapshotAcceptances) {
        const docType = item.documentType || item.type;
        if (!docType || processedTypes.has(docType)) continue;

        processedTypes.add(docType);
        const versionId = item.versionId || '';
        const versionInfo = versionId
          ? await this.findLegalVersionMetadata(versionId)
          : null;
        result.push({
          documentType: docType,
          versionId,
          acceptedAt: item.acceptedAt ? new Date(item.acceptedAt) : null,
          publishedAt: versionInfo?.publishedAt
            ? new Date(versionInfo.publishedAt)
            : null,
          historicalContentAvailable: !!versionInfo,
        });
      }
    }

    return result;
  }
}
