import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { ContentFooterConfig } from '../entities/content-footer-config.entity';
import { UpdateFooterDto } from '../dto/update-footer.dto';
import {
  FooterAdminResponseDto,
  PublicFooterResponseDto,
} from '../dto/footer-response.dto';
import { AuditService } from './audit.service';
import { CurrentUserContext } from '../interfaces/user-context.interface';

@Injectable()
export class ContentFooterService {
  private readonly logger = new Logger(ContentFooterService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ContentFooterConfig)
    private readonly footerRepository: Repository<ContentFooterConfig>,
    private readonly auditService: AuditService,
  ) {}

  async getFooterAdmin(): Promise<FooterAdminResponseDto> {
    const footer = await this.footerRepository.findOne({
      where: { singletonKey: 1 },
    });

    if (!footer) {
      throw new NotFoundException(
        'Configuración de pie de página no encontrada',
      );
    }

    return FooterAdminResponseDto.fromEntity(footer);
  }

  async getFooterPublic(): Promise<PublicFooterResponseDto> {
    const footer = await this.footerRepository.findOne({
      where: { singletonKey: 1 },
    });

    if (!footer) {
      throw new NotFoundException(
        'Configuración de pie de página no encontrada',
      );
    }

    return PublicFooterResponseDto.fromEntity(footer);
  }

  async updateFooter(
    dto: UpdateFooterDto,
    userContext?: CurrentUserContext,
  ): Promise<FooterAdminResponseDto> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    let savedFooter: ContentFooterConfig;
    let previousState: Record<string, any>;

    try {
      const footer = await queryRunner.manager
        .createQueryBuilder(ContentFooterConfig, 'footer')
        .setLock('pessimistic_write')
        .where('footer.singletonKey = :singletonKey', { singletonKey: 1 })
        .getOne();

      if (!footer) {
        throw new NotFoundException(
          'Configuración de pie de página no encontrada',
        );
      }

      previousState = {
        address: footer.address,
        email: footer.email,
        phone: footer.phone,
        facebookUrl: footer.facebookUrl,
        instagramUrl: footer.instagramUrl,
        tiktokUrl: footer.tiktokUrl,
        xUrl: footer.xUrl,
        description: footer.description,
      };

      const updatableKeys: (keyof UpdateFooterDto)[] = [
        'address',
        'email',
        'phone',
        'facebookUrl',
        'instagramUrl',
        'tiktokUrl',
        'xUrl',
        'description',
      ];

      for (const key of updatableKeys) {
        if (dto[key] !== undefined) {
          (footer as any)[key] = dto[key];
        }
      }

      savedFooter = await queryRunner.manager.save(ContentFooterConfig, footer);
      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      this.logger.error(
        `Error al actualizar la configuración del footer: ${error instanceof Error ? error.message : error}`,
      );
      throw error;
    } finally {
      await queryRunner.release();
    }

    const newState = {
      address: savedFooter.address,
      email: savedFooter.email,
      phone: savedFooter.phone,
      facebookUrl: savedFooter.facebookUrl,
      instagramUrl: savedFooter.instagramUrl,
      tiktokUrl: savedFooter.tiktokUrl,
      xUrl: savedFooter.xUrl,
      description: savedFooter.description,
    };

    await this.auditService.log({
      action: 'UPDATE_FOOTER',
      resource: 'content_footer_config',
      resourceId: savedFooter.id,
      userContext,
      previousState,
      newState,
    });

    return FooterAdminResponseDto.fromEntity(savedFooter);
  }
}
