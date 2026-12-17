import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { Readable } from 'node:stream';
import { DataSource } from 'typeorm';
import { Order } from '../../../orders/entities/order.entity';
import { NeonStorageService } from '../../../storage/neon-storage.service';
import { PaymentReceipt } from '../../entities/payment-receipt.entity';
import { Payment } from '../../entities/payment.entity';
import { PaymentReceiptStatus } from '../../enums/payment-receipt-status.enum';
import { PaymentStatus } from '../../enums/payment-status.enum';

export class OrderReceiptMetadataDto {
  @ApiProperty({ example: 'uuid-order' })
  orderId!: string;

  @ApiProperty({ example: 'ORD2026001' })
  orderNumber!: string;

  @ApiProperty({ example: 'uuid-payment' })
  paymentId!: string;

  @ApiPropertyOptional({ nullable: true, example: 'tx-wmp-100' })
  transactionId!: string | null;

  @ApiProperty({
    enum: PaymentReceiptStatus,
    example: PaymentReceiptStatus.READY,
  })
  status!: PaymentReceiptStatus;

  @ApiProperty({ example: '44.00' })
  amount!: string;

  @ApiProperty({ example: 'USD' })
  currency!: 'USD';

  @ApiPropertyOptional({ nullable: true, example: 'AUTH-123' })
  authorizationCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  issuedAt!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'application/pdf' })
  mimeType!: string | null;

  @ApiPropertyOptional({ nullable: true, example: 24576 })
  fileSize!: number | null;

  @ApiProperty({ example: true })
  downloadAvailable!: boolean;
}

