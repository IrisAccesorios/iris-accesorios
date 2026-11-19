import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Permission } from './entities/permission.entity';
import { PermissionsService } from './permissions.service';
import { PermissionsResolverService } from './services/permissions-resolver.service';
import { PermissionsController } from './permissions.controller';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [TypeOrmModule.forFeature([Permission]), AuthModule, UsersModule],
  controllers: [PermissionsController],
  providers: [PermissionsService, PermissionsResolverService],
  exports: [PermissionsService, PermissionsResolverService],
})
export class PermissionsModule {}
