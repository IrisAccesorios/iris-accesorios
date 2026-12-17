import { randomUUID } from 'crypto';
import * as path from 'path';

export class MediaAssetUtil {
  private static readonly MIME_EXTENSION_MAP: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/svg+xml': 'svg',
    'application/pdf': 'pdf',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
  };

  /**
   * Sanitiza el nombre original eliminando caracteres de control, saltos de línea,
   * secuencias de path traversal y caracteres no ASCII peligrosos.
   */
  static sanitizeOriginalName(rawName: string): string {
    if (!rawName || typeof rawName !== 'string') {
      return 'unnamed_file';
    }

    let sanitized = path.basename(rawName.trim());
    sanitized = sanitized.replace(/\.\.+[/\\]/g, '');
    sanitized = [...sanitized]
      .filter((ch) => {
        const code = ch.charCodeAt(0);
        return code > 0x1f && code !== 0x7f;
      })
      .join('');
    sanitized = sanitized.replace(/[^a-zA-Z0-9.\-_ ]/g, '_').trim();

    if (!sanitized || sanitized === '.' || sanitized === '..') {
      sanitized = 'unnamed_file';
    }

    return sanitized.length > 255 ? sanitized.slice(0, 255) : sanitized;
  }

  static deduceExtension(fileName?: string, mimeType?: string): string {
    if (fileName) {
      const ext = path.extname(fileName).toLowerCase().replace(/^\./, '');
      if (ext && /^[a-z0-9]{1,10}$/i.test(ext)) {
        return ext;
      }
    }

    if (mimeType && this.MIME_EXTENSION_MAP[mimeType.toLowerCase()]) {
      return this.MIME_EXTENSION_MAP[mimeType.toLowerCase()];
    }

    return 'bin';
  }

  /**
   * Genera una clave de almacenamiento única e impredecible (content/assets/${uuid}.${ext}).
   * Nunca utiliza el nombre original como ruta física.
   */
  static generateStorageKey(
    extension: string,
    prefix: string = 'content/assets',
  ): string {
    const uuid = randomUUID();
    const cleanExt = extension.toLowerCase().replace(/^\./, '').trim() || 'bin';
    const cleanPrefix = prefix.replace(/^\/+|\/+$/g, '');

    return `${cleanPrefix}/${uuid}.${cleanExt}`;
  }
}
