import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  UploadOptions,
  ProcessedMediaFile,
} from '../interfaces/upload-options.interface';
import { MediaAssetUtil } from '../utils/media-asset.util';

@Injectable()
export class MediaProcessingService {
  private readonly logger = new Logger(MediaProcessingService.name);

  private readonly defaultAllowedMimeTypes = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'application/pdf',
    'video/mp4',
    'video/webm',
  ];

  private readonly defaultMaxSizeBytes = 10 * 1024 * 1024;

  async process(
    file: Express.Multer.File,
    options?: UploadOptions,
  ): Promise<ProcessedMediaFile> {
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException(
        'El archivo es requerido y no puede estar vacío.',
      );
    }

    const sizeBytes = file.buffer.length;
    const maxSizeBytes = options?.maxSizeBytes ?? this.defaultMaxSizeBytes;

    if (sizeBytes > maxSizeBytes) {
      throw new BadRequestException(
        `El tamaño del archivo (${(sizeBytes / (1024 * 1024)).toFixed(2)} MB) excede el límite permitido de ${(maxSizeBytes / (1024 * 1024)).toFixed(2)} MB.`,
      );
    }

    const declaredMime = (file.mimetype || '').toLowerCase().trim();
    const allowedTypes =
      options?.allowedMimeTypes ?? this.defaultAllowedMimeTypes;

    if (!allowedTypes.includes(declaredMime)) {
      throw new BadRequestException(
        `El tipo de archivo '${declaredMime}' no está permitido. Formatos aceptados: ${allowedTypes.join(', ')}`,
      );
    }

    const detectedMime = this.detectRealMimeType(file.buffer);

    if (detectedMime === 'application/x-executable') {
      throw new BadRequestException(
        'El archivo enviado contiene un formato ejecutable no permitido.',
      );
    }

    if (detectedMime && declaredMime !== detectedMime) {
      const isJpegEquiv =
        (declaredMime === 'image/jpeg' || declaredMime === 'image/jpg') &&
        detectedMime === 'image/jpeg';

      if (!isJpegEquiv) {
        throw new BadRequestException(
          `MIME falsificado detectado: el archivo fue declarado como '${declaredMime}' pero los magic bytes corresponden a '${detectedMime}'.`,
        );
      }
    }

    if (!detectedMime && declaredMime !== 'application/octet-stream') {
      throw new BadRequestException(
        `MIME falsificado detectado: el archivo fue declarado como '${declaredMime}' pero su contenido no coincide con los magic bytes esperados.`,
      );
    }

    if (declaredMime === 'image/svg+xml') {
      this.validateSvgSecurity(file.buffer);
    }

    const resolvedMime = detectedMime ?? declaredMime;
    const originalName = MediaAssetUtil.sanitizeOriginalName(file.originalname);
    const extension = MediaAssetUtil.deduceExtension(
      originalName,
      resolvedMime,
    );
    const storageKey = MediaAssetUtil.generateStorageKey(
      extension,
      options?.prefix,
    );
    const checksumSha256 = createHash('sha256')
      .update(file.buffer)
      .digest('hex');

    const dimensions = this.extractDimensions(file.buffer, resolvedMime);

    if (
      options?.enforceDimensions &&
      (!dimensions.width || !dimensions.height)
    ) {
      throw new BadRequestException(
        'No se pudieron determinar las dimensiones válidas de la imagen proporcionada.',
      );
    }

    return {
      storageKey,
      originalName,
      mimeType: resolvedMime,
      extension,
      sizeBytes,
      checksumSha256,
      widthPx: dimensions.width,
      heightPx: dimensions.height,
      buffer: file.buffer,
    };
  }

  /**
   * Detecta el MIME real a partir de los magic bytes del buffer.
   */
  detectRealMimeType(buffer: Buffer): string | null {
    if (!buffer || buffer.length < 4) {
      return null;
    }

    if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
      return 'application/x-executable';
    }

    if (
      buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46
    ) {
      return 'application/x-executable';
    }

    if (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'image/png';
    }

    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }

    if (
      buffer.length >= 6 &&
      buffer[0] === 0x47 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x38 &&
      (buffer[4] === 0x37 || buffer[4] === 0x39) &&
      buffer[5] === 0x61
    ) {
      return 'image/gif';
    }

    if (
      buffer.length >= 12 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }

    if (
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46
    ) {
      return 'application/pdf';
    }

    if (buffer.length >= 8 && buffer.toString('ascii', 4, 8) === 'ftyp') {
      return 'video/mp4';
    }

    if (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    ) {
      return 'video/webm';
    }

    const textPreview = buffer
      .slice(0, Math.min(buffer.length, 1024))
      .toString('utf8')
      .trim();
    if (
      textPreview.startsWith('<svg') ||
      (textPreview.startsWith('<?xml') && textPreview.includes('<svg'))
    ) {
      return 'image/svg+xml';
    }

    return null;
  }

  /**
   * Inspecciona el contenido SVG para bloquear XSS, scripts, inline event handlers y XXE.
   */
  validateSvgSecurity(buffer: Buffer): void {
    const content = buffer.toString('utf8');

    if (/<script[\s>]/i.test(content)) {
      throw new BadRequestException(
        'El archivo SVG contiene etiquetas <script> no permitidas por seguridad.',
      );
    }

    if (/on[a-z]+\s*=/i.test(content)) {
      throw new BadRequestException(
        'El archivo SVG contiene manejadores de eventos en línea (inline handlers) no permitidos.',
      );
    }

    if (/javascript\s*:/i.test(content)) {
      throw new BadRequestException(
        'El archivo SVG contiene URIs javascript: no permitidas.',
      );
    }

    if (/<!ENTITY/i.test(content) || /SYSTEM\s+["']/i.test(content)) {
      throw new BadRequestException(
        'El archivo SVG contiene definiciones de entidades externas (XXE) no permitidas.',
      );
    }
  }

  private extractDimensions(
    buffer: Buffer,
    mimeType: string,
  ): { width: number | null; height: number | null } {
    try {
      if (mimeType === 'image/png' && buffer.length >= 24) {
        if (
          buffer[0] === 0x89 &&
          buffer[1] === 0x50 &&
          buffer[2] === 0x4e &&
          buffer[3] === 0x47
        ) {
          return {
            width: buffer.readUInt32BE(16),
            height: buffer.readUInt32BE(20),
          };
        }
      }

      if (mimeType === 'image/gif' && buffer.length >= 10) {
        const header = buffer.toString('ascii', 0, 6);
        if (header.startsWith('GIF')) {
          return {
            width: buffer.readUInt16LE(6),
            height: buffer.readUInt16LE(8),
          };
        }
      }

      if (
        (mimeType === 'image/jpeg' || mimeType === 'image/jpg') &&
        buffer.length >= 4
      ) {
        return this.extractJpegDimensions(buffer);
      }

      if (mimeType === 'image/webp' && buffer.length >= 30) {
        return this.extractWebpDimensions(buffer);
      }
    } catch (error) {
      this.logger.warn(
        `Error al extraer dimensiones binarias para ${mimeType}: ${error instanceof Error ? error.message : 'Error desconocido'}`,
      );
    }

    return { width: null, height: null };
  }

  private extractJpegDimensions(buffer: Buffer): {
    width: number | null;
    height: number | null;
  } {
    let offset = 2;
    while (offset < buffer.length - 8) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }

      const marker = buffer[offset + 1];
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSof && offset + 8 < buffer.length) {
        return {
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      }

      const segmentLength = buffer.readUInt16BE(offset + 2);
      offset += 2 + segmentLength;
    }
    return { width: null, height: null };
  }

  private extractWebpDimensions(buffer: Buffer): {
    width: number | null;
    height: number | null;
  } {
    const riff = buffer.toString('ascii', 0, 4);
    const webp = buffer.toString('ascii', 8, 12);
    if (riff !== 'RIFF' || webp !== 'WEBP') {
      return { width: null, height: null };
    }

    const chunkType = buffer.toString('ascii', 12, 16);

    if (chunkType === 'VP8X' && buffer.length >= 30) {
      return {
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3),
      };
    }

    if (chunkType === 'VP8 ' && buffer.length >= 30) {
      return {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }

    if (chunkType === 'VP8L' && buffer.length >= 25) {
      const b1 = buffer[21];
      const b2 = buffer[22];
      const b3 = buffer[23];
      const b4 = buffer[24];
      return {
        width: 1 + (((b2 & 0x3f) << 8) | b1),
        height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)),
      };
    }

    return { width: null, height: null };
  }
}
