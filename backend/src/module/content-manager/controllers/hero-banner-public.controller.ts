import {
  Controller,
  Get,
  Header,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { HeroBannerService } from '../services/hero-banner.service';
import { PublicHeroBannerResponseDto } from '../dto/public-hero-banner-response.dto';
import { NoCacheInterceptor } from '../../../common/interceptors/no-cache.interceptor';

@ApiTags('Public - Content Hero Banner')
@Controller(['content/home/hero-banners', 'public/content/home/hero-banners'])
@UseInterceptors(NoCacheInterceptor)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class HeroBannerPublicController {
  constructor(private readonly heroBannerService: HeroBannerService) {}

  @Get()
  @Header('Cache-Control', 'no-cache, no-store, must-revalidate')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @ApiOperation({
    summary:
      'Consultar listado público de hero banners activos ordenados por posición',
  })
  @ApiResponse({
    status: 200,
    description:
      'Arreglo ordenado sin autenticación de hero banners vigentes y activos.',
    type: [PublicHeroBannerResponseDto],
  })
  async getPublicBanners(): Promise<PublicHeroBannerResponseDto[]> {
    return this.heroBannerService.findPublicHeroBanners();
  }
}
