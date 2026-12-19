import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Query,
  Param,
  UseGuards,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiParam,
} from '@nestjs/swagger';
import { NotificationsService } from '../services/notifications.service';
import { NotificationKpiService } from '../services/notification-kpi.service';
import { CreateNotificationDto } from '../dto/create-notification.dto';
import { GetNotificationsQueryDto } from '../dto/get-notifications-query.dto';
import { GetUnreadNotificationsQueryDto } from '../dto/get-unread-notifications-query.dto';
import { MarkNotificationsAsReadDto } from '../dto/mark-notifications-as-read.dto';
import { BatchUpdateResultDto } from '../dto/batch-update-result.dto';
import { ReadAllNotificationsResponseDto } from '../dto/read-all-notifications-response.dto';
import { NotificationDetailResponseDto } from '../dto/notification-detail-response.dto';
import { UnreadCountResponseDto } from '../dto/unread-count-response.dto';
import { KpiCountResponseDto } from '../dto/kpi-count-response.dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { NotificationRateLimiterGuard } from '../guards/notification-rate-limiter.guard';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard, NotificationRateLimiterGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly notificationKpiService: NotificationKpiService,
  ) {}

  @Post()
  @RequirePermissions('notifications.create')
  @ApiOperation({ summary: 'Crear/Publicar una nueva notificación' })
  @ApiResponse({ status: 201, description: 'Notificación creada exitosamente' })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.create',
  })
  async create(@Body() dto: CreateNotificationDto) {
    return await this.notificationsService.publish(dto);
  }

  @Get()
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'Listar notificaciones del usuario autenticado' })
  @ApiResponse({
    status: 200,
    description: 'Listado paginado de notificaciones',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.read',
  })
  async findAll(
    @CurrentUser() user: any,
    @Query() query: GetNotificationsQueryDto,
  ) {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.findAll(
      userId,
      query,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Get('unread')
  @RequirePermissions('notifications.read')
  @ApiOperation({
    summary:
      'Listar notificaciones no leídas del usuario autenticado (Widget/Campana)',
    description:
      'Retorna la lista paginada de notificaciones no leídas (isRead=false) del usuario autenticado. Consulta recomendada: ?page=1&limit=5&sortBy=createdAt&sortOrder=DESC.',
  })
  @ApiResponse({
    status: 200,
    description: 'Listado paginado de notificaciones no leídas',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.read',
  })
  async findUnread(
    @CurrentUser() user: any,
    @Query() query: GetUnreadNotificationsQueryDto,
  ) {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.findUnread(
      userId,
      query,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Get('unread/count')
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'Obtener contador de notificaciones no leídas' })
  @ApiResponse({
    status: 200,
    description: 'Contador de no leídas',
    type: UnreadCountResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.read',
  })
  async getUnreadCountPath(
    @CurrentUser() user: any,
  ): Promise<UnreadCountResponseDto> {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.getUnreadCount(
      userId,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Get('unread-count')
  @RequirePermissions('notifications.read')
  @ApiOperation({
    summary: 'Obtener contador de notificaciones no leídas (alias)',
  })
  @ApiResponse({
    status: 200,
    description: 'Contador de no leídas',
    type: UnreadCountResponseDto,
  })
  async getUnreadCountAlias(
    @CurrentUser() user: any,
  ): Promise<UnreadCountResponseDto> {
    return await this.getUnreadCountPath(user);
  }

  @Patch('read-all')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('notifications.update')
  @ApiOperation({
    summary: 'Marcar todas las notificaciones como leídas (Global sin límite)',
    description:
      'Operación atómica e idempotente para marcar todas las notificaciones pendientes del usuario autenticado. No requiere body. A diferencia de PATCH /notifications/read (que aplica a un lote de hasta 100 IDs seleccionados), este endpoint resuelve todas las pendientes globales.',
  })
  @ApiResponse({
    status: 200,
    description: 'Todas las notificaciones pendientes marcadas como leídas',
    type: ReadAllNotificationsResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.update',
  })
  async markAllAsRead(
    @CurrentUser() user: any,
  ): Promise<ReadAllNotificationsResponseDto> {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.markAllAsRead(
      userId,
      undefined,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Patch('read')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('notifications.update')
  @ApiOperation({
    summary:
      'Marcar un lote masivo de notificaciones como leídas (1-100 elementos)',
    description:
      'Marcado transaccional (all-or-nothing) para selección manual de frontend. Si un solo ID del lote no existe o pertenece a otro usuario, la transacción se cancela totalmente. Para marcar todas use /read-all.',
  })
  @ApiResponse({
    status: 200,
    description: 'Lote de notificaciones actualizado exitosamente',
    type: BatchUpdateResultDto,
  })
  @ApiResponse({
    status: 400,
    description:
      'Solicitud inválida (IDs duplicados, fuera de rango 1-100 o UUIDs inválidos)',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.update',
  })
  @ApiResponse({
    status: 404,
    description:
      'Una o más notificaciones del lote no fueron encontradas o no pertenecen al usuario',
  })
  async markBatchAsRead(
    @CurrentUser() user: any,
    @Body() dto: MarkNotificationsAsReadDto,
  ): Promise<BatchUpdateResultDto> {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.markBatchAsRead(
      userId,
      dto,
      undefined,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Patch('read-batch')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('notifications.update')
  @ApiOperation({
    summary: 'Marcar un lote de notificaciones como leídas (alias)',
  })
  @ApiResponse({
    status: 200,
    description: 'Lote de notificaciones actualizado',
    type: BatchUpdateResultDto,
  })
  async markBatchAsReadAlias(
    @CurrentUser() user: any,
    @Body() dto: MarkNotificationsAsReadDto,
  ): Promise<BatchUpdateResultDto> {
    return await this.markBatchAsRead(user, dto);
  }

  @Get('kpis/pending-orders')
  @RequirePermissions('notifications.read')
  @ApiOperation({
    summary: 'Obtener KPI de pedidos pendientes',
    description:
      'Retorna el conteo total de pedidos en estado pendiente en tiempo real delegando en el puerto de lectura del dominio Orders. No realiza queries sobre la tabla notifications.',
  })
  @ApiResponse({
    status: 200,
    description: 'Conteo de pedidos pendientes obtenido exitosamente',
    type: KpiCountResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token JWT ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.read',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno al consultar el puerto de lectura del dominio',
  })
  async getPendingOrdersKpi(
    @CurrentUser() user?: any,
  ): Promise<KpiCountResponseDto> {
    if (user) {
      const isPrivileged =
        user?.isPrivileged === true ||
        user?.roles?.includes('ADMIN') ||
        user?.roles?.includes('SUPERADMIN');

      const hasOrdersModule =
        Array.isArray(user?.modulePermissions) &&
        user.modulePermissions.some(
          (m: any) =>
            (typeof m === 'string'
              ? m.toLowerCase()
              : m?.moduleCode?.toLowerCase()) === 'orders',
        );

      if (!isPrivileged && !hasOrdersModule) {
        throw new ForbiddenException(
          'No tienes permiso para acceder al módulo de pedidos',
        );
      }
    }

    return await this.notificationKpiService.getPendingOrdersCount();
  }

  @Get('kpis/out-of-stock-products')
  @RequirePermissions('notifications.read')
  @ApiOperation({
    summary: 'Obtener KPI de productos sin stock',
    description:
      'Retorna el conteo total de productos sin existencias en tiempo real delegando en el puerto de lectura del dominio Inventory. No realiza queries sobre la tabla notifications.',
  })
  @ApiResponse({
    status: 200,
    description: 'Conteo de productos sin stock obtenido exitosamente',
    type: KpiCountResponseDto,
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token JWT ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.read',
  })
  @ApiResponse({
    status: 500,
    description: 'Error interno al consultar el puerto de lectura del dominio',
  })
  async getOutOfStockProductsKpi(
    @CurrentUser() user?: any,
  ): Promise<KpiCountResponseDto> {
    if (user) {
      const isPrivileged =
        user?.isPrivileged === true ||
        user?.roles?.includes('ADMIN') ||
        user?.roles?.includes('SUPERADMIN');

      const hasInventoryOrProductsModule =
        Array.isArray(user?.modulePermissions) &&
        user.modulePermissions.some((m: any) => {
          const code =
            typeof m === 'string'
              ? m.toLowerCase()
              : m?.moduleCode?.toLowerCase();
          return code === 'inventory' || code === 'products';
        });

      if (!isPrivileged && !hasInventoryOrProductsModule) {
        throw new ForbiddenException(
          'No tienes permiso para acceder al módulo de inventario',
        );
      }
    }

    return await this.notificationKpiService.getOutOfStockProductsCount();
  }

  @Get(':id')
  @RequirePermissions('notifications.read')
  @ApiOperation({ summary: 'Obtener detalle de una notificación por ID' })
  @ApiParam({ name: 'id', description: 'UUID de la notificación' })
  @ApiResponse({
    status: 200,
    description: 'Detalle de la notificación en camelCase',
    type: NotificationDetailResponseDto,
  })
  @ApiResponse({ status: 400, description: 'UUID de notificación inválido' })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.read',
  })
  @ApiResponse({
    status: 404,
    description:
      'Notificación no encontrada, eliminada o no pertenece al usuario',
  })
  async findOne(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<NotificationDetailResponseDto> {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.findOne(
      id,
      userId,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Patch(':id/read')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('notifications.update')
  @ApiOperation({ summary: 'Marcar una notificación individual como leída' })
  @ApiParam({ name: 'id', description: 'UUID de la notificación' })
  @ApiResponse({ status: 200, description: 'Notificación marcada como leída' })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.update',
  })
  @ApiResponse({
    status: 404,
    description: 'Notificación no encontrada o no pertenece al usuario',
  })
  async markAsRead(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const userId = user?.id || user?.userId;
    return await this.notificationsService.markAsRead(
      id,
      userId,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('notifications.delete')
  @ApiOperation({ summary: 'Eliminar una notificación (Soft Delete)' })
  @ApiParam({ name: 'id', description: 'UUID de la notificación' })
  @ApiResponse({
    status: 204,
    description: 'Notificación eliminada exitosamente (Soft Delete)',
  })
  @ApiResponse({ status: 400, description: 'UUID de notificación inválido' })
  @ApiResponse({
    status: 401,
    description: 'No autorizado: Token ausente o inválido',
  })
  @ApiResponse({
    status: 403,
    description: 'Prohibido: Falta el permiso notifications.delete',
  })
  @ApiResponse({
    status: 404,
    description:
      'Notificación no encontrada, ya eliminada o no pertenece al usuario',
  })
  async remove(
    @CurrentUser() user: any,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    const userId = user?.id || user?.userId;
    await this.notificationsService.softDelete(
      id,
      userId,
      user?.permissions,
      user?.roles,
      user?.modulePermissions,
      user?.isPrivileged,
    );
  }
}
