import { Global, Module } from '@nestjs/common';
import { NeonStorageService } from './neon-storage.service';

@Global()
@Module({
  providers: [NeonStorageService],
  exports: [NeonStorageService],
})
export class StorageModule {}
