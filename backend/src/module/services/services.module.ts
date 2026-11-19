import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PosService } from './entities/pos-service.entity';
import { PosServicesService } from './services.service';
import { PosServicesController } from './pos-services.controller';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [TypeOrmModule.forFeature([PosService]), UsersModule],
  controllers: [PosServicesController],
  providers: [PosServicesService],
  exports: [TypeOrmModule, PosServicesService],
})
export class ServicesModule {}
