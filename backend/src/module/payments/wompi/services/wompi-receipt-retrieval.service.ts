import { Injectable, Logger, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import * as net from 'net';
import { DataSource } from 'typeorm';
import { PaymentAttempt } from '../../entities/payment-attempt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';
import { PaymentAttemptRepository } from '../../repositories/payment-attempt.repository';
import { WompiConfigService } from '../config/wompi-config.service';
import { WOMPI_OFFICIAL_API_HOSTS } from '../config/wompi-env.validators';
import { WOMPI_OFFICIAL_PAYMENT_URL_HOSTS } from '../domain/payment-attempt-state.policy';
import { PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES } from '../domain/payment-receipt-metadata.validator';
import {
  WompiDomainErrorCode,
  WompiDomainException,
} from '../domain/wompi-domain-errors';
import { WompiApiError, WompiApiErrorCode } from '../http/wompi-api.errors';
import { WompiHttpClient } from '../http/wompi-http.client';
import { sanitizeWompiLogString } from '../http/wompi-log-sanitizer.util';
import { WompiReceiptFile } from '../types/wompi.types';

export interface VerifiedWompiReceiptMetadata {
  readonly transactionId: string;
  readonly authorizationCode: string | null;
  readonly issuedAt: Date | null;
  readonly mimeType: string;
  readonly fileSize: number;
  readonly sha256: string;
}

export interface RetrievedWompiReceiptResult {
  readonly file: WompiReceiptFile;
  readonly metadata: VerifiedWompiReceiptMetadata;
}

const ALLOWED_RECEIPT_HOSTS = new Set<string>([
  ...WOMPI_OFFICIAL_API_HOSTS,
  ...WOMPI_OFFICIAL_PAYMENT_URL_HOSTS,
]);

const MIME_TO_EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
};

/**
 * Valida firma binaria (magic bytes) y Content-Type real de un comprobante Wompi.
 * Rechaza HTML, SVG, scripts, archivos vacíos/truncados o discrepancias MIME.
 */
export function validateWompiReceiptBinary(
  buffer: Buffer,
  rawContentType: string | null | undefined,
): {
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg';
  extension: string;
} {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      'El comprobante recibido de Wompi está vacío.',
      { retryable: true, ambiguous: false },
    );
  }

  if (buffer.byteLength > PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE,
      `El comprobante excede el límite máximo de ${PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES} bytes.`,
      { retryable: false, ambiguous: false },
    );
  }

  const normalizedMime = String(rawContentType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (
    normalizedMime === 'text/html' ||
    normalizedMime === 'application/xhtml+xml' ||
    normalizedMime === 'text/javascript' ||
    normalizedMime === 'application/javascript' ||
    normalizedMime === 'image/svg+xml'
  ) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `Tipo de contenido prohibido para comprobante: ${normalizedMime}.`,
      { retryable: false, ambiguous: false },
    );
  }

  // Detectar HTML disfrazado independientemente del Content-Type
  const headText = buffer
    .subarray(0, 256)
    .toString('utf8')
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<!doctype html') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      'Se rechazó una respuesta HTML recibida en lugar de un comprobante binario.',
      { retryable: false, ambiguous: false },
    );
  }

  const isPdf =
    buffer.byteLength >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isPng =
    buffer.byteLength >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  const isJpeg =
    buffer.byteLength >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;

  let detectedMime: 'application/pdf' | 'image/png' | 'image/jpeg' | null =
    null;
  if (isPdf) detectedMime = 'application/pdf';
  else if (isPng) detectedMime = 'image/png';
  else if (isJpeg) detectedMime = 'image/jpeg';

  if (!detectedMime) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      'Firma binaria (magic bytes) del comprobante no corresponde a PDF, PNG o JPEG válido.',
      { retryable: false, ambiguous: false },
    );
  }

  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    normalizedMime !== detectedMime &&
    !(detectedMime === 'image/jpeg' && normalizedMime === 'image/jpg')
  ) {
    throw new WompiApiError(
      WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
      `Discrepancia entre Content-Type (${normalizedMime}) y firma binaria real (${detectedMime}).`,
      { retryable: false, ambiguous: false },
    );
  }

  return {
    mimeType: detectedMime,
    extension: MIME_TO_EXTENSION[detectedMime],
  };
}

