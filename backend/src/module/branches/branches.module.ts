import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Branch } from './entities/branch.entity';
import { Department } from './entities/department.entity';
import { District } from './entities/district.entity';
import { BranchesService } from './branches.service';
import { BranchesController } from './branches.controller';
import { AdminBranchesController } from './admin-branches.controller';
import { BranchAudit } from './entities/branch-audit.entity';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([Branch, Department, District, BranchAudit]),
  ],
  controllers: [BranchesController, AdminBranchesController],
  providers: [BranchesService],
  exports: [BranchesService],
})
export class BranchesModule {}
