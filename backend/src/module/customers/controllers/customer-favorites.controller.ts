import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  BadRequestException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBody,
  ApiBearerAuth,
  ApiResponse,
  ApiParam,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CustomerFavoritesService } from '../customer-favorites.service';
import { CustomerJwtAuthGuard } from '../guards/customer-jwt-auth.guard';
import { NoCacheInterceptor } from '../../../common/interceptors/no-cache.interceptor';
import { CurrentCustomer } from '../decorators/current-customer.decorator';
import type { CurrentCustomerPayload } from '../decorators/current-customer.decorator';
import { CreateFavoriteDto } from '../dto/create-favorite.dto';
import { FavoritesQueryDto } from '../dto/favorites-query.dto';
import {
  FavoriteResponseDto,
  PaginatedFavoritesResponseDto,
} from '../dto/favorite-response.dto';
import { FavoriteStatusResponseDto } from '../dto/favorite-status-response.dto';

@ApiTags('Customer Favorites')
@ApiBearerAuth()
@ApiUnauthorizedResponse({
  description:
    'No autorizado: Token de acceso no válido, ausente o expirado (UNAUTHORIZED / TOKEN_EXPIRED)',
})
@UseGuards(CustomerJwtAuthGuard)
@UseInterceptors(NoCacheInterceptor)
@Controller('customers/me/favorites')
export class CustomerFavoritesController {
  constructor(
    private readonly customerFavoritesService: CustomerFavoritesService,
  ) {}

