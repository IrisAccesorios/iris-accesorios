import {
  Controller,
  Get,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { HomeShowcaseService } from '../services/home-showcase.service';
import { HomeShowcaseQueryDto } from '../dto/home-showcase-query.dto';
import {
  HomeProductCardEnvelopeDto,
  HomeProductCardResponseDto,
} from '../dto/home-product-card-response.dto';

/**
 * DELIMITACIÓN DE ALCANCE Y ARQUITECTURA (Subtareas 19 y 20):
 *
 * Controlador público de solo lectura para las vitrinas automáticas de la página de inicio (Home):
 * - Más vendidos (Best Sellers)
 * - Novedades (New Arrivals)
 * - Ofertas (Offers)
 *
 * No utiliza guards de autenticación ni tokens JWT.
 * El contenido de la sección "¿Por qué elegirnos?" (US-42) no posee endpoint backend
 * al ser contenido institucional estático gestionado en el Frontend.
 */
@ApiTags('Public - Content Home Showcase')
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('public/content/home')
export class HomeShowcasePublicController {
  constructor(private readonly homeShowcaseService: HomeShowcaseService) {}

  @Get('best-sellers')
  @ApiOperation({
    summary: 'Consultar escaparate de productos Más Vendidos para Home',
    description:
      'Calcula dinámicamente los productos más vendidos agregando las unidades de órdenes completadas o confirmadas (excluyendo órdenes canceladas). Aplica desempate determinista por fecha de creación y UUID. Si no existen ventas registradas, retorna HTTP 200 con un arreglo vacío [] en el envelope estándar.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Lista de productos más vendidos proyectada para el storefront de Home.',
    type: HomeProductCardEnvelopeDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Parámetro query "limit" inválido (debe ser un entero entre 1 y 20).',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getBestSellers(
    @Query() query: HomeShowcaseQueryDto,
  ): Promise<HomeProductCardEnvelopeDto<HomeProductCardResponseDto[]>> {
    const data = await this.homeShowcaseService.getBestSellers(query?.limit);
    return HomeProductCardEnvelopeDto.wrap(data);
  }

  @Get('new-arrivals')
  @ApiOperation({
    summary: 'Consultar escaparate de Novedades para Home',
    description:
      'Obtiene los productos ingresados más recientemente según la fecha de creación en Inventario (inventory.created_at). Excluye productos inactivos, no publicados o sin stock disponible. Aplica desempate determinista por UUID. Si no existen productos elegibles, retorna HTTP 200 con un arreglo vacío [] en el envelope estándar.',
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de novedades proyectada para el storefront de Home.',
    type: HomeProductCardEnvelopeDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Parámetro query "limit" inválido (debe ser un entero entre 1 y 20).',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getNewArrivals(
    @Query() query: HomeShowcaseQueryDto,
  ): Promise<HomeProductCardEnvelopeDto<HomeProductCardResponseDto[]>> {
    const data = await this.homeShowcaseService.getNewArrivals(query?.limit);
    return HomeProductCardEnvelopeDto.wrap(data);
  }

  @Get('offers')
  @ApiOperation({
    summary: 'Consultar escaparate de Ofertas y Promociones vigentes para Home',
    description:
      'Filtra los productos con descuento activo (discount > 0) cuya fecha actual se encuentre dentro de la ventana de vigencia (discountStartsAt y discountEndsAt). Ordena deterministamente por mayor porcentaje de descuento y UUID. Si no existen ofertas activas, retorna HTTP 200 con un arreglo vacío [] en el envelope estándar.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Lista de ofertas proyectada con precio efectivo y porcentaje de descuento.',
    type: HomeProductCardEnvelopeDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Parámetro query "limit" inválido (debe ser un entero entre 1 y 20).',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno en el servidor.',
  })
  async getOffers(
    @Query() query: HomeShowcaseQueryDto,
  ): Promise<HomeProductCardEnvelopeDto<HomeProductCardResponseDto[]>> {
    const data = await this.homeShowcaseService.getOffers(query?.limit);
    return HomeProductCardEnvelopeDto.wrap(data);
  }
}
