import {
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ContentMediaAsset } from '../entities/content-media-asset.entity';

export interface ActiveSectionReference {
  sectionName: 'Hero' | 'Logo' | 'Servicios' | 'Sobre Nosotros' | string;
  referenceId?: string;
  detail?: string;
}

export type SectionReferenceProvider = (
  assetId: string,
) => Promise<ActiveSectionReference[]>;

@Injectable()
export class AssetReferenceCheckerService {
  private readonly logger = new Logger(AssetReferenceCheckerService.name);
  private readonly referenceProviders: SectionReferenceProvider[] = [];

  constructor(
    @InjectRepository(ContentMediaAsset)
    private readonly mediaAssetRepository: Repository<ContentMediaAsset>,
  ) {}

  registerReferenceProvider(provider: SectionReferenceProvider): void {
    this.referenceProviders.push(provider);
  }

  async getActiveReferences(
    assetId: string,
  ): Promise<ActiveSectionReference[]> {
    const references: ActiveSectionReference[] = [];

    for (const provider of this.referenceProviders) {
      try {
        const found = await provider(assetId);
        if (found && found.length > 0) {
          references.push(...found);
        }
      } catch (error) {
        this.logger.error(
          `Error al verificar referencias con proveedor para asset ${assetId}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }

    return references;
  }

  async canDeleteAsset(assetId: string): Promise<boolean> {
    const activeReferences = await this.getActiveReferences(assetId);
    return activeReferences.length === 0;
  }

  /**
   * Elimina un asset (soft-delete) previa validación de dependencias en secciones activas.
   */
  async deleteAsset(
    assetId: string,
  ): Promise<{ success: boolean; id: string; message: string }> {
    const asset = await this.mediaAssetRepository.findOne({
      where: { id: assetId },
    });

    if (!asset) {
      throw new NotFoundException(
        `El asset multimedia con ID '${assetId}' no existe o ya fue eliminado.`,
      );
    }

    const activeReferences = await this.getActiveReferences(assetId);
    if (activeReferences.length > 0) {
      const sections = [
        ...new Set(activeReferences.map((ref) => ref.sectionName)),
      ].join(', ');

      throw new ConflictException(
        `No se puede eliminar el asset multimedia porque está vinculado activamente a las secciones: [${sections}]. Desvincúlelo antes de proceder.`,
      );
    }

    await this.mediaAssetRepository.softDelete(assetId);

    return {
      success: true,
      id: assetId,
      message: 'Asset multimedia eliminado correctamente.',
    };
  }
}
