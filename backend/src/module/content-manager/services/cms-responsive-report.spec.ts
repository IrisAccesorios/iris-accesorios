import { PublicHeroBannerResponseDto } from '../dto/public-hero-banner-response.dto';
import { ContentHeroBanner } from '../entities/content-hero-banner.entity';
import { ContentLogoService } from './content-logo.service';

describe('Reporte alpha: CMS responsive y logos por ubicación', () => {
  it('usa la imagen desktop como fallback móvil en un banner existente', () => {
    const banner = {
      id: 'banner-1',
      position: 1,
      link: '/promociones',
      imageAsset: {
        publicUrl: 'https://assets.example/desktop.png',
        originalName: 'desktop.png',
      },
      mobileImageAsset: null,
    } as unknown as ContentHeroBanner;
    const response = PublicHeroBannerResponseDto.fromEntity(banner);
    expect(response.desktopImageUrl).toBe('https://assets.example/desktop.png');
    expect(response.mobileImageUrl).toBe(response.desktopImageUrl);
    expect(response.image?.publicUrl).toBe(response.desktopImageUrl);
  });

  it('exhibe ambas variantes sin reemplazar el asset desktop', () => {
    const banner = {
      id: 'banner-2',
      position: 2,
      link: null,
      imageAsset: { publicUrl: 'https://assets.example/desktop.png' },
      mobileImageAsset: { publicUrl: 'https://assets.example/mobile.png' },
    } as unknown as ContentHeroBanner;
    const response = PublicHeroBannerResponseDto.fromEntity(banner);
    expect(response.desktopImageUrl).toBe('https://assets.example/desktop.png');
    expect(response.mobileImageUrl).toBe('https://assets.example/mobile.png');
  });

  it('resuelve el footer por header y el ERP sin configuración por imagen local', async () => {
    const header = {
      id: 'logo-header',
      placement: 'store_header',
      imageAsset: {
        publicUrl: 'https://assets.example/header.svg',
      },
    };
    const logoRepository = {
      findOne: jest.fn(async ({ where }) =>
        where.placement === 'store_header' ? header : null,
      ),
    };
    const service = new ContentLogoService(
      logoRepository as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    const footer = await service.getResolvedLogoConfig('store_footer');
    expect(footer).toEqual({
      placement: 'store_footer',
      configured: false,
      fallbackFrom: 'store_header',
      logo: header,
    });
    const erp = await service.getResolvedLogoConfig('erp');
    expect(erp).toEqual({
      placement: 'erp',
      configured: false,
      fallbackFrom: 'local',
      logo: null,
    });
    expect(logoRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { placement: 'erp' },
      }),
    );
  });

  it('rechaza ubicaciones de logo desconocidas', async () => {
    const service = new ContentLogoService(
      { findOne: jest.fn() } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
    await expect(
      service.getResolvedLogoConfig('another'),
    ).rejects.toMatchObject({ status: 400 });
  });
});
