import { Controller, Get, Query, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ProductsService } from './products.service';
import { PublicProductFilterDto } from './dto/public-product-filter.dto';
import { RelatedProductsQueryDto } from './dto/related-products-query.dto';
import {
  PublicProductResponseDto,
  PublicProductDetailResponseDto,
} from './dto/public-product-response.dto';
import {
  PublicProductFilterOptionsQueryDto,
  PublicProductFilterOptionsResponseDto,
} from './dto/public-product-filter-options.dto';
import { SingleResponse } from '../../common/interfaces/api-response.interface';
import { PaginatedResponseDto } from '../../common/dto/paginated-response.dto';

@ApiTags('Catálogo E-Commerce')
@Controller('ecommerce/products')
export class EcommerceProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @ApiOperation({
    summary:
      'Obtener catálogo público de productos para e-commerce v1.2',
    description:
      'Permite búsqueda y filtros combinados por catálogo (A: indumentaria, B: joyería, C: general).\n' +
      '• Semántica OR intra-grupo: multiples valores en el mismo filtro (ej. brands=Nike,Adidas o colors=Negro,Blanco) aplican operador OR.\n' +
      '• Semántica AND entre grupos: filtros de grupos distintos (ej. brands=Nike & sizes=M & minPrice=20) aplican operador AND.\n' +
      '• Correlación estricta de atributos: filtros de variante en el mismo producto (ej. Caso Joyería: materials=Gold & detailColors=rojo) ' +
      'exigen que ambos atributos coexistan en una misma variante física (EXISTS correlacionado).\n' +
      '• Precios efectivos: minPrice y maxPrice evalúan el precio final con descuentos activos.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Catálogo de productos públicos filtrado y paginado exitosamente',
    type: PaginatedResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Parámetros de consulta no válidos (ej. availability=OUT_OF_STOCK, gender no permitido, o limit > 100)',
  })
  async findAll(
    @Query() filterDto: PublicProductFilterDto,
  ): Promise<PaginatedResponseDto<PublicProductResponseDto>> {
    return this.productsService.findEcommerceProducts(filterDto);
  }

  @Get('filter-options')
  @ApiOperation({
    summary:
      'Obtener opciones de filtros disponibles para el catálogo e-commerce según contexto de catálogo',
  })
  @ApiResponse({
    status: 200,
    description:
      'Opciones de filtros disponibles agrupadas uniformemente por catálogo',
    type: PublicProductFilterOptionsResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Parámetros de consulta no válidos',
  })
  async getFilterOptions(
    @Query() queryDto: PublicProductFilterOptionsQueryDto,
  ): Promise<PublicProductFilterOptionsResponseDto> {
    return this.productsService.getEcommerceFilterOptions(queryDto);
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Obtener detalle público comercial de un producto por ID (Diferencia PRODUCT_NOT_FOUND y PRODUCT_NOT_PUBLISHED)',
  })
  @ApiResponse({
    status: 200,
    description: 'Detalle público comercial del producto obtenido exitosamente',
    type: PublicProductDetailResponseDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'ID de producto no válido (debe ser un UUID) o el producto no está publicado (PRODUCT_NOT_PUBLISHED)',
  })
  @ApiResponse({
    status: 404,
    description: 'Producto no encontrado (PRODUCT_NOT_FOUND)',
  })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<SingleResponse<PublicProductDetailResponseDto>> {
    const product = await this.productsService.findEcommerceProductById(id);
    return { data: product };
  }

  @Get(':id/related')
  @ApiOperation({
    summary:
      'Obtener productos relacionados priorizados por categoría y género (Excluye el producto actual y aplica regla de publicación)',
  })
  @ApiResponse({
    status: 200,
    description:
      'Lista de tarjetas públicas de productos relacionados obtenida exitosamente',
    type: [PublicProductResponseDto],
  })
  @ApiResponse({
    status: 400,
    description: 'ID no válido o parámetro limit fuera de rango (1 a 20)',
  })
  @ApiResponse({
    status: 404,
    description: 'Producto base no encontrado (PRODUCT_NOT_FOUND)',
  })
  async findRelated(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() queryDto: RelatedProductsQueryDto,
  ): Promise<PublicProductResponseDto[]> {
    return this.productsService.findRelatedProducts(id, queryDto);
  }
}
