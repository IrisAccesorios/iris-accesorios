import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs/promises';
import { constants as fsConstants } from 'fs';
import * as path from 'path';
import { MediaStoragePort } from '../interfaces/media-storage.port';
import { UrlUtil } from '../../../common/utils/url.util';

@Injectable()
export class LocalMediaStorageAdapter implements MediaStoragePort {
  private readonly logger = new Logger(LocalMediaStorageAdapter.name);
  private readonly baseUploadPath: string;

  constructor(private readonly configService: ConfigService) {
    const configuredDir =
      this.configService.get<string>('UPLOADS_DIR') || 'uploads';
    this.baseUploadPath = path.isAbsolute(configuredDir)
      ? configuredDir
      : path.join(process.cwd(), configuredDir);
  }

  /**
   * Resuelve y valida una ruta absoluta asegurando que no escape del directorio base.
   */
  private resolveSafePath(key: string): string {
    const normalizedKey = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(this.baseUploadPath, normalizedKey);

    if (!fullPath.startsWith(path.resolve(this.baseUploadPath))) {
      throw new Error(`Ruta de almacenamiento no permitida: ${key}`);
    }

    return fullPath;
  }

  async upload(
    fileBuffer: Buffer,
    key: string,
    _mimeType: string,
  ): Promise<{ publicUrl: string }> {
    const destinationPath = this.resolveSafePath(key);
    const directory = path.dirname(destinationPath);

    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(destinationPath, fileBuffer);

    const normalizedKey = key.replace(/\\/g, '/').replace(/^\/+/, '');
    const relativeUrl = `/uploads/${normalizedKey}`;
    const publicUrl = UrlUtil.resolveImageUrl(relativeUrl) ?? relativeUrl;

    return { publicUrl };
  }

  async delete(key: string): Promise<void> {
    const filePath = this.resolveSafePath(key);
    try {
      await fs.unlink(filePath);
    } catch (error: any) {
      if (error?.code !== 'ENOENT') {
        this.logger.error(
          `Error al eliminar archivo local para la clave ${key}: ${error.message}`,
          error.stack,
        );
        throw error;
      }
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      const filePath = this.resolveSafePath(key);
      await fs.access(filePath, fsConstants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}
