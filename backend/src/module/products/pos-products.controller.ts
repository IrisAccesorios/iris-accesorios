import {
  Controller,
  Get,
  Query,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { ProductsService } from './products.service';
import { GetPosProductsQueryDto } from './dto/get-pos-products-query.dto';
import { PosProductResponseDto } from './dto/pos-product-response.dto';
import { PosProductVariantsResponseDto } from './dto/pos-product-variants-response.dto';
import { PaginatedResponseDto } from '../../common/dto/paginated-response.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import {
  Permissions,
  RequireAnyPermission,
} from '../auth/decorators/permissions.decorator';

@ApiTags('Punto de Venta (POS)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pos/products')
export class PosProductsController {
  constructor(private readonly productsService: ProductsService) {}

  // Endpoint compartido POS / Productos: accion autorizada para cajeros POS o gestores de catálogo
  @Get()
  @RequireAnyPermission('pos:read', 'products:read')
  @ApiOperation({
    summary:
      'Obtener catálogo especializado para Punto de Venta (POS) con stock físico y soporte para productos no publicados',
  })
  @ApiResponse({
    status: 200,
    description: 'Catálogo POS filtrado y paginado exitosamente',
    type: PaginatedResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Parámetros de consulta no válidos',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado por falta de permisos',
  })
  async findAll(
    @Query() queryDto: GetPosProductsQueryDto,
  ): Promise<PaginatedResponseDto<PosProductResponseDto>> {
    return this.productsService.findPosProducts(queryDto);
  }

  // Endpoint compartido POS / Productos: accion autorizada para cajeros POS o gestores de catálogo
  @Get(':productId/variants')
  @RequireAnyPermission('pos:read', 'products:read')
  @ApiOperation({
    summary:
      'Obtener matriz de variantes y existencias físicas reales de un producto para el modal POS',
  })
  @ApiResponse({
    status: 200,
    description: 'Matriz de variantes del producto obtenida exitosamente',
    type: PosProductVariantsResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'ID de producto no válido (debe ser un UUID)',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado (Token JWT no proporcionado o inválido)',
  })
  @ApiResponse({
    status: 403,
    description: 'Acceso denegado por falta de permisos',
  })
  @ApiResponse({
    status: 404,
    description: 'Producto no encontrado o eliminado lógicamente',
  })
  async findVariants(
    @Param('productId', ParseUUIDPipe) productId: string,
  ): Promise<PosProductVariantsResponseDto> {
    return this.productsService.findPosProductVariants(productId);
  }
}