  /**
   * Resuelve el ID efectivo del cliente a partir de la identidad autenticada.
   * BE-FIX-FAV-05: Deriva customerId del JWT y previene ataques IDOR ignorando
   * cualquier customerId enviado en el body, query o path salvo que el llamador
   * posea permisos administrativos explícitos.
   */
  private resolveEffectiveCustomerId(
    authenticatedUser: any,
    requestedCustomerId?: string,
  ): string {
    const authId =
      authenticatedUser?.id ||
      authenticatedUser?.customerId ||
      authenticatedUser?.sub ||
      authenticatedUser?.user?.id ||
      authenticatedUser?.user?.customerId;

    if (!authId) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'UNAUTHORIZED',
        message:
          'Acceso no autorizado. Identidad de cliente no encontrada en el token.',
        error: 'Unauthorized',
      });
    }

    const role =
      authenticatedUser?.role ||
      authenticatedUser?.user?.role ||
      authenticatedUser?.type ||
      authenticatedUser?.user?.type;

    const roles =
      authenticatedUser?.roles || authenticatedUser?.user?.roles || [];

    const isAdmin =
      role === 'admin' ||
      role === 'ADMIN' ||
      roles?.includes?.('admin') ||
      roles?.includes?.('ADMIN');

    // Si posee permiso administrativo y especifica un cliente, se respeta;
    // de lo contrario, se ignora todo ID externo y se fuerza estrictamente el authId.
    if (isAdmin && requestedCustomerId) {
      return requestedCustomerId;
    }

    return authId;
  }

  @ApiOperation({
    summary:
      'GET /api/v1/customers/me/favorites — Obtener la lista paginada de favoritos del cliente autenticado',
  })
  @ApiResponse({
    status: 200,
    description:
      'Lista paginada de favoritos con resúmenes de producto para la grilla del e-commerce',
    type: PaginatedFavoritesResponseDto,
  })
  @Get()
  async getMyFavorites(
    @Req() req: any,
    @Query() query: FavoritesQueryDto,
    @CurrentCustomer() customer?: CurrentCustomerPayload,
  ) {
    const authUser = customer || req?.user || req;
    const customerId = this.resolveEffectiveCustomerId(
      authUser,
      query?.customerId,
    );

    const headerBranchId = req?.headers?.['x-branch-id'];
    const branchId = query?.branchId || headerBranchId;
    const effectiveQuery: FavoritesQueryDto = branchId
      ? { ...query, branchId }
      : query;

    const result = await this.customerFavoritesService.findAll(
      customerId,
      effectiveQuery,
    );
    return {
      success: true,
      data: result,
    };
  }

  @ApiOperation({
    summary:
      'POST /api/v1/customers/me/favorites — Agregar un producto a la lista de favoritos',
    description:
      'BE-FIX-FAV-06: Alta idempotente y tolerante a conflictos. Si el producto ya se encontraba en favoritos, retorna el registro existente sin duplicar filas.',
  })
  @ApiBody({ type: CreateFavoriteDto })
  @ApiResponse({
    status: 201,
    description:
      'Producto agregado o confirmado en favoritos correctamente (alta idempotente)',
    type: FavoriteResponseDto,
  })
  @ApiResponse({
    status: 404,
    description:
      'El producto especificado no existe o está eliminado (PRODUCT_NOT_FOUND)',
  })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async addFavorite(
    @Req() req: any,
    @Body() dto: CreateFavoriteDto,
    @CurrentCustomer() customer?: CurrentCustomerPayload,
  ) {
    const authUser = customer || req?.user || req;
    const customerId = this.resolveEffectiveCustomerId(
      authUser,
      dto?.customerId,
    );

    const headerBranchId = req?.headers?.['x-branch-id'];
    const branchId = dto?.branchId || headerBranchId;

    const favorite = branchId
      ? await this.customerFavoritesService.add(
          customerId,
          dto.productId,
          branchId,
        )
      : await this.customerFavoritesService.add(
          customerId,
          dto.productId,
        );

    return {
      success: true,
      data: favorite,
    };
  }

  @ApiOperation({
    summary:
      'GET /api/v1/customers/me/favorites/:productId/status — Estado de favorito de un producto (botón de corazón global)',
  })
  @ApiParam({
    name: 'productId',
    description: 'UUID v4 del producto a verificar',
    type: String,
  })
  @ApiResponse({
    status: 200,
    description: 'Estado de favorito del producto',
    type: FavoriteStatusResponseDto,
  })
  @Get(':productId/status')
  async checkIsFavoriteStatus(
    @Req() req: any,
    @Param(
      'productId',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () =>
          new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del producto debe ser un UUID versión 4 válido',
          }),
      }),
    )
    productId: string,
    @CurrentCustomer() customer?: CurrentCustomerPayload,
  ) {
    const authUser = customer || req?.user || req;
    const customerId = this.resolveEffectiveCustomerId(authUser);

    const status = await this.customerFavoritesService.isFavorite(
      customerId,
      productId,
    );
    return {
      success: true,
      data: status,
    };
  }

  @ApiOperation({
    summary:
      'GET /api/v1/customers/me/favorites/products/:productId/count — Contador consistente de favoritos de un producto',
    description:
      'BE-FIX-FAV-13: Retorna el total consistente de clientes activos que guardaron el producto en favoritos, derivado directamente de relaciones únicas sin contadores mutables desincronizados.',
  })
  @ApiParam({
    name: 'productId',
    description: 'UUID v4 del producto',
    type: String,
  })
  @Get('products/:productId/count')
  async getProductFavoritesCount(
    @Param(
      'productId',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () =>
          new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del producto debe ser un UUID versión 4 válido',
          }),
      }),
    )
    productId: string,
  ) {
    const count = await this.customerFavoritesService.getProductFavoritesCount(productId);
    return {
      success: true,
      data: {
        productId,
        favoritesCount: count,
      },
    };
  }

  @ApiOperation({
    summary:
      'GET /api/v1/customers/me/favorites/check/:productId — Alias de verificación del estado de favorito',
    description:
      'Verifica si el producto está marcado como favorito por el cliente autenticado (retrocompatibilidad con check)',
  })
  @Get('check/:productId')
  async checkIsFavoriteAlias(
    @Req() req: any,
    @Param(
      'productId',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () =>
          new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del producto debe ser un UUID versión 4 válido',
          }),
      }),
    )
    productId: string,
    @CurrentCustomer() customer?: CurrentCustomerPayload,
  ) {
    const authUser = customer || req?.user || req;
    const customerId = this.resolveEffectiveCustomerId(authUser);

    const status = await this.customerFavoritesService.isFavorite(
      customerId,
      productId,
    );
    return {
      success: true,
      data: status,
    };
  }

  @ApiOperation({
    summary:
      'DELETE /api/v1/customers/me/favorites/:productId — Eliminar un producto o favorito de la lista',
  })
  @ApiParam({
    name: 'productId',
    description:
      'UUID v4 del producto o favorito a eliminar (protegido contra IDOR)',
    type: String,
  })
  @ApiResponse({
    status: 200,
    description: 'Producto eliminado de favoritos correctamente',
  })
  @ApiResponse({
    status: 404,
    description:
      'El producto no existe en los favoritos del cliente (FAVORITE_NOT_FOUND)',
  })
  @Delete(':productId')
  async removeFavorite(
    @Req() req: any,
    @Param(
      'productId',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () =>
          new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del producto debe ser un UUID versión 4 válido',
          }),
      }),
    )
    productId: string,
    @CurrentCustomer() customer?: CurrentCustomerPayload,
  ) {
    const authUser = customer || req?.user || req;
    const customerId = this.resolveEffectiveCustomerId(authUser);

    const result = await this.customerFavoritesService.remove(
      customerId,
      productId,
    );
    return {
      success: true,
      message: result.message,
    };
  }

  @ApiOperation({
    summary:
      'DELETE /api/v1/customers/me/favorites — Vaciar completamente la lista de favoritos',
  })
  @ApiResponse({
    status: 200,
    description: 'Todos los favoritos han sido eliminados correctamente',
  })
  @Delete()
  async clearAllFavorites(
    @Req() req: any,
    @CurrentCustomer() customer?: CurrentCustomerPayload,
  ) {
    const authUser = customer || req?.user || req;
    const customerId = this.resolveEffectiveCustomerId(authUser);

    const result = await this.customerFavoritesService.clearAll(customerId);
    return {
      success: true,
      message: result.message,
      data: {
        deletedCount: result.deletedCount,
      },
    };
  }
}
