import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ContentAboutUsAdminController } from './content-about-us-admin.controller';
import { ContentAboutUsAdminService } from '../services/content-about-us-admin.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { AboutUsBlockType, AboutUsPageStatus } from '../enums/about-us.enum';
import {
  AboutUsAdminResponseDto,
  AboutUsBlockAdminResponseDto,
} from '../dto/about-us-admin-response.dto';

describe('ContentAboutUsAdminController (*.spec.ts)', () => {
  let controller: ContentAboutUsAdminController;
  let service: jest.Mocked<Partial<ContentAboutUsAdminService>>;
  let reflector: Reflector;

  const mockAdminPageDto: AboutUsAdminResponseDto = {
    id: 'page-uuid-1',
    status: AboutUsPageStatus.DRAFT,
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    blocks: [
      {
        id: 'block-1',
        type: AboutUsBlockType.HISTORY,
        draftText: 'Texto borrador historia',
        draftImage: null,
        publishedText: null,
        publishedImage: null,
        updatedAt: new Date(),
      },
      {
        id: 'block-2',
        type: AboutUsBlockType.MISSION,
        draftText: 'Texto borrador misión',
        draftImage: null,
        publishedText: null,
        publishedImage: null,
        updatedAt: new Date(),
      },
      {
        id: 'block-3',
        type: AboutUsBlockType.VISION,
        draftText: 'Texto borrador visión',
        draftImage: null,
        publishedText: null,
        publishedImage: null,
        updatedAt: new Date(),
      },
    ],
  };

  const mockBlockDto: AboutUsBlockAdminResponseDto = {
    id: 'block-1',
    type: AboutUsBlockType.HISTORY,
    draftText: 'Texto borrador modificado',
    draftImage: {
      id: 'media-1',
      publicUrl: 'https://cdn.example.com/image.webp',
      widthPx: 1200,
      heightPx: 800,
      alt: 'image.jpg',
    },
    publishedText: null,
    publishedImage: null,
    updatedAt: new Date(),
  };

  const mockUserReq = {
    user: {
      id: 'admin-uuid-1',
      email: 'admin@enterprise.com',
      roles: ['ADMIN'],
    },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'Jest-Agent' },
  };

  beforeEach(async () => {
    service = {
      getAdminPage: jest.fn().mockResolvedValue(mockAdminPageDto),
      updateBlockDraft: jest.fn().mockResolvedValue(mockBlockDto),
      publishAboutUs: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentAboutUsAdminController],
      providers: [
        { provide: ContentAboutUsAdminService, useValue: service },
        Reflector,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ContentAboutUsAdminController>(
      ContentAboutUsAdminController,
    );
    reflector = module.get<Reflector>(Reflector);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('getPage()', () => {
    it('debe invocar service.getAdminPage() y retornar la respuesta envuelta', async () => {
      const result = await controller.getPage();

      expect(service.getAdminPage).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockAdminPageDto);
      expect(result.timestamp).toBeDefined();
    });

    it('debe exigir permiso CONTENT_READ en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.getPage,
      );
      expect(permissions).toContain('CONTENT_READ');
    });
  });

  describe('updateBlockDraft()', () => {
    it('debe invocar service.updateBlockDraft con los parámetros correctos', async () => {
      const dto = { text: 'Texto borrador modificado' };
      const result = await controller.updateBlockDraft(
        AboutUsBlockType.HISTORY,
        dto,
        undefined,
        mockUserReq,
      );

      expect(service.updateBlockDraft).toHaveBeenCalledWith(
        AboutUsBlockType.HISTORY,
        dto,
        undefined,
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockBlockDto);
    });

    it('debe exigir permiso CONTENT_WRITE en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.updateBlockDraft,
      );
      expect(permissions).toContain('CONTENT_WRITE');
    });
  });

  describe('publish()', () => {
    it('debe invocar service.publishAboutUs con el contexto del usuario y retornar mensaje envuelto', async () => {
      const result = await controller.publish(mockUserReq);

      expect(service.publishAboutUs).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'admin-uuid-1',
          email: 'admin@enterprise.com',
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data).toEqual({
        message: 'Página de Sobre Nosotros publicada exitosamente',
      });
      expect(result.timestamp).toBeDefined();
    });

    it('debe exigir permiso CONTENT_PUBLISH en metadata', () => {
      const permissions = reflector.get<string[]>(
        'permissions',
        controller.publish,
      );
      expect(permissions).toContain('CONTENT_PUBLISH');
    });
  });
});