export interface OrderReceiptDownloadPayload {
  readonly content: Buffer;
  readonly contentType: string;
  readonly fileName: string;
  readonly contentDisposition: string;
  readonly byteLength: number;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sanitizeReceiptDownloadFilename(rawName: string): string {
  const cleaned = String(rawName || 'comprobante-wompi.pdf')
    .replace(/[\r\n"'\\/]/g, '')
    .replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .trim();
  return cleaned || 'comprobante-wompi.pdf';
}

/**
 * Servicio de consulta y descarga segura de comprobantes oficiales (`BE-WOMPI-34`).
 */
@Injectable()
export class WompiOrderReceiptService {
  private readonly logger = new Logger(WompiOrderReceiptService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Optional()
    private readonly storage?: NeonStorageService,
  ) {}

  public async getReceiptMetadata(input: {
    orderIdentifier: string;
    user?: { id?: string; roles?: any[] } | null;
    guestAccessToken?: string | null;
  }): Promise<OrderReceiptMetadataDto> {
    const { order, payment, receipt } = await this.loadAndAuthorize(input);

    if (!receipt) {
      if (payment.status !== PaymentStatus.APPROVED) {
        throw new ConflictException({
          code: 'RECEIPT_NOT_AVAILABLE',
          message:
            'El comprobante no está disponible hasta que el pago sea aprobado.',
        });
      }
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        paymentId: payment.id,
        transactionId: payment.transactionId ?? null,
        status: PaymentReceiptStatus.PENDING,
        amount: payment.amount,
        currency: 'USD',
        authorizationCode: payment.externalReference ?? null,
        issuedAt: null,
        mimeType: null,
        fileSize: null,
        downloadAvailable: false,
      };
    }

    const isReady = receipt.status === PaymentReceiptStatus.READY;
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: payment.id,
      transactionId: receipt.transactionId,
      status: receipt.status,
      amount: receipt.amount,
      currency: 'USD',
      authorizationCode: receipt.authorizationCode ?? null,
      issuedAt: receipt.issuedAt ? receipt.issuedAt.toISOString() : null,
      mimeType: isReady ? (receipt.mimeType ?? null) : null,
      fileSize: isReady ? (receipt.fileSize ?? null) : null,
      downloadAvailable: isReady,
    };
  }

  public async downloadReceiptFile(input: {
    orderIdentifier: string;
    user?: { id?: string; roles?: any[] } | null;
    guestAccessToken?: string | null;
  }): Promise<OrderReceiptDownloadPayload> {
    const { order, receipt, actorLabel, channel } =
      await this.loadAndAuthorize(input);

    if (
      !receipt ||
      receipt.status !== PaymentReceiptStatus.READY ||
      !receipt.storageKey
    ) {
      this.logger.warn(
        `[BE-WOMPI-34][AUDIT_RECEIPT_DOWNLOAD_DENIED] orderId=${order.id} receiptId=${receipt?.id ?? 'none'} actor=${actorLabel} channel=${channel} reason=NOT_READY`,
      );
      throw new ConflictException({
        code: 'RECEIPT_NOT_READY',
        message: 'El comprobante aún no está listo para descarga.',
      });
    }

    if (!this.storage) {
      throw new ConflictException({
        code: 'RECEIPT_STORAGE_UNAVAILABLE',
        message: 'Servicio de almacenamiento privado no disponible.',
      });
    }

    const obj = await this.storage.getPrivateObject(receipt.storageKey);
    const body = (obj as any)?.Body;
    let buffer: Buffer;
    if (Buffer.isBuffer(body)) {
      buffer = body;
    } else if (body && typeof body.transformToByteArray === 'function') {
      buffer = Buffer.from(await body.transformToByteArray());
    } else if (body) {
      const chunks: Buffer[] = [];
      for await (const chunk of body as Readable) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      buffer = Buffer.concat(chunks);
    } else {
      throw new NotFoundException({
        code: 'RECEIPT_FILE_NOT_FOUND',
        message:
          'Archivo de comprobante no encontrado en almacenamiento privado.',
      });
    }

    const ext =
      receipt.mimeType === 'image/png'
        ? 'png'
        : receipt.mimeType === 'image/jpeg'
          ? 'jpg'
          : 'pdf';
    const safeFileName = sanitizeReceiptDownloadFilename(
      `comprobante-${order.orderNumber}.${ext}`,
    );

    // Auditoría sin storageKey, sin URL firmada y sin PII
    this.logger.log(
      `[BE-WOMPI-34][AUDIT_RECEIPT_DOWNLOAD_OK] orderId=${order.id} receiptId=${receipt.id} actor=${actorLabel} channel=${channel}`,
    );

    return {
      content: buffer,
      contentType: receipt.mimeType || 'application/pdf',
      fileName: safeFileName,
      contentDisposition: `attachment; filename="${safeFileName}"`,
      byteLength: buffer.byteLength,
    };
  }

  private async loadAndAuthorize(input: {
    orderIdentifier: string;
    user?: { id?: string; roles?: any[] } | null;
    guestAccessToken?: string | null;
  }): Promise<{
    order: Order;
    payment: Payment;
    receipt: PaymentReceipt | null;
    actorLabel: string;
    channel: 'REGISTERED' | 'GUEST' | 'ADMIN';
  }> {
    const cleanId = input.orderIdentifier?.trim();
    if (!cleanId) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Orden no encontrada.',
      });
    }

    const order = await this.dataSource.manager.findOne(Order, {
      where: UUID_REGEX.test(cleanId)
        ? { id: cleanId }
        : { orderNumber: cleanId },
    });
    if (!order) {
      throw new NotFoundException({
        code: 'ORDER_NOT_FOUND',
        message: 'Orden no encontrada.',
      });
    }

    const trimmedToken = input.guestAccessToken?.trim() || null;
    const isAdmin =
      Array.isArray(input.user?.roles) &&
      input.user.roles.some((r: any) => {
        const name = typeof r === 'string' ? r : r?.name;
        return name === 'ADMIN' || name === 'SUPERADMIN';
      });

    let actorLabel = 'anonymous';
    let channel: 'REGISTERED' | 'GUEST' | 'ADMIN' = 'GUEST';

    if (isAdmin) {
      actorLabel = `admin:${input.user?.id ?? 'unknown'}`;
      channel = 'ADMIN';
    } else if (order.customerId) {
      if (!input.user?.id) {
        this.logger.warn(
          `[BE-WOMPI-34][AUDIT_RECEIPT_ACCESS_DENIED] orderId=${order.id} reason=UNAUTHENTICATED`,
        );
        throw new UnauthorizedException({
          code: 'UNAUTHORIZED',
          message: 'Autenticación requerida para consultar el comprobante.',
        });
      }
      if (String(input.user.id) !== String(order.customerId)) {
        this.logger.warn(
          `[BE-WOMPI-34][AUDIT_RECEIPT_ACCESS_DENIED] orderId=${order.id} actor=customer:${input.user.id} reason=IDOR_MISMATCH`,
        );
        throw new ForbiddenException({
          code: 'ORDER_FORBIDDEN',
          message:
            'No tiene autorización para acceder al comprobante de este pedido.',
        });
      }
      actorLabel = `customer:${input.user.id}`;
      channel = 'REGISTERED';
    } else {
      if (!trimmedToken) {
        throw new UnauthorizedException({
          code: 'ORDER_ACCESS_TOKEN_REQUIRED',
          message: 'Se requiere X-Order-Access-Token para pedidos de invitado.',
        });
      }
      const expiresAt = (order as any).guestOrderAccessTokenExpiresAt;
      if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
        throw new UnauthorizedException({
          code: 'ORDER_ACCESS_TOKEN_EXPIRED',
          message: 'El token de acceso de invitado ha expirado.',
        });
      }
      if (!order.guestOrderAccessTokenHash) {
        throw new ForbiddenException({
          code: 'ORDER_FORBIDDEN',
          message: 'Acceso denegado al comprobante.',
        });
      }
      const expectedBuf = Buffer.from(order.guestOrderAccessTokenHash, 'hex');
      const providedBuf = Buffer.from(
        crypto.createHash('sha256').update(trimmedToken).digest('hex'),
        'hex',
      );
      if (
        expectedBuf.length !== providedBuf.length ||
        !crypto.timingSafeEqual(expectedBuf, providedBuf)
      ) {
        this.logger.warn(
          `[BE-WOMPI-34][AUDIT_RECEIPT_ACCESS_DENIED] orderId=${order.id} channel=GUEST reason=INVALID_TOKEN`,
        );
        throw new ForbiddenException({
          code: 'ORDER_FORBIDDEN',
          message: 'Token de acceso de invitado inválido para esta orden.',
        });
      }
      actorLabel = 'guest-token';
      channel = 'GUEST';
    }

    const payment = await this.dataSource.manager.findOne(Payment, {
      where: { orderId: order.id },
    });
    if (!payment || payment.orderId !== order.id) {
      throw new ConflictException({
        code: 'RECEIPT_REFERENCE_INCONSISTENT',
        message: 'Referencia de pago inconsistente para la orden.',
      });
    }

    const receipt = await this.dataSource.manager.findOne(PaymentReceipt, {
      where: { orderId: order.id },
    });
    if (
      receipt &&
      (receipt.orderId !== order.id || receipt.paymentId !== payment.id)
    ) {
      throw new ConflictException({
        code: 'RECEIPT_REFERENCE_INCONSISTENT',
        message:
          'Inconsistencia referencial entre Order, Payment y PaymentReceipt.',
      });
    }

    return { order, payment, receipt: receipt ?? null, actorLabel, channel };
  }
}
