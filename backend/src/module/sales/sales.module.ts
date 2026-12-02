import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Sale } from './entities/sale.entity';
import { SaleDetail } from './entities/sale-detail.entity';
import { SalePayment } from './entities/sale-payment.entity';
import { PosService } from '../services/entities/pos-service.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { PosSalesService } from './sales.service';
import { PosTaxCalculationService } from './services/pos-tax-calculation.service';
import { PosCashCalculationService } from './services/pos-cash-calculation.service';
import { PosSalesController } from './pos-sales.controller';
import { ProductsModule } from '../products/products.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Sale,
      SaleDetail,
      SalePayment,
      PosService,
      Customer,
      Inventory,
      InventoryDetail,
      InventoryMovement,
    ]),
    ProductsModule,
    UsersModule,
  ],
  controllers: [PosSalesController],
  providers: [
    PosSalesService,
    PosTaxCalculationService,
    PosCashCalculationService,
  ],
  exports: [
    TypeOrmModule,
    PosSalesService,
    PosTaxCalculationService,
    PosCashCalculationService,
  ],
})
export class SalesModule {}
