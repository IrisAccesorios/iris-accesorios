import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from './entities/category.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { CategoriesService } from './categories.service';
import { CategoriesController } from './categories.controller';
import { EcommerceCategoriesController } from './ecommerce-categories.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Category, Inventory])],
  controllers: [CategoriesController, EcommerceCategoriesController],
  providers: [CategoriesService],
  exports: [TypeOrmModule, CategoriesService],
})
export class CategoriesModule {}