/**
 * Servicio seguro de recuperación del comprobante oficial Wompi (`BE-WOMPI-31`).
 */
@Injectable()
export class WompiReceiptRetrievalService {
  private readonly logger = new Logger(WompiReceiptRetrievalService.name);

  constructor(
    private readonly wompiHttp: WompiHttpClient,
    private readonly wompiConfig: WompiConfigService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly attemptRepository?: PaymentAttemptRepository,
  ) {}

  public async fetchVerifiedReceipt(
    transactionId: string,
  ): Promise<RetrievedWompiReceiptResult> {
    const cleanTxId =
      typeof transactionId === 'string' ? transactionId.trim() : '';
    if (!cleanTxId) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'transactionId es obligatorio para descargar el comprobante.',
      );
    }

    // 1. Exigir aprobación bancaria verificada (PaymentStatus.APPROVED) en Iris
    const { payment, attempt } =
      await this.assertApprovedTransaction(cleanTxId);

    try {
      // 2. Invocar GET /TransaccionCompra/{idTransaccion}/comprobante
      const rawResponse =
        await this.wompiHttp.getComprobanteTransaccion(cleanTxId);
      let finalBuffer = rawResponse.content;
      let finalContentType = rawResponse.contentType;

      // 3. Si el proveedor responde JSON con URL de descarga, validarla estrictamente (HTTPS + allowlist, sin redirecciones)
      const trimmedMime = String(finalContentType || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (
        trimmedMime === 'application/json' ||
        finalBuffer.subarray(0, 1).toString('utf8') === '{'
      ) {
        const downloadUrl = this.extractAllowedReceiptUrlFromJson(finalBuffer);
        const fetched = await this.downloadFromAllowedHttpsUrl(downloadUrl);
        finalBuffer = fetched.buffer;
        finalContentType = fetched.contentType;
      }

      // 4. Validar Content-Type + magic bytes reales + límites de tamaño
      const { mimeType, extension } = validateWompiReceiptBinary(
        finalBuffer,
        finalContentType,
      );

      // 5. Preservar bytes exactos y calcular/verificar integridad SHA-256
      const sha256Before = crypto
        .createHash('sha256')
        .update(finalBuffer)
        .digest('hex');
      const exactCopy = Buffer.from(finalBuffer);
      const sha256After = crypto
        .createHash('sha256')
        .update(exactCopy)
        .digest('hex');

      if (sha256Before !== sha256After) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
          'Fallo de integridad SHA-256 al copiar bytes del comprobante.',
          { retryable: true, ambiguous: false },
        );
      }

      return {
        file: {
          transactionId: cleanTxId,
          fileName: `wompi-receipt-${cleanTxId}.${extension}`,
          contentType: mimeType,
          content: exactCopy,
          byteLength: exactCopy.byteLength,
        },
        metadata: {
          transactionId: cleanTxId,
          authorizationCode:
            attempt?.authorizationCode ?? payment.externalReference ?? null,
          issuedAt: attempt?.confirmedAt ?? payment.updatedAt ?? null,
          mimeType,
          fileSize: exactCopy.byteLength,
          sha256: sha256After,
        },
      };
    } catch (error: any) {
      // Clasificar 404 temporal, 429 y 5xx como recuperables para BE-WOMPI-33 sin revertir Payment.APPROVED
      if (
        error instanceof WompiApiError &&
        (error.code === WompiApiErrorCode.WOMPI_NOT_FOUND ||
          error.code === WompiApiErrorCode.WOMPI_RATE_LIMITED ||
          error.code === WompiApiErrorCode.WOMPI_SERVER_ERROR ||
          error.code === WompiApiErrorCode.WOMPI_TIMEOUT ||
          error.code === WompiApiErrorCode.WOMPI_TRANSPORT_ERROR)
      ) {
        throw new WompiApiError(
          error.code,
          sanitizeWompiLogString(error.message),
          {
            httpStatus: error.httpStatus,
            retryable: true,
            ambiguous: false,
            retryAfterMs: error.retryAfterMs,
          },
        );
      }
      throw error;
    }
  }

  private async assertApprovedTransaction(transactionId: string): Promise<{
    payment: Payment;
    attempt: PaymentAttempt | null;
  }> {
    const attempt = this.attemptRepository
      ? await this.attemptRepository.findByTransactionId(
          PaymentProvider.WOMPI,
          transactionId,
        )
      : await this.dataSource.manager.findOne(PaymentAttempt, {
          where: { provider: PaymentProvider.WOMPI, transactionId },
        });

    const payment = attempt
      ? await this.dataSource.manager.findOne(Payment, {
          where: { id: attempt.paymentId },
        })
      : await this.dataSource.manager.findOne(Payment, {
          where: { transactionId },
        });

    if (!payment || payment.status !== PaymentStatus.APPROVED) {
      throw new WompiDomainException(
        WompiDomainErrorCode.PAYMENT_APPROVAL_EVIDENCE_REQUIRED,
        'Solo se permite recuperar comprobantes de transacciones con aprobación bancaria verificada (APPROVED).',
      );
    }

    return { payment, attempt: attempt ?? null };
  }

  private extractAllowedReceiptUrlFromJson(buffer: Buffer): string {
    let parsed: any;
    try {
      parsed = JSON.parse(buffer.toString('utf8'));
    } catch {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
        'Respuesta JSON inválida al consultar comprobante Wompi.',
        { retryable: false, ambiguous: false },
      );
    }

    const rawUrl =
      parsed?.urlComprobante ||
      parsed?.comprobanteUrl ||
      parsed?.url ||
      parsed?.urlDescarga;
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
        'El JSON de comprobante Wompi no incluye una URL de descarga válida.',
        { retryable: false, ambiguous: false },
      );
    }

    let urlObj: URL;
    try {
      urlObj = new URL(rawUrl.trim());
    } catch {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        'URL de comprobante malformada.',
        { retryable: false, ambiguous: false },
      );
    }

    const hostname = urlObj.hostname.toLowerCase();
    if (
      urlObj.protocol !== 'https:' ||
      net.isIP(hostname) !== 0 ||
      !ALLOWED_RECEIPT_HOSTS.has(hostname)
    ) {
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_HOST_NOT_ALLOWED,
        `Destino de comprobante bloqueado por seguridad SSRF: ${urlObj.origin}`,
        { retryable: false, ambiguous: false },
      );
    }

    return urlObj.toString();
  }

  private async downloadFromAllowedHttpsUrl(
    targetUrl: string,
  ): Promise<{ buffer: Buffer; contentType: string }> {
    const timeoutMs = this.wompiConfig.getTimings().httpTimeoutMs ?? 7000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'error',
      });

      if (response.status === 404) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_NOT_FOUND,
          'Comprobante aún no disponible en almacenamiento Wompi (404).',
          { httpStatus: 404, retryable: true, ambiguous: false },
        );
      }
      if (response.status === 429) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_RATE_LIMITED,
          'Rate limit al descargar comprobante Wompi (429).',
          { httpStatus: 429, retryable: true, ambiguous: false },
        );
      }
      if (response.status >= 500) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_SERVER_ERROR,
          `Error del servidor Wompi (${response.status}) al descargar comprobante.`,
          { httpStatus: response.status, retryable: true, ambiguous: false },
        );
      }
      if (!response.ok) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_INVALID_RESPONSE,
          `Estado HTTP inesperado (${response.status}) al descargar comprobante.`,
          { httpStatus: response.status, retryable: false, ambiguous: false },
        );
      }

      const arr = await response.arrayBuffer();
      const buffer = Buffer.from(arr);
      if (buffer.byteLength > PAYMENT_RECEIPT_MAX_FILE_SIZE_BYTES) {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_RESPONSE_TOO_LARGE,
          'El archivo descargado excede el tamaño máximo permitido.',
          { retryable: false, ambiguous: false },
        );
      }

      return {
        buffer,
        contentType:
          response.headers.get('content-type') || 'application/octet-stream',
      };
    } catch (error: any) {
      if (error instanceof WompiApiError) {
        throw error;
      }
      if (error?.name === 'AbortError') {
        throw new WompiApiError(
          WompiApiErrorCode.WOMPI_TIMEOUT,
          'Timeout al descargar comprobante Wompi.',
          { retryable: true, ambiguous: false },
        );
      }
      throw new WompiApiError(
        WompiApiErrorCode.WOMPI_TRANSPORT_ERROR,
        `Error de transporte descargando comprobante Wompi: ${sanitizeWompiLogString(error?.message || 'network')}`,
        { retryable: true, ambiguous: false },
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
