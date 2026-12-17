import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PaymentProvider } from '../../enums/payment-provider.enum';
import { PaymentReceiptRepository } from '../../repositories/payment-receipt.repository';
import { NeonStorageService } from '../../../storage/neon-storage.service';
import { WompiConfigService } from '../config/wompi-config.service';
import { PAYMENT_RECEIPT_PRIVATE_PREFIX } from '../domain/payment-receipt-metadata.validator';

export interface StoreWompiReceiptInput {
  readonly receiptId: string;
  readonly transactionId: string;
  readonly provider?: PaymentProvider;
  readonly buffer: Buffer;
  readonly contentType: string;
  readonly authorizationCode?: string | null;
  readonly issuedAt?: Date | null;
}

export interface StoredWompiReceiptResult {
  readonly storageKey: string;
  readonly mimeType: string;
  readonly fileSize: number;
  readonly sha256: string;
  readonly reconciledFromExistingObject: boolean;
}

/**
 * Servicio de almacenamiento privado de comprobantes Wompi en S3 + PostgreSQL (`BE-WOMPI-32`).
 */
@Injectable()
export class WompiReceiptStorageService {
  private readonly logger = new Logger(WompiReceiptStorageService.name);

  constructor(
    private readonly storage: NeonStorageService,
    private readonly receiptRepository: PaymentReceiptRepository,
    private readonly wompiConfig: WompiConfigService,
  ) {}

  /**
   * Genera una clave privada determinista por ambiente, proveedor y `transactionId`
   * evitando colisiones entre sandbox/producción y distintos comercios.
   */
  public buildDeterministicStorageKey(
    transactionId: string,
    mimeType: string,
    provider: PaymentProvider = PaymentProvider.WOMPI,
  ): string {
    const env = this.wompiConfig.getEnvironment();
    const safeProvider = String(provider)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    const safeTx = String(transactionId || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '_');

    const ext =
      mimeType === 'image/png'
        ? 'png'
        : mimeType === 'image/jpeg'
          ? 'jpg'
          : 'pdf';

    return `${PAYMENT_RECEIPT_PRIVATE_PREFIX}${env}/${safeProvider}/${safeTx}.${ext}`;
  }

  public async storeAndPersistReceipt(
    input: StoreWompiReceiptInput,
  ): Promise<StoredWompiReceiptResult> {
    const provider = input.provider ?? PaymentProvider.WOMPI;
    const storageKey = this.buildDeterministicStorageKey(
      input.transactionId,
      input.contentType,
      provider,
    );

    let reconciledFromExistingObject = false;
    let uploadedSha256: string;

    const alreadyExists = await this.storage.existsPrivate(storageKey);
    if (alreadyExists) {
      // Reconciliación tras posible fallo previo de DB post-subida sin borrar evidencia válida
      const uploaded = await this.storage.uploadPrivate(
        input.buffer,
        storageKey,
        input.contentType,
      );
      uploadedSha256 = uploaded.sha256;
      reconciledFromExistingObject = true;
    } else {
      const uploaded = await this.storage.uploadPrivate(
        input.buffer,
        storageKey,
        input.contentType,
      );
      uploadedSha256 = uploaded.sha256;
    }

    const integrityOk = await this.storage.verifyPrivateObjectSha256(
      storageKey,
      uploadedSha256,
    );
    if (!integrityOk) {
      throw new ServiceUnavailableException(
        'Fallo de verificación SHA-256 tras subida del comprobante privado a S3.',
      );
    }

    try {
      await this.receiptRepository.markReady(input.receiptId, {
        storageKey,
        mimeType: input.contentType,
        fileSize: input.buffer.byteLength,
        sha256: uploadedSha256,
        storedAt: new Date(),
        authorizationCode: input.authorizationCode ?? null,
        issuedAt: input.issuedAt ?? null,
      });
    } catch (dbError: any) {
      // No borrar evidencia válida subida en S3; registrar clave determinista para reconciliación
      this.logger.error(
        `[BE-WOMPI-32] Error persistiendo PaymentReceipt en BD tras subida S3 exitosa (key=${storageKey}, sha256=${uploadedSha256}); objeto preservado para reconciliación.`,
        dbError?.stack,
      );
      throw dbError;
    }

    return {
      storageKey,
      mimeType: input.contentType,
      fileSize: input.buffer.byteLength,
      sha256: uploadedSha256,
      reconciledFromExistingObject,
    };
  }
}
