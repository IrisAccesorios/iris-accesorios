import {
  Controller,
  Get,
  Query,
  UseGuards,
  Param,
  ParseUUIDPipe,
  BadRequestException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiOkResponse,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiParam,
  ApiNotFoundResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { Permissions } from '../../auth/decorators/permissions.decorator';
import { plainToInstance } from 'class-transformer';
import { CustomersService } from '../customers.service';
import { CustomerOrdersService } from '../../orders/services/customer-orders.service';
import { FindCustomersQueryDto } from '../dto/find-customers-query.dto';
import { FindCustomerOrdersQueryDto } from '../dto/find-customer-orders-query.dto';
import { CustomerAdminResponseDto } from '../dto/customer-admin-response.dto';
import { LegalAcceptanceService } from '../../legal/services/legal-acceptance.service';
import { Optional } from '@nestjs/common';

@ApiTags('Admin / Customers')
@ApiBearerAuth()
@Controller('admin/customers')
export class CustomersAdminController {
  constructor(
    private readonly customersService: CustomersService,
    @Inject(forwardRef(() => CustomerOrdersService))
    private readonly customerOrdersService: CustomerOrdersService,
    @Optional()
    private readonly legalAcceptanceService?: LegalAcceptanceService,
  ) {}

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('customers:read')
  @ApiOperation({
    summary: 'Listar clientes registrados (Admin)',
    description:
      'Obtiene la lista de clientes registrados en la plataforma con soporte para búsqueda, filtrado por estado y paginación. Requiere el permiso "customers:read".',
  })
  @ApiOkResponse({
    description: 'Lista de clientes obtenida exitosamente.',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso "customers:read" requerido.',
  })
  @Get()
  async findAll(@Query() query: FindCustomersQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const { page: _, limit: __, ...filters } = query;
    const { customers, meta } = await this.customersService.findAllForAdmin(
      page,
      limit,
      filters,
    );

    const formattedCustomers = customers.map((c) => {
      const mapped = {
        id: c.id,
        fullName: c.fullName,
        email: c.email,
        lastOrderAt: c.lastOrderAt ? c.lastOrderAt : null,
        totalOrders: c.totalOrders,
        totalSpent: Number(c.totalSpent || 0).toFixed(2),
      };
      return plainToInstance(CustomerAdminResponseDto, mapped, {
        excludeExtraneousValues: true,
      });
    });

    const hasNextPage = page < meta.totalPages;
    const hasPreviousPage = page > 1;

    return {
      success: true,
      data: {
        items: formattedCustomers,
        meta: {
          page,
          limit,
          total: meta.total,
          totalPages: meta.totalPages,
          hasNextPage,
          hasPreviousPage,
        },
      },
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('customers:read')
  @ApiOperation({
    summary: 'Obtener detalle de un cliente específico (Admin)',
    description:
      'Obtiene la información detallada de un cliente registrado por su ID. Requiere el permiso "customers:read".',
  })
  @ApiParam({
    name: 'id',
    description: 'ID del cliente (UUID v4)',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Detalle del cliente obtenido exitosamente.',
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: No se encontró el cliente con el ID especificado.',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso "customers:read" requerido.',
  })
  @Get(':id')
  async findOne(
    @Param(
      'id',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () => {
          return new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del cliente debe ser un UUID versión 4 válido',
          });
        },
      }),
    )
    id: string,
  ) {
    const customer = await this.customersService.findOne(id);

    let legalAcceptances: any[] = [];
    if (this.legalAcceptanceService) {
      legalAcceptances =
        await this.legalAcceptanceService.getCustomerAcceptanceHistory(id);
    }

    const mapped = {
      id: customer.id,
      fullName: customer.fullName,
      email: customer.email,
      phone: customer.phone,
      dui: customer.dui,
      isActive: customer.isActive,
      totalSpent: Number(customer.totalSpent || 0).toFixed(2),
      totalOrders: customer.totalOrders,
      lastOrderAt: customer.lastOrderAt ? customer.lastOrderAt : null,
      createdAt: customer.createdAt,
      addresses: customer.addresses || [],
      legalAcceptances,
    };

    const serialized = plainToInstance(CustomerAdminResponseDto, mapped, {
      excludeExtraneousValues: true,
    });

    return {
      success: true,
      data: serialized,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('customers:read')
  @ApiOperation({
    summary: 'Obtener historial de pedidos de un cliente (Admin)',
    description:
      'Obtiene los pedidos asociados a un cliente con paginación. Requiere el permiso "customers:read".',
  })
  @ApiParam({
    name: 'id',
    description: 'ID del cliente (UUID v4)',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Historial de pedidos obtenido exitosamente.',
  })
  @ApiNotFoundResponse({
    description:
      'No encontrado: No se encontró el cliente con el ID especificado.',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado: Token de acceso no válido o no enviado.',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: El usuario no cuenta con el permiso "customers:read" requerido.',
  })
  @Get(':id/orders')
  async findOrders(
    @Param(
      'id',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () => {
          return new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del cliente debe ser un UUID versión 4 válido',
          });
        },
      }),
    )
    id: string,
    @Query() query: FindCustomerOrdersQueryDto,
  ) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const { orders, meta } =
      await this.customerOrdersService.findOrdersForCustomer(id, page, limit);

    return {
      success: true,
      data: {
        items: orders,
        meta,
      },
    };
  }
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('customers:read')
  @ApiOperation({
    summary: 'Obtener historial de aceptaciones legales de un cliente (Admin)',
    description:
      'Obtiene el registro histórico de términos y privacidad aceptados por el cliente y su vigencia respecto a las versiones CMS. Requiere el permiso "customers:read".',
  })
  @Get(':id/legal-acceptances')
  async getLegalAcceptances(
    @Param(
      'id',
      new ParseUUIDPipe({
        version: '4',
        exceptionFactory: () => {
          return new BadRequestException({
            code: 'VALIDATION_ERROR',
            message: 'El ID del cliente debe ser un UUID versión 4 válido',
          });
        },
      }),
    )
    id: string,
  ) {
    if (!this.legalAcceptanceService) {
      return { success: true, data: [] };
    }
    const history =
      await this.legalAcceptanceService.getCustomerAcceptanceHistory(id);
    return {
      success: true,
      data: history,
    };
  }
}
