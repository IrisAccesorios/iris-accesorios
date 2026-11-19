import { SalesChannelsService } from './sales-channels.service';
import {
  SalesChannelsRepository,
  ConsolidatedSalesChannelsResult,
} from '../repositories/sales-channels.repository';
import { SalesChannelType } from '../interfaces/sales-fact.interface';
import { SalesChannelsPeriodDto } from '../dto/sales-channels-response.dto';

describe('SalesChannelsService - Transformación de Métricas, Participación y Cobertura', () => {
  let service: SalesChannelsService;
  let mockRepository: Partial<SalesChannelsRepository>;

  const defaultPeriodDto: SalesChannelsPeriodDto = {
    startDate: '2026-10-01T00:00:00.000Z',
    endDate: '2026-10-31T23:59:59.999Z',
    timezone: 'America/El_Salvador',
    branchId: null,
  };

  beforeEach(() => {
    mockRepository = {
      getSalesChannelsConsolidated: jest.fn(),
    };
    service = new SalesChannelsService(
      mockRepository as SalesChannelsRepository,
    );
  });

  describe('1. Cálculo de Participación (Share) y Cobertura (CoverageRatio)', () => {
    it('debe calcular con precisión los porcentajes de participación y el ratio de cobertura de datos identificados', () => {
      const mockConsolidated: ConsolidatedSalesChannelsResult = {
        online: {
          channel: SalesChannelType.ONLINE,
          salesCount: 160,
          grossRevenue: '16200.00',
          refunds: '200.00',
          netRevenue: '16000.00',
          refundsCount: 2,
          productRevenue: '15000.00',
          serviceRevenue: '1000.00',
          physicalUnitsCount: 400,
          serviceUnitsCount: 30,
          percentageOfTotal: 80.0,
        },
        pos: {
          channel: SalesChannelType.PHYSICAL,
          salesCount: 30,
          grossRevenue: '3100.00',
          refunds: '100.00',
          netRevenue: '3000.00',
          refundsCount: 1,
          productRevenue: '2500.00',
          serviceRevenue: '500.00',
          physicalUnitsCount: 75,
          serviceUnitsCount: 10,
          percentageOfTotal: 15.0,
        },
        unknown: {
          channel: SalesChannelType.UNKNOWN,
          salesCount: 10,
          grossRevenue: '1000.00',
          refunds: '0.00',
          netRevenue: '1000.00',
          refundsCount: 0,
          productRevenue: '1000.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 25,
          serviceUnitsCount: 0,
          percentageOfTotal: 5.0,
        },
        totalNetRevenue: '20000.00',
        totalGrossRevenue: '20300.00',
        totalRefunds: '300.00',
        totalTransactionsCount: 200,
        baseCurrency: 'USD',
        isPeriodEmpty: false,
        isReconciled: true,
      };

      const result = service.transformToResponseDto(
        mockConsolidated,
        defaultPeriodDto,
      );

      // Verificación de resumen global
      expect(result.summary.totalRevenue).toBe('20000.00');
      expect(result.summary.totalRevenueNumber).toBe(20000.0);
      expect(result.summary.totalGrossRevenue).toBe('20300.00');
      expect(result.summary.totalRefunds).toBe('300.00');
      expect(result.summary.totalSalesCount).toBe(200);
      expect(result.summary.totalRefundsCount).toBe(3);

      // Verificación de cobertura de datos identificados: (160 ONLINE + 30 PHYSICAL) / 200 TOTAL = 95.00%
      expect(result.identifiedSalesCount).toBe(190);
      expect(result.unidentifiedSalesCount).toBe(10);
      expect(result.identifiedRevenue).toBe('19000.00');
      expect(result.unidentifiedRevenue).toBe('1000.00');
      expect(result.coverageRatio).toBe(95.0);
      expect(result.coverageRatioFormatted).toBe('95.00%');

      // Verificación de estructura del arreglo channels[]
      expect(result.channels).toHaveLength(3);
      const [posItem, onlineItem, unknownItem] = result.channels;

      expect(posItem.channel).toBe(SalesChannelType.PHYSICAL);
      expect(posItem.revenue).toBe('3000.00');
      expect(posItem.share).toBe(15.0);
      expect(posItem.shareFormatted).toBe('15.00%');
      expect(posItem.serviceRevenue).toBe('500.00');

      expect(onlineItem.channel).toBe(SalesChannelType.ONLINE);
      expect(onlineItem.revenue).toBe('16000.00');
      expect(onlineItem.share).toBe(80.0);
      expect(onlineItem.shareFormatted).toBe('80.00%');

      expect(unknownItem.channel).toBe(SalesChannelType.UNKNOWN);
      expect(unknownItem.revenue).toBe('1000.00');
      expect(unknownItem.share).toBe(5.0);
      expect(unknownItem.shareFormatted).toBe('5.00%');

      expect(result.isPeriodEmpty).toBe(false);
      expect(result.isReconciled).toBe(true);
    });
  });

  describe('2. Control de Denominador Cero y Períodos Vacíos', () => {
    it('debe devolver share: 0, cobertura null y montos "0.00" cuando no existen ventas en el período', () => {
      const emptyConsolidated: ConsolidatedSalesChannelsResult = {
        online: {
          channel: SalesChannelType.ONLINE,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        pos: {
          channel: SalesChannelType.PHYSICAL,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        unknown: {
          channel: SalesChannelType.UNKNOWN,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        totalNetRevenue: '0.00',
        totalGrossRevenue: '0.00',
        totalRefunds: '0.00',
        totalTransactionsCount: 0,
        baseCurrency: 'USD',
        isPeriodEmpty: true,
        isReconciled: true,
      };

      const result = service.transformToResponseDto(
        emptyConsolidated,
        defaultPeriodDto,
      );

      expect(result.isPeriodEmpty).toBe(true);
      expect(result.summary.totalRevenue).toBe('0.00');
      expect(result.summary.totalSalesCount).toBe(0);
      expect(result.coverageRatio).toBeNull();
      expect(result.coverageRatioFormatted).toBe('0.00%');

      for (const ch of result.channels) {
        expect(ch.revenue).toBe('0.00');
        expect(ch.salesCount).toBe(0);
        expect(ch.share).toBe(0);
        expect(ch.shareFormatted).toBe('0.00%');
      }
    });

    it('debe manejar períodos que solo contienen registros UNKNOWN sin dividir por cero', () => {
      const onlyUnknownConsolidated: ConsolidatedSalesChannelsResult = {
        online: {
          channel: SalesChannelType.ONLINE,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        pos: {
          channel: SalesChannelType.PHYSICAL,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        unknown: {
          channel: SalesChannelType.UNKNOWN,
          salesCount: 5,
          grossRevenue: '850.00',
          refunds: '0.00',
          netRevenue: '850.00',
          refundsCount: 0,
          productRevenue: '850.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 12,
          serviceUnitsCount: 0,
          percentageOfTotal: 100.0,
        },
        totalNetRevenue: '850.00',
        totalGrossRevenue: '850.00',
        totalRefunds: '0.00',
        totalTransactionsCount: 5,
        baseCurrency: 'USD',
        isPeriodEmpty: false,
        isReconciled: true,
      };

      const result = service.transformToResponseDto(
        onlyUnknownConsolidated,
        defaultPeriodDto,
      );

      // Cobertura identificada es 0.0% porque no hubo ni PHYSICAL ni ONLINE
      expect(result.coverageRatio).toBe(0.0);
      expect(result.coverageRatioFormatted).toBe('0.00%');
      expect(result.identifiedSalesCount).toBe(0);
      expect(result.unidentifiedSalesCount).toBe(5);

      const [posItem, onlineItem, unknownItem] = result.channels;
      expect(posItem.share).toBe(0);
      expect(onlineItem.share).toBe(0);
      expect(unknownItem.share).toBe(100.0);
      expect(unknownItem.shareFormatted).toBe('100.00%');
    });
  });

  describe('3. Conversión al DTO Abreviado SalesChannelsDto', () => {
    it('debe transformar la respuesta completa en el objeto salesChannels esperado por el resumen general', () => {
      const mockConsolidated: ConsolidatedSalesChannelsResult = {
        online: {
          channel: SalesChannelType.ONLINE,
          salesCount: 50,
          grossRevenue: '5000.00',
          refunds: '0.00',
          netRevenue: '5000.00',
          refundsCount: 0,
          productRevenue: '5000.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 100,
          serviceUnitsCount: 0,
          percentageOfTotal: 100.0,
        },
        pos: {
          channel: SalesChannelType.PHYSICAL,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        unknown: {
          channel: SalesChannelType.UNKNOWN,
          salesCount: 0,
          grossRevenue: '0.00',
          refunds: '0.00',
          netRevenue: '0.00',
          refundsCount: 0,
          productRevenue: '0.00',
          serviceRevenue: '0.00',
          physicalUnitsCount: 0,
          serviceUnitsCount: 0,
          percentageOfTotal: 0.0,
        },
        totalNetRevenue: '5000.00',
        totalGrossRevenue: '5000.00',
        totalRefunds: '0.00',
        totalTransactionsCount: 50,
        baseCurrency: 'USD',
        isPeriodEmpty: false,
        isReconciled: true,
      };

      const responseDto = service.transformToResponseDto(
        mockConsolidated,
        defaultPeriodDto,
      );
      const abbreviatedDto = service.toSalesChannelsDto(responseDto);

      expect(abbreviatedDto.online.revenue).toBe(5000.0);
      expect(abbreviatedDto.online.salesCount).toBe(50);
      expect(abbreviatedDto.online.percentageOfTotal).toBe(100.0);

      expect(abbreviatedDto.pos.revenue).toBe(0.0);
      expect(abbreviatedDto.pos.salesCount).toBe(0);
      expect(abbreviatedDto.pos.percentageOfTotal).toBe(0.0);

      expect(abbreviatedDto.unknown.revenue).toBe(0.0);
      expect(abbreviatedDto.unknown.salesCount).toBe(0);
      expect(abbreviatedDto.unknown.percentageOfTotal).toBe(0.0);
    });
  });
});
