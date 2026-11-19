// src/module/customers/customers.module.ts
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Customer } from './entities/customer.entity';
import { CustomerAddress } from './entities/customer-address.entity';
import { EcommerceAuthSession } from './entities/ecommerce-auth-session.entity';
import { CustomerPasswordResetChallenge } from './entities/customer-password-reset-challenge.entity';
import { CustomerPasswordResetService } from './password-reset/customer-password-reset.service';
import { PasswordResetCryptoService } from './password-reset/password-reset-crypto.service';
import { PasswordResetMailService } from './password-reset/password-reset-mail.service';
import { PasswordResetLimiterService } from './password-reset/password-reset-limiter.service';
import { CustomerFavorite } from './entities/customer-favorite.entity';
import { Product } from '../products/entities/product.entity';

import { CustomersService } from './customers.service';
import { CustomerFavoritesService } from './customer-favorites.service';
import { LocationsModule } from '../locations/locations.module';
import { CustomerJwtStrategy } from './strategies/customer-jwt.strategy';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { OrdersModule } from '../orders/orders.module';
import { EcommerceAuthController } from './controllers/ecommerce-auth.controller';
import { CustomersController } from './controllers/customers.controller';
import { CustomersAdminController } from './controllers/customers-admin.controller';
import { CustomerFavoritesController } from './controllers/customer-favorites.controller';

import { User } from '../users/entities/user.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { CustomerEventsPublisherService } from './services/customer-events-publisher.service';
import { CustomerRegisteredNotificationListener } from './listeners/customer-registered-notification.listener';
import { InventoryModule } from '../inventory/inventory.module';
import { FavoritesAvailabilityCacheService } from './services/favorites-availability-cache.service';
import { FavoritesInventoryEventListener } from './listeners/favorites-inventory-event.listener';
import { LegalModule } from '../legal/legal.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Customer,
      CustomerAddress,
      EcommerceAuthSession,
      CustomerPasswordResetChallenge,
      CustomerFavorite,
      Product,
      User,
    ]),
    LocationsModule,
    AuthModule,
    UsersModule,
    NotificationsModule,
    LegalModule,
    forwardRef(() => OrdersModule),
    forwardRef(() => InventoryModule),
  ],
  controllers: [
    EcommerceAuthController,
    CustomersController,
    CustomersAdminController,
    CustomerFavoritesController,
  ],
  providers: [
    CustomersService,
    CustomerPasswordResetService,
    PasswordResetCryptoService,
    PasswordResetMailService,
    PasswordResetLimiterService,
    CustomerFavoritesService,
    FavoritesAvailabilityCacheService,
    FavoritesInventoryEventListener,
    CustomerJwtStrategy,
    CustomerEventsPublisherService,
    CustomerRegisteredNotificationListener,
  ],
  exports: [
    TypeOrmModule,
    CustomersService,
    CustomerFavoritesService,
    FavoritesAvailabilityCacheService,
    FavoritesInventoryEventListener,
    CustomerJwtStrategy,
    CustomerEventsPublisherService,
    CustomerRegisteredNotificationListener,
  ],
})
export class CustomersModule {}
