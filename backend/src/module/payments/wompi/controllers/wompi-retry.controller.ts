import {
  BadRequestException,
  Controller,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { OptionalCustomerJwtAuthGuard } from '../../../customers/guards/optional-customer-jwt-auth.guard';
import {
  RetryWompiPaymentResult,
  WompiRetryService,
} from '../services/wompi-retry.service';

@ApiTags('Pagos - Reintento Wompi')
@Controller('payments/wompi')
export class WompiRetryController {
  constructor(private readonly wompiRetryService: WompiRetryService) {}

  @Post('retry/:orderNumber')
  @UseGuards(OptionalCustomerJwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Reintentar pago Wompi generando un nuevo intento único sin cobro duplicado',
    description:
      'Serializa por lock pesimista sobre Payment, verifica estado externo del intento previo antes de emitir nuevo enlace, desactiva enlaces ACTIVE previos, revalida precio y stock si las reservas expiraron e incrementa attemptNumber.',
  })
  @ApiParam({ name: 'orderNumber', example: 'ORD2026001' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 único para garantizar idempotencia del reintento',
  })
  @ApiHeader({
    name: 'X-Order-Access-Token',
    required: false,
    description: 'Token de acceso de invitado emitido en el checkout',
  })
  @ApiResponse({ status: 201, description: 'Reintento procesado' })
  @ApiResponse({
    status: 400,
    description: 'Idempotency-Key ausente o inválida',
  })
  @ApiResponse({
    status: 401,
    description: 'No autorizado o token de invitado inválido',
  })
  @ApiResponse({ status: 403, description: 'Acceso prohibido a orden ajena' })
  @ApiResponse({
    status: 409,
    description: 'Reintento no permitido, cambio de precio o sin stock',
  })
  @ApiResponse({ status: 429, description: 'Límite de tasa excedido' })
  public async retry(
    @Param('orderNumber') orderNumber: string,
    @Req() req: any,
    @Headers('idempotency-key') idempotencyKey?: string,
    @Headers('x-order-access-token') guestAccessToken?: string,
  ): Promise<RetryWompiPaymentResult> {
    if (!idempotencyKey) {
      throw new BadRequestException({
        code: 'MISSING_IDEMPOTENCY_KEY',
        message: 'El header Idempotency-Key es requerido.',
      });
    }

    return this.wompiRetryService.retryPayment({
      orderNumber,
      idempotencyKey,
      user: req?.user ?? null,
      guestAccessToken: guestAccessToken ?? null,
      clientIp: req?.ip ?? null,
    });
  }
}
