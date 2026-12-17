import { Injectable } from '@nestjs/common';
import { MediaStoragePort } from '../interfaces/media-storage.port';
import { NeonStorageService } from '../../storage/neon-storage.service';

/** Adaptador real de Neon Storage compatible con el puerto existente del CMS. */
@Injectable()
export class S3MediaStorageAdapter implements MediaStoragePort {
  constructor(private readonly storage: NeonStorageService) {}

  async upload(
    buffer: Buffer,
    key: string,
    mimeType: string,
  ): Promise<{ publicUrl: string }> {
    const publicUrl = await this.storage.upload(buffer, key, mimeType);
    return { publicUrl };
  }

  async delete(key: string): Promise<void> {
    await this.storage.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    return this.storage.exists(key);
  }
}
