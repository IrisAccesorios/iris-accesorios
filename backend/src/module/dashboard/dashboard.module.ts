import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './services/dashboard.service';
import { PeriodService } from './services/period.service';
import { DashboardRepository } from './repositories/dashboard.repository';
import { DashboardSummaryRepository } from './repositories/dashboard-summary.repository';
import { SalesOverTimeRepository } from './repositories/sales-over-time.repository';
import { SalesChannelsRepository } from './repositories/sales-channels.repository';
import { TopProductsRepository } from './repositories/top-products.repository';
import { CustomerRetentionRepository } from './repositories/customer-retention.repository';
import { InventoryStatusRepository } from './repositories/inventory-status.repository';
import { Order } from '../orders/entities/order.entity';
import { OrderItem } from '../orders/entities/order-item.entity';
import { Payment } from '../payments/entities/payment.entity';
import { Inventory } from '../inventory/entities/inventory.entity';
import { InventoryDetail } from '../inventory/entities/inventory-detail.entity';
import { Customer } from '../customers/entities/customer.entity';
import { Product } from '../products/entities/product.entity';
import { Sale } from '../sales/entities/sale.entity';
import { SaleDetail } from '../sales/entities/sale-detail.entity';
import { SalePayment } from '../sales/entities/sale-payment.entity';

import { DashboardPeriodService } from './services/dashboard-period.service';
import { ComparisonPeriodService } from './services/comparison-period.service';
import { SalesChannelsService } from './services/sales-channels.service';
import { TopProductsService } from './services/top-products.service';
import { SalesAccountingService } from './services/sales-accounting.service';
import { PaymentEligibilityService } from './services/payment-eligibility.service';
import { FinancialAggregationService } from './services/financial-aggregation.service';
import { HistoricalCostCalculatorService } from './services/historical-cost-calculator.service';
import { InventoryStatusService } from './services/inventory-status.service';
import { DashboardOverviewService } from './services/dashboard-overview.service';
import { DATE_PROVIDER, SystemDateProvider } from './providers/date.provider';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Order,
      OrderItem,
      Payment,
      Inventory,
      InventoryDetail,
      Customer,
      Product,
      Sale,
      SaleDetail,
      SalePayment,
    ]),
  ],
  controllers: [DashboardController],
  providers: [
    {
      provide: DATE_PROVIDER,
      useClass: SystemDateProvider,
    },
    DashboardService,
    PeriodService,
    DashboardPeriodService,
    ComparisonPeriodService,
    SalesAccountingService,
    SalesChannelsService,
    TopProductsService,
    PaymentEligibilityService,
    FinancialAggregationService,
    HistoricalCostCalculatorService,
    InventoryStatusService,
    DashboardOverviewService,
    DashboardRepository,
    DashboardSummaryRepository,
    SalesChannelsRepository,
    TopProductsRepository,
    SalesOverTimeRepository,
    CustomerRetentionRepository,
    InventoryStatusRepository,
  ],
  exports: [
    DashboardService,
    DashboardPeriodService,
    ComparisonPeriodService,
    SalesAccountingService,
    SalesChannelsService,
    TopProductsService,
    PaymentEligibilityService,
    FinancialAggregationService,
    HistoricalCostCalculatorService,
    InventoryStatusService,
    DashboardOverviewService,
    DashboardRepository,
    DashboardSummaryRepository,
    SalesChannelsRepository,
    TopProductsRepository,
    SalesOverTimeRepository,
    CustomerRetentionRepository,
    InventoryStatusRepository,
    DATE_PROVIDER,
  ],
})
export class DashboardModule {}
