import {
  Controller,
  Get,
  Query,
  UseGuards,
  UseInterceptors,
  UseFilters,
  UsePipes,
  ValidationPipe,
  Header,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiOkResponse,
  ApiResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { DashboardService } from './services/dashboard.service';
import { SalesChannelsService } from './services/sales-channels.service';
import { TopProductsService } from './services/top-products.service';
import { InventoryStatusService } from './services/inventory-status.service';
import { DashboardOverviewService } from './services/dashboard-overview.service';
import { DashboardPeriodService } from './services/dashboard-period.service';
import { GetDashboardQueryDto } from './dto/get-dashboard-query.dto';
import { TopProductsQueryDto } from './dto/top-products-query.dto';
import { InventoryQueryDto } from './dto/inventory-query.dto';
import { InventoryResponseDto } from './dto/inventory-response.dto';
import {
  DashboardPeriodEnum,
  DashboardGranularity,
  ComparisonType,
  SalesChannel,
} from './enums/dashboard.enums';
import { DashboardOverviewResponseDto } from './dto/dashboard-overview-response.dto';
import {
  DashboardSummaryResponseDto,
  InventorySectionDto,
  CustomerRetentionDto,
  SalesTimePointDto,
  TopProductItemDto,
  SalesChannelsDto,
} from './dto/dashboard-response.dto';
import { CustomerRetentionResponseDto } from './dto/customer-retention-response.dto';
import { SalesChannelsResponseDto } from './dto/sales-channels-response.dto';
import { TopProductsResponseDto } from './dto/top-products-response.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { NoCacheInterceptor } from '../../common/interceptors/no-cache.interceptor';
import { DashboardExceptionFilter } from './filters/dashboard-exception.filter';

/**
 * Representación del usuario autenticado en la sesión JWT para resolución de roles y sucursales.
 */
export interface AuthenticatedUser {
  userId?: string;
  id?: string;
  email?: string;
  roles?: string[];
  rol?: string;
  permissions?: string[];
  branchId?: string | null;
  assignedBranchId?: string | null;
  branchIds?: string[];
  branch_id?: string | null;
}

@ApiTags('Dashboard & Analytics')
@ApiBearerAuth()
@Controller('dashboard')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@UseInterceptors(NoCacheInterceptor)
@UseFilters(DashboardExceptionFilter)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Permissions('dashboard:read')
@ApiResponse({
  status: 400,
  description:
    'Bad Request: Parámetros de consulta no conformes o fechas con formato/rango inválido.',
})
@ApiResponse({
  status: 401,
  description:
    'Unauthorized: Token de acceso no provisto, expirado o con firma no válida.',
})
@ApiResponse({
  status: 403,
  description:
    'Forbidden: Permisos insuficientes (requiere dashboard:read) o sucursal fuera de alcance asignado.',
})
@ApiResponse({
  status: 422,
  description:
    'Unprocessable Entity: Incompatibilidad de moneda o reglas de negocio financieras no procesables.',
})
@ApiResponse({
  status: 500,
  description:
    'Internal Server Error: Fallo no controlado del sistema. Devuelve traceId sin fugar SQL ni stack traces.',
})
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
    @Optional() private readonly salesChannelsService?: SalesChannelsService,
    @Optional()
    private readonly dashboardPeriodService?: DashboardPeriodService,
    @Optional() private readonly topProductsService?: TopProductsService,
    @Optional()
    private readonly inventoryStatusService?: InventoryStatusService,
    @Optional()
    private readonly dashboardOverviewService?: DashboardOverviewService,
  ) {}

  @Get('overview')
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Obtener resumen consolidado del Dashboard (KPIs, Series, Inventario, Retención y Canales)',
    description:
      'Retorna el payload consolidado del dashboard en un solo viaje de red HTTP, integrando tarjetas de métricas financieras (Summary), series temporales densificadas (SalesOverTime), semáforo de inventario en tiempo real US-53 (Inventory), ranking de productos más vendidos (TopProducts), segmentación de fidelización US-52 (CustomerRetention), distribución de canales (SalesChannels) y gobernanza de trazabilidad (DataQuality). Todos los valores monetarios son serializados con precisión controlada como cadenas de texto (string, ej: "10500.00" o "$10,500.00") para prevenir pérdida de precisión por redondeo IEEE 754 de coma flotante en navegadores y librerías cliente. La consulta garantiza aislamiento de lectura transaccional REPEATABLE READ, cero datos simulados en períodos vacíos y certificación Zero-PII.',
  })
  @ApiQuery({
    name: 'period',
    enum: DashboardPeriodEnum,
    required: false,
    description:
      'Período temporal predefinido (TODAY, WEEK, MONTH, YEAR) o personalizado (CUSTOM). Si se omite, aplica MONTH por defecto.',
    example: DashboardPeriodEnum.MONTH,
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    type: String,
    description:
      "Fecha de inicio en formato estricto YYYY-MM-DD. Obligatoria ÚNICAMENTE si period='CUSTOM'. Prohibida en períodos predefinidos.",
    example: '2026-10-01',
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    type: String,
    description:
      "Fecha de fin inclusiva en formato estricto YYYY-MM-DD. Obligatoria ÚNICAMENTE si period='CUSTOM'. Prohibida en períodos predefinidos.",
    example: '2026-10-31',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description:
      'UUID opcional de sucursal física bajo control de alcance RBAC y aislamiento multi-tenant.',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  @ApiQuery({
    name: 'channel',
    enum: SalesChannel,
    required: false,
    description: 'Filtro opcional por canal de venta (POS, ONLINE, UNKNOWN)',
  })
  @ApiQuery({
    name: 'granularity',
    enum: DashboardGranularity,
    required: false,
    description:
      'Frecuencia de agrupamiento de series temporales (HOUR, DAY, WEEK, MONTH)',
  })
  @ApiQuery({
    name: 'comparisonPeriod',
    enum: ComparisonType,
    required: false,
    description:
      'Modalidad de comparación para variación porcentual de períodos anteriores (PREVIOUS_PERIOD, LIKE_FOR_LIKE, NONE)',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description:
      'Cantidad máxima de productos a retornar en el ranking de TopProducts (predeterminado: 5, tope de seguridad anti-DoS: 50)',
    example: 5,
  })
  @ApiQuery({
    name: 'inventoryPage',
    required: false,
    type: Number,
    description:
      'Número de página para la sección de inventario detallado (1-indexado, predeterminado: 1)',
    example: 1,
  })
  @ApiQuery({
    name: 'inventoryPageSize',
    required: false,
    type: Number,
    description:
      'Tamaño de página para los ítems de inventario (predeterminado: 20, tope de seguridad anti-DoS: 100)',
    example: 20,
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description:
      'Número de página genérico para compatibilidad (predeterminado: 1)',
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    description:
      'Cantidad de registros genéricos por página (predeterminado: 20, tope: 50)',
  })
  @ApiOkResponse({
    type: DashboardOverviewResponseDto,
    description:
      'Payload consolidado del Dashboard con resolución temporal unificada, métricas financieras, series densificadas, inventario US-53, retención US-52, canales y trazabilidad de calidad de datos. Los importes monetarios se expresan como cadenas de texto con precisión decimal controlada.',
  })
  async getOverview(
    @Query() query: GetDashboardQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DashboardOverviewResponseDto> {
    this.enforceBranchScope(user, query);
    if (this.dashboardOverviewService) {
      return this.dashboardOverviewService.getOverview(query);
    }
    return this.dashboardService.getOverview(
      query,
    ) as unknown as DashboardOverviewResponseDto;
  }

  @Get('summary')
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Obtener tarjetas de métricas core (Ingresos, Volumen, Ticket Promedio)',
    description:
      'Calcula los indicadores financieros clave para el período especificado con soporte de aislamiento por sucursal, datos 100% numéricos sin PII.',
  })
  @ApiQuery({
    name: 'period',
    enum: DashboardPeriodEnum,
    required: false,
    description: 'Período temporal predefinido o CUSTOM.',
    example: DashboardPeriodEnum.MONTH,
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    type: String,
    description: 'Fecha de inicio YYYY-MM-DD cuando period=CUSTOM.',
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    type: String,
    description: 'Fecha de fin YYYY-MM-DD cuando period=CUSTOM.',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description: 'UUID opcional de sucursal bajo control de alcance.',
  })
  @ApiOkResponse({
    type: DashboardSummaryResponseDto,
    description: 'Tarjetas financieras resumidas y ticket promedio calculado.',
  })
  async getSummary(
    @Query() query: GetDashboardQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DashboardSummaryResponseDto> {
    this.enforceBranchScope(user, query);
    if (this.dashboardOverviewService) {
      const overview = await this.dashboardOverviewService.getOverview(query);
      return {
        summary: overview.summary,
        ticketAverage: overview.ticketAverage,
      };
    }
    const overview = await this.dashboardService.getOverview(query);
    return {
      summary: overview.summary,
      ticketAverage: overview.ticketAverage,
    };
  }

  @Get('sales-over-time')
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Obtener serie temporal de ventas e ingresos',
    description:
      'Retorna agregados cronológicos anónimos agrupados según la granularidad solicitada y filtrados por el alcance de sucursal.',
  })
  @ApiQuery({
    name: 'period',
    enum: DashboardPeriodEnum,
    required: false,
    description: 'Período temporal predefinido o CUSTOM.',
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    type: String,
    description: 'Fecha de inicio YYYY-MM-DD cuando period=CUSTOM.',
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    type: String,
    description: 'Fecha de fin YYYY-MM-DD cuando period=CUSTOM.',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description: 'UUID opcional de sucursal bajo control de alcance.',
  })
  @ApiQuery({
    name: 'granularity',
    enum: DashboardGranularity,
    required: false,
    description:
      'Frecuencia cronológica de agrupamiento (HOUR, DAY, WEEK, MONTH).',
  })
  @ApiOkResponse({
    type: [SalesTimePointDto],
    description: 'Serie cronológica de puntos de venta e ingresos agregados.',
  })
  async getSalesOverTime(
    @Query() query: GetDashboardQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SalesTimePointDto[]> {
    this.enforceBranchScope(user, query);
    if (this.dashboardOverviewService) {
      const overview = await this.dashboardOverviewService.getOverview(query);
      return overview.salesOverTime;
    }
    const overview = await this.dashboardService.getOverview(query);
    return overview.salesOverTime;
  }

  @Get('inventory')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Obtener estado de inventario paginado y conteos de semáforo (US-53)',
    description:
      'Retorna el estado del inventario físico en tiempo real (snapshotAsOf) con paginación determinista, conteos consolidados por semáforo de existencias (CRITICAL <= 10, WARNING 11-30, HEALTHY > 30), cálculo de reservas vivas y control de alcance territorial (branchId).',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    description:
      'Número de página a consultar (1-indexado). Predeterminado: 1.',
    example: 1,
  })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    type: Number,
    description:
      'Cantidad de registros por página (1 a 100, predeterminado: 20). Tope de seguridad anti-DoS.',
    example: 20,
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description:
      'UUID v4 opcional de sucursal física bajo control de alcance RBAC.',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  @ApiOkResponse({
    type: InventoryResponseDto,
    description:
      'Respuesta estructurada conteniendo snapshotAsOf, paginación determinista, resumen por categoría de semáforo e ítems detallados.',
  })
  async getInventoryStatus(
    @Query() query: InventoryQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<InventoryResponseDto> {
    this.enforceBranchScope(user, query);
    if (this.inventoryStatusService) {
      return this.inventoryStatusService.getInventoryStatusPaginated(
        query,
        user,
      );
    }
    const metrics = await this.dashboardService.getInventoryMetrics(
      query.branchId,
    );
    return {
      snapshotAsOf: new Date().toISOString(),
      pagination: {
        total:
          metrics.greenStockCount +
          metrics.yellowStockCount +
          metrics.redStockCount,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
        totalPages: 1,
      },
      summaryCounts: {
        criticalCount: metrics.redStockCount,
        warningCount: metrics.yellowStockCount,
        healthyCount: metrics.greenStockCount,
      },
      items: [],
    };
  }

  /**
   * @deprecated Utilizar getInventoryStatus con paginación determinista y semáforos US-53.
   * Mantenido para retrocompatibilidad con tests directos de la clase controladora.
   */
  async getInventory(
    query: GetDashboardQueryDto,
    user: AuthenticatedUser,
  ): Promise<InventorySectionDto> {
    this.enforceBranchScope(user, query);
    return this.dashboardService.getInventoryMetrics(query.branchId);
  }

  @Get('top-products')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'Obtener ranking de productos más vendidos (Top Products)',
    description:
      'Retorna el ranking consolidado de productos ordenados determinísticamente (netQuantity DESC, netSales DESC, productId ASC). Aplica exclusión estricta de servicios e intangibles (POL-CAT-01), consolidación de variantes por producto padre (POL-CAT-02), preservación ante renombres y bajas lógicas históricas (POL-CAT-03/04), cálculo de existencias en tiempo real y clasificación analítica de demanda (HIGH, MEDIUM, LOW) bajo control de alcance territorial (branchId) y tope anti-DoS (máximo 50).',
  })
  @ApiQuery({
    name: 'period',
    enum: DashboardPeriodEnum,
    required: false,
    description:
      'Período temporal predefinido (TODAY, WEEK, MONTH, YEAR) o personalizado (CUSTOM). Si se omite, aplica MONTH por defecto.',
    example: DashboardPeriodEnum.MONTH,
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    type: String,
    description:
      "Fecha de inicio en formato estricto YYYY-MM-DD. OBLIGATORIA únicamente cuando period='CUSTOM'. Prohibida en períodos predefinidos.",
    example: '2026-10-01',
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    type: String,
    description:
      "Fecha de fin inclusiva en formato estricto YYYY-MM-DD. OBLIGATORIA únicamente cuando period='CUSTOM'. Prohibida en períodos predefinidos.",
    example: '2026-10-31',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description:
      'UUID opcional de sucursal física bajo control de alcance RBAC.',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description:
      'Cantidad máxima de productos a clasificar y retornar (predeterminado: 5, tope de seguridad anti-DoS: 50).',
    example: 5,
  })
  @ApiOkResponse({
    type: TopProductsResponseDto,
    description:
      'Ranking consolidado de productos con cantidades netas, ingresos netos, existencias vivas y clasificación de demanda.',
  })
  async getTopProducts(
    @Query() query: TopProductsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<TopProductsResponseDto | TopProductItemDto[]> {
    this.enforceBranchScope(user, query);

    if (this.topProductsService && this.dashboardPeriodService) {
      const window = this.dashboardPeriodService.calculatePeriodWindow(query);
      return this.topProductsService.getTopProductsMetrics({
        startUtc: window.startUtc,
        endUtcExclusive: window.endUtcExclusive,
        branchId: query.branchId ?? null,
        limit: query.limit ?? 5,
        timezone: window.timezone,
      });
    }

    if (
      typeof (this.dashboardService as any).getTopProductsResponse ===
      'function'
    ) {
      return (this.dashboardService as any).getTopProductsResponse(query);
    }

    const overview = await this.dashboardService.getOverview(query);
    return overview.topProducts;
  }

  @Get('customer-retention')
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Obtener segmentación de clientes de compra única vs recurrentes (US-52)',
    description:
      'Calcula la segmentación de fidelización para clientes con identidad verificada que realizaron compras en la ventana temporal analizada. REGLA SEMÁNTICA VINCULANTE (US-52 vs TDD): La categoría "Recurrente" (repeatBuyers) se clasifica estrictamente en función del HISTORIAL DE COMPRAS ACUMULADO GLOBAL vitalicio del cliente (>=2 órdenes históricas completadas en su ciclo de vida) y NO únicamente por recompras restringidas al período consultado. Clientes de "Compra Única" (oneTimeBuyers) tienen exactamente 1 orden acumulada. Las ventas de usuarios invitados o anónimos (customerId IS NULL) quedan taxativamente excluidas del denominador de la cohorte de retención y se reportan de forma segregada en unidentifiedSales / anonymousSales.',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description: 'UUID opcional de sucursal bajo control de alcance.',
  })
  @ApiOkResponse({
    type: CustomerRetentionResponseDto,
    description:
      'Métricas de retención segmentadas (Compra Única vs Recurrentes bajo histórico acumulado US-52) y reporte de ventas no identificadas.',
  })
  async getCustomerRetention(
    @Query() query: GetDashboardQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CustomerRetentionResponseDto | CustomerRetentionDto> {
    this.enforceBranchScope(user, query);
    if (
      typeof (this.dashboardService as any).getCustomerRetention === 'function'
    ) {
      return this.dashboardService.getCustomerRetention(query);
    }
    return this.dashboardService.getCustomerRetentionMetrics();
  }

  @Get('sales-channels')
  @Permissions('dashboard:read')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'Obtener desglose y distribución de ventas por canal (PHYSICAL, ONLINE, UNKNOWN)',
    description:
      'Retorna la distribución porcentual (share) y nominal de ingresos por canal con preagregación anti-cartesiana, deducción de reembolsos, aislamiento de servicios POS y cálculo de la tasa de cobertura de datos identificados (coverageRatio). Cumple estrictamente con la regla antimanipulación y la política de preservación de UNKNOWN.',
  })
  @ApiQuery({
    name: 'period',
    enum: DashboardPeriodEnum,
    required: false,
    description:
      'Período temporal predefinido (TODAY, WEEK, MONTH, YEAR) o personalizado (CUSTOM). Si se omite, aplica MONTH por defecto.',
    example: DashboardPeriodEnum.MONTH,
  })
  @ApiQuery({
    name: 'startDate',
    required: false,
    type: String,
    description:
      "Fecha de inicio en formato estricto YYYY-MM-DD. Obligatoria ÚNICAMENTE si period='CUSTOM'. Prohibida en períodos predefinidos.",
    example: '2026-10-01',
  })
  @ApiQuery({
    name: 'endDate',
    required: false,
    type: String,
    description:
      "Fecha de fin inclusiva en formato estricto YYYY-MM-DD. Obligatoria ÚNICAMENTE si period='CUSTOM'. Prohibida en períodos predefinidos.",
    example: '2026-10-31',
  })
  @ApiQuery({
    name: 'branchId',
    required: false,
    type: String,
    description: 'UUID opcional de sucursal bajo control de alcance RBAC.',
    example: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
  })
  @ApiOkResponse({
    type: SalesChannelsResponseDto,
    description:
      'Distribución consolidada de ventas por canal con métricas de participación (share) y tasa de cobertura (coverageRatio).',
  })
  async getSalesChannels(
    @Query() query: GetDashboardQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<SalesChannelsResponseDto | SalesChannelsDto> {
    this.enforceBranchScope(user, query);

    if (this.salesChannelsService && this.dashboardPeriodService) {
      const window = this.dashboardPeriodService.calculatePeriodWindow(query);
      return this.salesChannelsService.getSalesChannelsMetrics({
        startUtc: window.startUtc,
        endUtcExclusive: window.endUtcExclusive,
        branchId: query.branchId ?? null,
        timezone: window.timezone,
      });
    }

    if (
      typeof (this.dashboardService as any).getSalesChannelsMetrics ===
      'function'
    ) {
      return (this.dashboardService as any).getSalesChannelsMetrics(query);
    }

    const overview = await this.dashboardService.getOverview(query);
    return overview.salesChannels;
  }

  /**
   * Valida y aplica el control de alcance (Scope) de sucursal sobre la consulta.
   *
   * Reglas de Control de Acceso Basado en Roles y Alcance (RBAC & Multi-tenancy Scoping):
   * 1. Rol ADMIN o SUPERADMIN:
   *    - Posee alcance global irrestricto sobre todas las sucursales.
   *    - Puede omitir branchId para ver métricas consolidadas de la empresa completa,
   *      o especificar cualquier UUID de sucursal válido para filtrar.
   *
   * 2. Roles Operativos / Gerentes de Sucursal / Empleados:
   *    - Su alcance está restringido estrictamente a las sucursales asignadas en su token/perfil.
   *    - Si el usuario envía un branchId explícito:
   *      - Debe coincidir con alguna de las sucursales autorizadas (branchId, branchIds, assignedBranchId).
   *      - Si intenta acceder a una sucursal fuera de su alcance -> lanza estrictamente HTTP 403 Forbidden.
   *    - Si el usuario NO envía branchId en la query:
   *      - Si tiene una sucursal asignada, se inyecta forzosamente en el query DTO para garantizar
   *        el aislamiento multi-tenancy a nivel de repositorio y base de datos (SQL), evitando fuga de datos.
   *      - Si no posee ninguna sucursal asignada ni rol con alcance global -> lanza estrictamente HTTP 403 Forbidden.
   */
  private enforceBranchScope(
    user: AuthenticatedUser,
    query: { branchId?: string },
  ): void {
    const roles = Array.isArray(user?.roles)
      ? user.roles
      : user?.rol
        ? [user.rol]
        : [];

    const isGlobalAdmin =
      roles.includes('ADMIN') ||
      roles.includes('SUPERADMIN') ||
      user?.rol === 'ADMIN' ||
      user?.rol === 'SUPERADMIN';

    // 1. Si es Administrador Global, tiene visibilidad total
    if (isGlobalAdmin) {
      return;
    }

    // 2. Extraer sucursales autorizadas desde los claims del usuario/token
    const userBranchIds: string[] = [];
    if (user?.branchId) userBranchIds.push(user.branchId);
    if (user?.assignedBranchId) userBranchIds.push(user.assignedBranchId);
    if (user?.branch_id) userBranchIds.push(user.branch_id);
    if (Array.isArray(user?.branchIds)) {
      userBranchIds.push(...user.branchIds);
    }

    const uniqueAllowedBranches = Array.from(
      new Set(userBranchIds.filter(Boolean)),
    );

    // 3. Caso: El usuario solicita una sucursal específica
    if (query?.branchId) {
      const hasAccess = uniqueAllowedBranches.includes(query.branchId);
      if (!hasAccess) {
        throw new ForbiddenException({
          statusCode: 403,
          error: 'Forbidden',
          message: `Acceso denegado: El usuario no tiene alcance autorizado sobre la sucursal ${query.branchId}.`,
        });
      }
      return;
    }

    // 4. Caso: El usuario omitió el branchId pero tiene sucursales asignadas en su perfil
    if (uniqueAllowedBranches.length > 0) {
      // Inyección forzosa para aislamiento a nivel de base de datos SQL
      query.branchId = uniqueAllowedBranches[0];
      return;
    }

    // 5. Caso: Usuario no-admin sin sucursales asignadas intentando acceder al dashboard
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      message:
        'Acceso denegado: Se requiere pertenecer a una sucursal autorizada o poseer rol administrativo para consultar métricas del dashboard.',
    });
  }
}
