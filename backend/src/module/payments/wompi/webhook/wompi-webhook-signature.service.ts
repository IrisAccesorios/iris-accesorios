import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import { WompiConfigService } from '../config/wompi-config.service';

const SHA256_HEX_REGEX = /^[0-9a-fA-F]{64}$/;
const SHA256_BYTE_LENGTH = 32;

/**
 * Verificador criptográfico oficial de webhooks de Wompi El Salvador (`BE-WOMPI-22`).
 *
 * Diferencia contractual importante (docs.wompi.sv):
 * - Firma de **Webhook** (este servicio): `HMAC-SHA256(rawBodyBytes, webhookSecret)`
 *   comparado en tiempo constante contra el header HTTP `wompi_hash`, usando los
 *   bytes exactos de `rawBody` sin re-serializar JSON ni alterar espacios/saltos de línea.
 * - Firma de **Redirect URL** (`BE-WOMPI-29`): hash sobre la concatenación de parámetros
 *   (`identificadorEnlaceComercio + idTransaccion + idEnlace + monto`), validada aparte.
 */
@Injectable()
export class WompiWebhookSignatureService {
  private readonly logger = new Logger(WompiWebhookSignatureService.name);

  constructor(private readonly wompiConfig: WompiConfigService) {}

  public verifySignatureOrThrow(
    rawBody: Buffer | string,
    wompiHashHeader: string | null | undefined,
  ): void {
    const rawBuffer = Buffer.isBuffer(rawBody)
      ? rawBody
      : Buffer.from(String(rawBody ?? ''), 'utf8');

    if (rawBuffer.length === 0) {
      throw new UnauthorizedException({
        code: 'INVALID_WOMPI_WEBHOOK_SIGNATURE',
        message: 'El cuerpo rawBody del webhook no puede estar vacío.',
      });
    }

    const receivedHex =
      typeof wompiHashHeader === 'string' ? wompiHashHeader.trim() : '';

    if (!SHA256_HEX_REGEX.test(receivedHex)) {
      this.logger.warn(
        '[BE-WOMPI-22] Encabezado wompi_hash ausente o con formato hexadecimal inválido.',
      );
      throw new UnauthorizedException({
        code: 'INVALID_WOMPI_HASH_FORMAT',
        message:
          'El encabezado wompi_hash debe ser una firma HMAC-SHA256 hexadecimal válida de 64 caracteres.',
      });
    }

    let secret: string;
    try {
      secret = this.wompiConfig.getWebhookVerificationSecret();
    } catch {
      this.logger.error(
        '[BE-WOMPI-22] Configuración de secreto webhook Wompi no disponible para el ambiente activo.',
      );
      throw new UnauthorizedException({
        code: 'WOMPI_WEBHOOK_SECRET_UNAVAILABLE',
        message: 'No es posible verificar la autenticidad del webhook.',
      });
    }

    const expectedHex = crypto
      .createHmac('sha256', secret)
      .update(rawBuffer)
      .digest('hex');

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const receivedBuf = Buffer.from(receivedHex, 'hex');

    if (
      expectedBuf.length !== SHA256_BYTE_LENGTH ||
      receivedBuf.length !== SHA256_BYTE_LENGTH ||
      expectedBuf.length !== receivedBuf.length
    ) {
      throw new UnauthorizedException({
        code: 'INVALID_WOMPI_HASH_FORMAT',
        message: 'Longitud de firma HMAC-SHA256 inválida.',
      });
    }

    if (!crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
      this.logger.warn(
        `[BE-WOMPI-22] Firma HMAC-SHA256 de webhook Wompi rechazada (env=${this.wompiConfig.getEnvironment()}).`,
      );
      throw new UnauthorizedException({
        code: 'INVALID_WOMPI_WEBHOOK_SIGNATURE',
        message: 'Firma criptográfica de webhook Wompi inválida.',
      });
    }
  }
}
