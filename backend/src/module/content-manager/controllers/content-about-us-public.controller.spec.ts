import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ContentAboutUsPublicController } from './content-about-us-public.controller';
import { ContentAboutUsAdminService } from '../services/content-about-us-admin.service';
import { PublicAboutUsResponseDto } from '../dto/public-about-us-response.dto';
import { AboutUsBlockType } from '../enums/about-us.enum';

describe('ContentAboutUsPublicController (*.spec.ts)', () => {
  let controller: ContentAboutUsPublicController;
  let service: jest.Mocked<Partial<ContentAboutUsAdminService>>;

  const mockPublicResponse: PublicAboutUsResponseDto = {
    publishedAt: new Date('2026-09-24T18:00:00.000Z'),
    blocks: [
      {
        type: AboutUsBlockType.HISTORY,
        text: 'Nuestra Historia',
        image: {
          id: 'asset-1',
          publicUrl: 'https://cdn.example.com/history.webp',
          widthPx: 1200,
          heightPx: 800,
          alt: 'history.webp',
        },
      },
      {
        type: AboutUsBlockType.MISSION,
        text: 'Nuestra Misión',
        image: {
          id: 'asset-2',
          publicUrl: 'https://cdn.example.com/mission.webp',
          widthPx: 1200,
          heightPx: 800,
          alt: 'mission.webp',
        },
      },
      {
        type: AboutUsBlockType.VISION,
        text: 'Nuestra Visión',
        image: {
          id: 'asset-3',
          publicUrl: 'https://cdn.example.com/vision.webp',
          widthPx: 1200,
          heightPx: 800,
          alt: 'vision.webp',
        },
      },
    ],
  };

  beforeEach(async () => {
    service = {
      getPublicAboutUs: jest.fn().mockResolvedValue(mockPublicResponse),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ContentAboutUsPublicController],
      providers: [
        { provide: ContentAboutUsAdminService, useValue: service },
      ],
    }).compile();

    controller = module.get<ContentAboutUsPublicController>(
      ContentAboutUsPublicController,
    );
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('getPublicAboutUs()', () => {
    it('debe invocar service.getPublicAboutUs y retornar el snapshot público', async () => {
      const result = await controller.getPublicAboutUs();

      expect(service.getPublicAboutUs).toHaveBeenCalledTimes(1);
      expect(result).toEqual(mockPublicResponse);
      expect(result.blocks).toHaveLength(3);
      expect(result.blocks[0].type).toBe(AboutUsBlockType.HISTORY);
    });

    it('debe propagar NotFoundException si la página nunca ha sido publicada', async () => {
      (service.getPublicAboutUs as jest.Mock).mockRejectedValueOnce(
        new NotFoundException(
          'La página de Sobre Nosotros aún no ha sido publicada',
        ),
      );

      await expect(controller.getPublicAboutUs()).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
