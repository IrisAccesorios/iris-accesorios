import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContentMediaAsset } from './entities/content-media-asset.entity';
import { ContentHeroBanner } from './entities/content-hero-banner.entity';
import { ContentLogoConfig } from './entities/content-logo-config.entity';
import { ContentService } from './entities/content-service.entity';
import { ContentAboutUsPage } from './entities/content-about-us-page.entity';
import { ContentAboutUsBlock } from './entities/content-about-us-block.entity';
import { ContentFooterConfig } from './entities/content-footer-config.entity';
import { ContentLegalDocument } from './entities/content-legal-document.entity';
import { MEDIA_STORAGE_PORT } from './constants/content-manager.constants';
import { S3MediaStorageAdapter } from './adapters/s3-media-storage.adapter';
import { MediaProcessingService } from './services/media-processing.service';
import { AssetReferenceCheckerService } from './services/asset-reference-checker.service';
import { ContentMediaService } from './services/content-media.service';
import { PublicContentController } from './controllers/public-content.controller';
import { AdminContentController } from './controllers/admin-content.controller';
import { HeroBannerAdminController } from './controllers/hero-banner-admin.controller';
import { HeroBannerPublicController } from './controllers/hero-banner-public.controller';
import { ContentLogoAdminController } from './controllers/content-logo-admin.controller';
import { ContentLogoPublicController } from './controllers/content-logo-public.controller';
import { ContentServicesAdminController } from './controllers/content-services-admin.controller';
import { ContentServicesPublicController } from './controllers/content-services-public.controller';
import { ContentAboutUsAdminController } from './controllers/content-about-us-admin.controller';
import { ContentAboutUsPublicController } from './controllers/content-about-us-public.controller';
import { ContentFooterAdminController } from './controllers/content-footer-admin.controller';
import { ContentFooterPublicController } from './controllers/content-footer-public.controller';
import { ContentTermsAdminController } from './controllers/content-terms-admin.controller';
import { ContentTermsPublicController } from './controllers/content-terms-public.controller';
import { ContentPrivacyAdminController } from './controllers/content-privacy-admin.controller';
import { ContentPrivacyPublicController } from './controllers/content-privacy-public.controller';
import { ContentLegalVersionsAdminController } from './controllers/content-legal-versions-admin.controller';
import { HomeShowcasePublicController } from './controllers/home-showcase-public.controller';
import { LegalModule } from '../legal/legal.module';

import { ContentHeroBannerRepository } from './repositories/content-hero-banner.repository';
import { ContentAboutUsRepository } from './repositories/content-about-us.repository';
import { AuditService } from './services/audit.service';
import { HeroBannerAdminService } from './services/hero-banner-admin.service';
import { HeroBannerService } from './services/hero-banner.service';
import { ContentLogoService } from './services/content-logo.service';
import { ContentServicesAdminService } from './services/content-services-admin.service';
import { ContentAboutUsAdminService } from './services/content-about-us-admin.service';
import { ContentFooterService } from './services/content-footer.service';
import { ContentTermsService } from './services/content-terms.service';
import { ContentPrivacyService } from './services/content-privacy.service';
import { HomeShowcaseService } from './services/home-showcase.service';

@Module({
  imports: [
    LegalModule,
    TypeOrmModule.forFeature([
      ContentMediaAsset,
      ContentHeroBanner,
      ContentLogoConfig,
      ContentService,
      ContentAboutUsPage,
      ContentAboutUsBlock,
      ContentFooterConfig,
      ContentLegalDocument,
    ]),
  ],
  controllers: [
    PublicContentController,
    AdminContentController,
    HeroBannerAdminController,
    HeroBannerPublicController,
    ContentLogoAdminController,
    ContentLogoPublicController,
    ContentServicesAdminController,
    ContentServicesPublicController,
    ContentAboutUsAdminController,
    ContentAboutUsPublicController,
    ContentFooterAdminController,
    ContentFooterPublicController,
    ContentTermsAdminController,
    ContentTermsPublicController,
    ContentPrivacyAdminController,
    ContentPrivacyPublicController,
    ContentLegalVersionsAdminController,
    HomeShowcasePublicController,
  ],
  providers: [
    S3MediaStorageAdapter,
    {
      provide: MEDIA_STORAGE_PORT,
      useFactory: (s3Adapter: S3MediaStorageAdapter) => {
        // Neon es el almacenamiento obligatorio para nuevas cargas.
        return s3Adapter;
      },
      inject: [S3MediaStorageAdapter],
    },
    MediaProcessingService,
    AssetReferenceCheckerService,
    ContentMediaService,
    ContentHeroBannerRepository,
    AuditService,
    HeroBannerAdminService,
    HeroBannerService,
    ContentLogoService,
    ContentServicesAdminService,
    ContentAboutUsRepository,
    ContentAboutUsAdminService,
    ContentFooterService,
    ContentTermsService,
    ContentPrivacyService,
    HomeShowcaseService,
  ],
  exports: [
    TypeOrmModule,
    MEDIA_STORAGE_PORT,
    MediaProcessingService,
    AssetReferenceCheckerService,
    ContentMediaService,
    ContentHeroBannerRepository,
    AuditService,
    HeroBannerAdminService,
    HeroBannerService,
    ContentLogoService,
    ContentServicesAdminService,
    ContentAboutUsRepository,
    ContentAboutUsAdminService,
    ContentFooterService,
    ContentTermsService,
    ContentPrivacyService,
    HomeShowcaseService,
  ],
})
export class ContentManagerModule {}
