import {
  Controller,
  Get,
  Headers,
  Param,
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
import { WompiPaymentStatusResponseDto } from '../dto/wompi-status.dto';
import { WompiStatusService } from '../services/wompi-status.service';

@ApiTags('Pagos - Estado y Retorno Wompi')
@Controller('payments/wompi')
export class WompiStatusController {
  constructor(private readonly wompiStatusService: WompiStatusService) {}

  @Get('status/:orderNumber')
  @UseGuards(OptionalCustomerJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Consultar el estado autorizado de pago Wompi y comprobante de una orden',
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
    description: 'Estado actual de pago, enlace vigente y disponibilidad de comprobante',
  })
  @ApiResponse({ status: 401, description: 'Token ausente, expirado o firma redirect inválida' })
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
}
