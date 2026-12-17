import {
  Controller,
  Get,
  Headers,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { OptionalCustomerJwtAuthGuard } from '../../../customers/guards/optional-customer-jwt-auth.guard';
import { Roles } from '../../../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../../auth/guards/roles.guard';
import { WompiPaymentStatusResponseDto } from '../dto/wompi-status.dto';
import { WompiReceiptWorkerService } from '../services/wompi-receipt-worker.service';
import { WompiStatusService } from '../services/wompi-status.service';

@ApiTags('Pagos - Estado y Retorno Wompi')
@Controller('payments/wompi')
export class WompiStatusController {
  constructor(
    private readonly wompiStatusService: WompiStatusService,
    @Optional()
    private readonly receiptWorkerService?: WompiReceiptWorkerService,
  ) {}

  @Get('status/:orderNumber')
  @UseGuards(OptionalCustomerJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Consultar el estado autorizado de pago Wompi y comprobante de una orden',
    description:
      'Consulta autoritativa desde BD para cliente autenticado o invitado (X-Order-Access-Token). Nunca aprueba pagos desde parámetros del navegador; si recibe parámetros firmados del redirect Wompi válidos, solo dispara conciliación segura vía API.',
  })
  @ApiParam({ name: 'orderNumber', example: 'ORD2026001' })
  @ApiHeader({
    name: 'X-Order-Access-Token',
    required: false,
    description: 'Token de acceso de invitado emitido en el checkout',
  })
  @ApiQuery({ name: 'identificadorEnlaceComercio', required: false })
  @ApiQuery({ name: 'idTransaccion', required: false })
  @ApiQuery({ name: 'idEnlace', required: false })
  @ApiQuery({ name: 'monto', required: false })
  @ApiQuery({ name: 'hash', required: false })
  @ApiResponse({
    status: 200,
    type: WompiPaymentStatusResponseDto,
    description:
      'Estado actual de pago, enlace vigente y disponibilidad de comprobante',
  })
  @ApiResponse({
    status: 401,
    description: 'Token ausente, expirado o firma redirect inválida',
  })
  @ApiResponse({ status: 403, description: 'Acceso prohibido a orden ajena' })
  @ApiResponse({ status: 404, description: 'Orden no encontrada' })
  @ApiResponse({ status: 429, description: 'Límite de tasa excedido' })
  public async getStatus(
    @Param('orderNumber') orderNumber: string,
    @Req() req: any,
    @Headers('x-order-access-token') guestAccessToken?: string,
    @Query('identificadorEnlaceComercio') identificadorEnlaceComercio?: string,
    @Query('idTransaccion') idTransaccion?: string,
    @Query('idEnlace') idEnlace?: string,
    @Query('monto') monto?: string,
    @Query('hash') hash?: string,
  ): Promise<WompiPaymentStatusResponseDto> {
    return this.wompiStatusService.getAuthorizedOrderPaymentStatus({
      orderNumber,
      user: req?.user ?? null,
      guestAccessToken: guestAccessToken ?? null,
      clientIp: req?.ip ?? null,
      redirectParams: {
        identificadorEnlaceComercio,
        idTransaccion,
        idEnlace,
        monto,
        hash,
      },
    });
  }

  @Post('receipts/:receiptId/reprocess')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERADMIN')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Reprocesar de forma idempotente un comprobante Wompi PENDING o FAILED (solo ADMIN/SUPERADMIN)',
    description:
      'Recupera y almacena el comprobante oficial sin generar ningún nuevo cobro ni enlace Wompi.',
  })
  @ApiParam({ name: 'receiptId', description: 'UUID del comprobante' })
  @ApiResponse({
    status: 200,
    description: 'Reproceso ejecutado idempotentemente',
  })
  @ApiResponse({ status: 403, description: 'Requiere rol ADMIN o SUPERADMIN' })
  @ApiResponse({ status: 404, description: 'Comprobante no encontrado' })
  public async reprocessReceipt(
    @Param('receiptId', ParseUUIDPipe) receiptId: string,
  ) {
    return this.receiptWorkerService!.reprocessReceiptForAdmin(receiptId);
  }
}
