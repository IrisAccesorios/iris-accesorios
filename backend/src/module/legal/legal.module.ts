import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ContentLegalDocument } from '../content-manager/entities/content-legal-document.entity';
import { CustomerLegalAcceptance } from './entities/customer-legal-acceptance.entity';
import { OrderLegalAcceptance } from './entities/order-legal-acceptance.entity';
import { LegalAcceptanceService } from './services/legal-acceptance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContentLegalDocument,
      CustomerLegalAcceptance,
      OrderLegalAcceptance,
    ]),
  ],
  providers: [LegalAcceptanceService],
  exports: [LegalAcceptanceService, TypeOrmModule],
})
export class LegalModule {}
