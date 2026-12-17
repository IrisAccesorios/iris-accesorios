import {
  Controller,
  Post,
  Body,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
} from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { ProcessCardPaymentDto } from './dto/process-card-payment.dto';
import { RequestRefundDto } from './dto/request-refund.dto';
import { ReconcilePaymentDto } from './dto/reconcile-payment.dto';
import { Payment } from './entities/payment.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Permissions } from '../auth/decorators/permissions.decorator';
import { Roles } from '../auth/decorators/roles.decorator';

@ApiTags('Pagos')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('sales:create')
  @Post()
  @ApiOperation({ summary: 'Crear una nueva solicitud de pago para una orden' })
  @ApiResponse({
    status: 201,
    description: 'Solicitud de pago creada exitosamente',
    type: Payment,
  })
  @ApiResponse({ status: 400, description: 'Petición incorrecta' })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido',
  })
  @ApiForbiddenResponse({
    description: 'Acceso denegado: falta de permiso sales:create',
  })
  @ApiResponse({ status: 404, description: 'Orden no encontrada' })
  @ApiResponse({
    status: 409,
    description: 'Ya existe un pago registrado para esta orden',
  })
  async create(@Body() createPaymentDto: CreatePaymentDto) {
    const payment = await this.paymentsService.createPayment(createPaymentDto);
    return {
      status: 'success',
      message: 'Solicitud de pago creada exitosamente',
      data: payment,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('sales:create')
  @Post(':id/process-card')
  @ApiOperation({
    summary:
      'Simular/Procesar la confirmación de pago con tarjeta de crédito/débito',
  })
  @ApiParam({ name: 'id', description: 'UUID del pago' })
  @ApiResponse({
    status: 200,
    description: 'Tarjeta procesada y estado de pago actualizado',
    type: Payment,
  })
  @ApiResponse({
    status: 400,
    description: 'Transición de estado inválida o datos de entrada incorrectos',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido',
  })
  @ApiForbiddenResponse({
    description: 'Acceso denegado: falta de permiso sales:create',
  })
  @ApiResponse({ status: 404, description: 'Pago no encontrado' })
  async processCard(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() processCardPaymentDto: ProcessCardPaymentDto,
  ) {
    const payment = await this.paymentsService.processCardPayment(
      id,
      processCardPaymentDto,
    );
    return {
      status: 'success',
      message: `Tarjeta procesada. El estado actual del pago es ${payment.status}`,
      data: payment,
    };
  }

  // Operacion financiera sensible: reservada exclusivamente a ADMIN y SUPERADMIN
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @Post(':id/refund')
  @ApiOperation({
    summary:
      'Emitir una solicitud formal de reembolso financiero hacia la pasarela',
    description:
      'Procesa la devolución monetaria en pasarela bancaria desacoplada de la cancelación física de orden.',
  })
  @ApiParam({ name: 'id', description: 'UUID del pago' })
  @ApiResponse({
    status: 200,
    description: 'Solicitud de reembolso procesada',
    type: Payment,
  })
  @ApiResponse({
    status: 400,
    description: 'Transición inválida o no permitida',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: operación financiera sensible reservada a ADMIN o SUPERADMIN',
  })
  @ApiResponse({ status: 404, description: 'Pago no encontrado' })
  async requestRefund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() requestRefundDto: RequestRefundDto,
  ) {
    const result = await this.paymentsService.requestRefund(
      id,
      requestRefundDto,
    );
    return {
      status: 'success',
      message: result.message,
      data: {
        payment: result.payment,
        gatewayStatus: result.gatewayStatus,
      },
    };
  }

  // Operacion financiera sensible: reservada exclusivamente a ADMIN y SUPERADMIN
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @Get('reconciliations/pending')
  @ApiOperation({
    summary:
      'Consultar solicitudes financieras pendientes de conciliación operativa',
    description:
      'Retorna pagos en estado REFUND_PENDING o REFUND_FAILED que requieren intervención de soporte.',
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de pagos pendientes de conciliación recuperada',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: operación financiera sensible reservada a ADMIN o SUPERADMIN',
  })
  async getPendingReconciliations() {
    const reconciliations =
      await this.paymentsService.getPendingReconciliations();
    return {
      status: 'success',
      total: reconciliations.length,
      data: reconciliations,
    };
  }

  // Operacion financiera sensible: reservada exclusivamente a ADMIN y SUPERADMIN
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @Post(':id/reconcile')
  @ApiOperation({
    summary:
      'Ejecutar conciliación operativa de un reembolso por soporte técnico',
  })
  @ApiParam({ name: 'id', description: 'UUID del pago' })
  @ApiResponse({
    status: 200,
    description: 'Conciliación ejecutada exitosamente',
    type: Payment,
  })
  @ApiResponse({ status: 400, description: 'Acción o datos inválidos' })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido',
  })
  @ApiForbiddenResponse({
    description:
      'Acceso denegado: operación financiera sensible reservada a ADMIN o SUPERADMIN',
  })
  @ApiResponse({ status: 404, description: 'Pago no encontrado' })
  async reconcilePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() reconcilePaymentDto: ReconcilePaymentDto,
  ) {
    const payment = await this.paymentsService.reconcilePayment(
      id,
      reconcilePaymentDto,
    );
    return {
      status: 'success',
      message: `Pago conciliado. Nuevo estado: ${payment.status}`,
      data: payment,
    };
  }

  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @Permissions('sales:read')
  @Get(':id')
  @ApiOperation({ summary: 'Obtener los detalles de un pago por su ID' })
  @ApiParam({ name: 'id', description: 'UUID del pago' })
  @ApiResponse({ status: 200, description: 'Pago encontrado', type: Payment })
  @ApiUnauthorizedResponse({
    description: 'No autorizado - Token JWT ausente o inválido',
  })
  @ApiForbiddenResponse({
    description: 'Acceso denegado: falta de permiso sales:read',
  })
  @ApiResponse({ status: 404, description: 'Pago no encontrado' })
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const payment = await this.paymentsService.findOne(id);
    return {
      status: 'success',
      message: 'Pago recuperado exitosamente',
      data: payment,
    };
  }
}
