import {
  BadRequestException,
  Controller,
  HttpCode,
  HttpStatus,
  InternalServerErrorException,
  Logger,
  Optional,
  PayloadTooLargeException,
  Post,
  Req,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import * as crypto from 'crypto';
import type { Request } from 'express';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentWebhookEventRepository } from '../../repositories/payment-webhook-event.repository';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';
import {
  extractWompiWebhookCorrelationMeta,
  sanitizeWompiWebhookPayload,
} from '../webhook/wompi-webhook-payload-sanitizer.util';
import { WompiWebhookSignatureService } from '../webhook/wompi-webhook-signature.service';

export const DEFAULT_WOMPI_WEBHOOK_MAX_BODY_BYTES = 262_144; // 256 KB

export interface WompiRawBodyRequest extends Request {
  rawBody?: Buffer;
}

@ApiTags('Pagos - Webhook Wompi')
@Controller('payments/wompi')
export class WompiWebhookController {
  private readonly logger = new Logger(WompiWebhookController.name);

  constructor(
    private readonly webhookEventRepository: PaymentWebhookEventRepository,
    private readonly signatureService: WompiWebhookSignatureService,
    @Optional()
    private readonly configService?: ConfigService,
  ) {}

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Recibir notificaciones webhook servidor-a-servidor de Wompi El Salvador',
    description:
      'Endpoint público servidor-a-servidor (sin JWT ni dependencia de CORS). Valida Content-Type application/json, límite de tamaño, presencia del header wompi_hash y persiste de forma durable e idempotente en payment_webhook_events antes de responder 200 OK.',
  })
  @ApiHeader({
    name: 'wompi_hash',
    required: true,
    description: 'Firma HMAC-SHA256 enviada por Wompi en el encabezado HTTP wompi_hash.',
  })
  @ApiResponse({ status: 200, description: 'Evento persistido de forma durable' })
  @ApiResponse({ status: 400, description: 'Payload JSON inválido' })
  @ApiResponse({ status: 401, description: 'Encabezado wompi_hash ausente o vacío' })
  @ApiResponse({ status: 413, description: 'Payload excede el tamaño máximo permitido' })
  @ApiResponse({ status: 415, description: 'Content-Type distinto de application/json' })
  @ApiResponse({ status: 500, description: 'Error durable en persistencia (Wompi debe reintentar)' })
  public async handleWebhook(@Req() req: WompiRawBodyRequest) {
    const contentType = this.extractHeaderCaseInsensitive(
      req.headers as Record<string, unknown>,
      'content-type',
    );
    if (!this.isJsonContentType(contentType)) {
      throw new UnsupportedMediaTypeException({
        code: 'WOMPI_WEBHOOK_UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type debe ser application/json.',
      });
    }

    const maxBodyBytes = this.resolveMaxBodyBytes();
    const rawBuffer = this.extractRawBuffer(req);

    if (rawBuffer.length === 0) {
      throw new BadRequestException({
        code: 'WOMPI_WEBHOOK_EMPTY_BODY',
        message: 'El cuerpo del webhook no puede estar vacío.',
      });
    }

    if (rawBuffer.length > maxBodyBytes) {
      throw new PayloadTooLargeException({
        code: 'WOMPI_WEBHOOK_PAYLOAD_TOO_LARGE',
        message: `El payload del webhook excede el límite máximo de ${maxBodyBytes} bytes.`,
      });
    }

    const wompiHash = this.extractHeaderCaseInsensitive(
      req.headers as Record<string, unknown>,
      'wompi_hash',
    );
    if (!wompiHash) {
      throw new UnauthorizedException({
        code: 'MISSING_WOMPI_HASH',
        message: 'El encabezado wompi_hash es obligatorio.',
      });
    }

    // Validar criptográficamente HMAC-SHA256 sobre rawBody ANTES de persistir o encolar
    this.signatureService.verifySignatureOrThrow(rawBuffer, wompiHash);

    const parsedPayload = this.resolvePlainJsonPayload(req, rawBuffer);
    this.validateAuthenticatedWebhookDto(parsedPayload);
    const correlationId =
      this.extractHeaderCaseInsensitive(
        req.headers as Record<string, unknown>,
        'x-correlation-id',
      ) ||
      this.extractHeaderCaseInsensitive(
        req.headers as Record<string, unknown>,
        'x-request-id',
      ) ||
      crypto.randomUUID();

    try {
      const recorded = await this.webhookEventRepository.recordInboundEvent({
        provider: PaymentProvider.WOMPI,
        payload: parsedPayload,
        rawBody: rawBuffer,
        correlationId,
      });

      this.logger.log(
        `[BE-WOMPI-21] Webhook Wompi recibido (${recorded.status}) eventId=${recorded.event.id} correlationId=${correlationId}`,
      );

      return {
        received: true,
        status: recorded.status,
        eventId: recorded.event.id,
        correlationId,
      };
    } catch (error: any) {
      const safeMsg = sanitizeWompiLogString(
        error?.message || 'Error al persistir webhook Wompi',
      );
      this.logger.error(
        `[BE-WOMPI-21] Fallo de persistencia durable en webhook Wompi correlationId=${correlationId}: ${safeMsg}`,
      );
      throw new InternalServerErrorException({
        code: 'WOMPI_WEBHOOK_PERSISTENCE_FAILED',
        message:
          'No fue posible persistir el evento webhook de forma durable.',
      });
    }
  }

  private resolveMaxBodyBytes(): number {
    const raw = this.configService?.get<unknown>('WOMPI_WEBHOOK_MAX_BODY_BYTES');
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
    return DEFAULT_WOMPI_WEBHOOK_MAX_BODY_BYTES;
  }

  private extractHeaderCaseInsensitive(
    headers: Record<string, unknown> | undefined,
    targetName: string,
  ): string | null {
    if (!headers || typeof headers !== 'object') {
      return null;
    }
    const lowerTarget = targetName.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() !== lowerTarget) continue;
      if (Array.isArray(value)) {
        const first = value.find((v) => typeof v === 'string' && v.trim());
        return typeof first === 'string' ? first.trim() : null;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : null;
      }
    }
    return null;
  }

  private isJsonContentType(contentType: string | null): boolean {
    if (!contentType) return false;
    const mime = contentType.split(';')[0]?.trim().toLowerCase();
    return mime === 'application/json' || mime.endsWith('+json');
  }

  private extractRawBuffer(req: WompiRawBodyRequest): Buffer {
    if (Buffer.isBuffer(req.rawBody)) {
      return req.rawBody;
    }
    if (typeof req.rawBody === 'string') {
      return Buffer.from(req.rawBody, 'utf8');
    }
    if (typeof req.body === 'string') {
      return Buffer.from(req.body, 'utf8');
    }
    if (req.body && typeof req.body === 'object') {
      return Buffer.from(JSON.stringify(req.body), 'utf8');
    }
    return Buffer.alloc(0);
  }

  private resolvePlainJsonPayload(
    req: WompiRawBodyRequest,
    rawBuffer: Buffer,
  ): Record<string, unknown> {
    let candidate: unknown = req.body;
    if (
      candidate === undefined ||
      candidate === null ||
      typeof candidate === 'string'
    ) {
      try {
        candidate = JSON.parse(rawBuffer.toString('utf8'));
      } catch {
        throw new BadRequestException({
          code: 'WOMPI_WEBHOOK_INVALID_JSON',
          message: 'El cuerpo del webhook no contiene JSON válido.',
        });
      }
    }

    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new BadRequestException({
        code: 'WOMPI_WEBHOOK_INVALID_PAYLOAD',
        message: 'El payload del webhook debe ser un objeto JSON.',
      });
    }

    return candidate as Record<string, unknown>;
  }

  /**
   * Valida identificadores mínimos del evento autenticado sin confiar en el monto
   * del webhook como evidencia única de aprobación bancaria (verificado luego vía API).
   */
  private validateAuthenticatedWebhookDto(
    payload: Record<string, unknown>,
  ): void {
    const sanitized = sanitizeWompiWebhookPayload(payload);
    const meta = extractWompiWebhookCorrelationMeta(sanitized);

    if (!meta.transactionId) {
      throw new BadRequestException({
        code: 'INVALID_WOMPI_WEBHOOK_PAYLOAD',
        message:
          'El evento webhook autenticado debe incluir IdTransaccion válido.',
      });
    }

    if (!meta.externalLinkId && !meta.merchantReference) {
      throw new BadRequestException({
        code: 'INVALID_WOMPI_WEBHOOK_PAYLOAD',
        message:
          'El evento webhook autenticado debe incluir referencia de enlace o comercio (EnlacePago.Id o IdentificadorEnlaceComercio).',
      });
    }
  }
}
