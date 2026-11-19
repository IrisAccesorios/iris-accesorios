import { Controller, Get, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { HeroBannerService } from '../services/hero-banner.service';
import { PublicHeroBannerResponseDto } from '../dto/public-hero-banner-response.dto';

@ApiTags('Public - Content Hero Banner')
@Controller('public/content/home/hero-banners')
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
