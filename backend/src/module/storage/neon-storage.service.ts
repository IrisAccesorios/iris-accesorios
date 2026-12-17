import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { UrlUtil } from '../../common/utils/url.util';

/** Almacenamiento único de objetos para el ERP y el e-commerce (Neon S3). */
@Injectable()
export class NeonStorageService {
  private readonly logger = new Logger(NeonStorageService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(private readonly config: ConfigService) {
    const endpoint = this.config.get<string>('AWS_ENDPOINT_URL_S3')?.trim();
    const accessKeyId = this.config.get<string>('AWS_ACCESS_KEY_ID')?.trim();
    const secretAccessKey = this.config
      .get<string>('AWS_SECRET_ACCESS_KEY')
      ?.trim();
    this.bucket = this.config.get<string>('AWS_S3_BUCKET', 'assets').trim();
    if (!endpoint || !accessKeyId || !secretAccessKey || !this.bucket) {
      throw new Error(
        'Neon Storage requiere AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY y AWS_S3_BUCKET (por defecto: assets).',
      );
    }
    // forcePathStyle es obligatorio en los endpoints S3 de Neon.
    this.s3 = new S3Client({
      endpoint,
      region: this.config.get<string>('AWS_REGION', 'us-east-1'),
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  /** Impide rutas arbitrarias y claves malformadas en URLs externas públicas (/uploads/*). */
  normalizeKey(key: string): string {
    const normalized = key.replace(/^\/+/, '');
    const hasControlChars = [...normalized].some((ch) => {
      const code = ch.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    });
    if (
      !normalized ||
      normalized.length > 1024 ||
      hasControlChars ||
      /[\\?#]/.test(normalized) ||
      normalized
        .split('/')
        .some((part) => !part || part === '.' || part === '..')
    ) {
      throw new BadRequestException('Ruta de archivo no válida');
    }
    if (/^private\//i.test(normalized)) {
      throw new ForbiddenException('Acceso denegado a almacenamiento privado');
    }
    // Solo se exponen los espacios de nombres públicos usados por este backend.
    if (!/^(products|invoices|content)\//.test(normalized)) {
      throw new BadRequestException('Ruta de archivo no permitida');
    }
    return normalized;
  }

  /** Valida estrictamente rutas del espacio de nombres privado (comprobantes Wompi). */
  normalizePrivateKey(key: string): string {
    const normalized = String(key || '').replace(/^\/+/, '');
    const hasControlChars = [...normalized].some((ch) => {
      const code = ch.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    });
    if (
      !normalized ||
      normalized.length > 512 ||
      hasControlChars ||
      /[\\?#]/.test(normalized) ||
      normalized
        .split('/')
        .some((part) => !part || part === '.' || part === '..')
    ) {
      throw new BadRequestException('Ruta privada de archivo no válida');
    }
    if (!/^private\/wompi-receipts\//.test(normalized)) {
      throw new ForbiddenException(
        'Prefijo privado de comprobantes no permitido',
      );
    }
    return normalized;
  }

  getPublicUrl(key: string): string {
    const validKey = this.normalizeKey(key);
    const encoded = validKey.split('/').map(encodeURIComponent).join('/');
    return `${UrlUtil.getBaseUrl()}/uploads/${encoded}`;
  }

  async upload(
    buffer: Buffer,
    key: string,
    contentType: string,
  ): Promise<string> {
    const validKey = this.normalizeKey(key);
    if (!buffer?.length) throw new BadRequestException('El archivo está vacío');
    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: validKey,
          Body: buffer,
          ContentType: contentType || 'application/octet-stream',
          ContentDisposition: 'inline',
          CacheControl: 'public, max-age=86400',
        }),
      );
      return this.getPublicUrl(validKey);
    } catch (error) {
      this.logger.error(
        `No se pudo subir ${validKey} a Neon`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'No se pudo almacenar el archivo en Neon Storage',
      );
    }
  }

  async getObject(key: string, range?: string) {
    return this.s3.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizeKey(key),
        ...(range ? { Range: range } : {}),
      }),
    );
  }

  /** Descarga directa temporal de un objeto privado (útil para integraciones futuras). */
  async getSignedDownloadUrl(
    key: string,
    expiresInSeconds = 900,
  ): Promise<string> {
    const seconds = Math.min(Math.max(expiresInSeconds, 60), 3600);
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizeKey(key),
      }),
      { expiresIn: seconds },
    );
  }

  async headObject(key: string) {
    return this.s3.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizeKey(key),
      }),
    );
  }

  /** Sube un comprobante al prefijo privado sin ACL pública ni URL pública. */
  async uploadPrivate(
    buffer: Buffer,
    key: string,
    contentType: string,
  ): Promise<{
    storageKey: string;
    sha256: string;
    fileSize: number;
    contentType: string;
  }> {
    const validKey = this.normalizePrivateKey(key);
    if (!buffer?.length) {
      throw new BadRequestException('El archivo privado está vacío');
    }
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const sse = this.config
      .get<string>('AWS_S3_SERVER_SIDE_ENCRYPTION')
      ?.trim();

    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: validKey,
          Body: buffer,
          ContentType: contentType || 'application/octet-stream',
          ContentDisposition: 'attachment',
          CacheControl: 'no-store',
          ...(sse ? { ServerSideEncryption: sse as any } : {}),
        }),
      );
      return {
        storageKey: validKey,
        sha256,
        fileSize: buffer.byteLength,
        contentType,
      };
    } catch (error) {
      this.logger.error(
        `No se pudo subir objeto privado ${validKey}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'No se pudo almacenar el comprobante privado en Neon Storage',
      );
    }
  }

  async getPrivateObject(key: string, range?: string) {
    return this.s3.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizePrivateKey(key),
        ...(range ? { Range: range } : {}),
      }),
    );
  }

  async headPrivateObject(key: string) {
    return this.s3.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizePrivateKey(key),
      }),
    );
  }

  async existsPrivate(key: string): Promise<boolean> {
    try {
      await this.headPrivateObject(key);
      return true;
    } catch (error) {
      if (this.isNotFound(error)) return false;
      throw error;
    }
  }

  async getPrivateSignedDownloadUrl(
    key: string,
    expiresInSeconds = 300,
  ): Promise<string> {
    const seconds = Math.min(Math.max(expiresInSeconds, 60), 900);
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizePrivateKey(key),
      }),
      { expiresIn: seconds },
    );
  }

  async verifyPrivateObjectSha256(
    key: string,
    expectedSha256: string,
  ): Promise<boolean> {
    const obj = await this.getPrivateObject(key);
    const body = (obj as any)?.Body;
    if (!body) return false;

    let buf: Buffer;
    if (Buffer.isBuffer(body)) {
      buf = body;
    } else if (typeof body.transformToByteArray === 'function') {
      buf = Buffer.from(await body.transformToByteArray());
    } else {
      const chunks: Buffer[] = [];
      for await (const chunk of body as Readable) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      buf = Buffer.concat(chunks);
    }

    const actual = crypto.createHash('sha256').update(buf).digest('hex');
    return actual === expectedSha256.toLowerCase();
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.headObject(key);
      return true;
    } catch (error) {
      if (this.isNotFound(error)) return false;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: this.normalizeKey(key),
      }),
    );
  }

  isNotFound(error: unknown): boolean {
    const e = error as {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    } | null;
    return (
      e?.$metadata?.httpStatusCode === 404 ||
      e?.name === 'NoSuchKey' ||
      e?.name === 'NotFound'
    );
  }
}
