import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config'; // Importa ConfigService
import { TypeOrmModule } from '@nestjs/typeorm'; // Importa TypeOrmModule
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { UsersModule } from '../src/module/users/users.module';
import { ProductsModule } from '../src/module/products/products.module';
import { CartModule } from '../src/module/cart/cart.module';
import { AuthModule } from '../src/module/auth/auth.module';
import { CategoriesModule } from '../src/module/categories/categories.module';
import { RolesModule } from '../src/module/roles/roles.module';
import { PermissionsModule } from '../src/module/permissions/permissions.module';
import { validate } from './env.validation';
import { SuppliersModule } from '../src/module/suppliers/suppliers.module';
import { InventoryModule } from '../src/module/inventory/inventory.module';
import { PurchasesModule } from '../src/module/purchases/purchases.module';
import { BranchesModule } from '../src/module/branches/branches.module';
import { OrdersModule } from '../src/module/orders/orders.module';
import { PaymentsModule } from '../src/module/payments/payments.module';
import { LocationsModule } from '../src/module/locations/locations.module';
import { CustomersModule } from '../src/module/customers/customers.module';
import { NotificationsModule } from './module/notifications/notifications.module';

import { ContentManagerModule } from './module/content-manager/content-manager.module';
import { ServicesModule } from './module/services/services.module';
import { SalesModule } from './module/sales/sales.module';

import { DashboardModule } from './module/dashboard/dashboard.module';
import { LegalModule } from './module/legal/legal.module';
import { StorageModule } from './module/storage/storage.module';

@Module({
  imports: [
    // Configuración de Variables de Entorno
    ConfigModule.forRoot({
      isGlobal: true,
      validate,
    }),

    // Configuración de Conexión a PostgreSQL (T-03)
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST'),
        port: config.get<number>('DB_PORT', 5432),
        username: config.get<string>('DB_USERNAME'),
        password: config.get<string>('DB_PASSWORD'),
        database: config.get<string>('DB_NAME'),
        ssl: config.get<string>('DB_SSL') === 'true',

        autoLoadEntities: true, // Carga automáticamente las entidades de tus módulos
        synchronize: false, // Sincroniza las tablas con tus entidades (solo para desarrollo)
      }),
    }),

    // Servicio global de archivos: Neon S3 (productos, facturas, CMS).
    StorageModule,

    // Tus Módulos
    UsersModule,
    ProductsModule,
    CartModule,
    AuthModule,
    CategoriesModule,
    RolesModule,
    PermissionsModule,
    SuppliersModule,
    InventoryModule,
    PurchasesModule,
    BranchesModule,
    OrdersModule,
    PaymentsModule,
    LocationsModule,
    CustomersModule,
    NotificationsModule,

    ContentManagerModule,
    ServicesModule,
    SalesModule,

    DashboardModule,
    LegalModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
