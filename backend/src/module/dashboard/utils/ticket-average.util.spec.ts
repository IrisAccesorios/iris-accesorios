import Decimal from 'decimal.js';
import { calculateTicketAverage } from './ticket-average.util';

describe('calculateTicketAverage (Ticket Promedio US-51)', () => {
  describe('1. Lógica de Cálculo y Precisión Decimal', () => {
    it('debe calcular ticketAverage = totalRevenue / salesCount con escala fija a 2 decimales', () => {
      const result = calculateTicketAverage(
        { revenue: '500.00', salesCount: 10 },
        { revenue: '400.00', salesCount: 10 },
      );

      // 500 / 10 = "50.00"
      expect(result.currentValue).toBe('50.00');
      // 400 / 10 = "40.00"
      expect(result.previousValue).toBe('40.00');
      expect(result.absoluteChange).toBe(10);
      expect(result.changePercentage).toBe(25);
      expect(result.formattedChange).toBe('+25.00%');
      expect(result.trend).toBe('UP');
      expect(result.isAvailable).toBe(true);
      expect(result.reason).toBeNull();
    });

    it('debe redondear uniformemente con ROUND_HALF_UP (ej. 100 / 3 = "33.33")', () => {
      const result = calculateTicketAverage({
        revenue: '100.00',
        salesCount: 3,
      });

      expect(result.currentValue).toBe('33.33');
      expect(result.isAvailable).toBe(true);
      expect(result.reason).toBeNull();
    });

    it('debe aceptar números nativos, strings y Decimals sin perder precisión', () => {
      const result = calculateTicketAverage({
        revenue: new Decimal('1250.75'),
        salesCount: 25,
      });

      // 1250.75 / 25 = 50.03
      expect(result.currentValue).toBe('50.03');
      expect(typeof result.currentValue).toBe('string');
    });
  });

  describe('2. Manejo de Denominador Cero (salesCount === 0)', () => {
    it('debe retornar estrictamente null y reason: "NO_COMPLETED_SALES" cuando salesCount es 0', () => {
      const result = calculateTicketAverage(
        { revenue: '0.00', salesCount: 0 },
        { revenue: '800.00', salesCount: 20 }, // Período previo sí tuvo ventas
      );

      // Verificación de protección contra división por cero
      expect(result.currentValue).toBeNull();
      expect(result.reason).toBe('NO_COMPLETED_SALES');
      expect(result.isAvailable).toBe(false);
      expect(result.changePercentage).toBeNull();
      expect(result.formattedChange).toBe('N_A');
      expect(result.trend).toBe('DOWN');
      // previousValue debe calcularse fielmente si existieron ventas previas (800 / 20 = 40.00)
      expect(result.previousValue).toBe('40.00');
    });

    it('debe retornar null en ambos períodos si ambos carecen de ventas', () => {
      const result = calculateTicketAverage(
        { revenue: 0, salesCount: 0 },
        { revenue: 0, salesCount: 0 },
      );

      expect(result.currentValue).toBeNull();
      expect(result.previousValue).toBeNull();
      expect(result.reason).toBe('NO_COMPLETED_SALES');
      expect(result.isAvailable).toBe(false);
      expect(result.changePercentage).toBeNull();
      expect(result.trend).toBe('N_A');
    });

    it('debe manejar salesCount negativo o nulo como denominador cero sin arrojar excepciones', () => {
      const result = calculateTicketAverage({
        revenue: '100.00',
        salesCount: -5,
      });

      expect(result.currentValue).toBeNull();
      expect(result.reason).toBe('NO_COMPLETED_SALES');
      expect(result.isAvailable).toBe(false);
    });
  });

  describe('3. Variación Porcentual y Tendencias', () => {
    it('debe marcar tendencia DOWN y porcentaje negativo cuando el ticket promedio disminuye', () => {
      const result = calculateTicketAverage(
        { revenue: '300.00', salesCount: 10 }, // 30.00
        { revenue: '500.00', salesCount: 10 }, // 50.00
      );

      expect(result.currentValue).toBe('30.00');
      expect(result.previousValue).toBe('50.00');
      expect(result.absoluteChange).toBe(-20);
      expect(result.changePercentage).toBe(-40);
      expect(result.formattedChange).toBe('-40.00%');
      expect(result.trend).toBe('DOWN');
    });

    it('debe marcar tendencia FLAT cuando el ticket promedio se mantiene idéntico', () => {
      const result = calculateTicketAverage(
        { revenue: '450.00', salesCount: 10 }, // 45.00
        { revenue: '450.00', salesCount: 10 }, // 45.00
      );

      expect(result.currentValue).toBe('45.00');
      expect(result.previousValue).toBe('45.00');
      expect(result.absoluteChange).toBe(0);
      expect(result.changePercentage).toBe(0);
      expect(result.formattedChange).toBe('0.00%');
      expect(result.trend).toBe('FLAT');
    });

    it('debe manejar ausencia de período previo (previous = null) retornando N_A', () => {
      const result = calculateTicketAverage(
        { revenue: '750.00', salesCount: 15 },
        null,
      );

      expect(result.currentValue).toBe('50.00');
      expect(result.previousValue).toBeNull();
      expect(result.changePercentage).toBeNull();
      expect(result.trend).toBe('N_A');
      expect(result.formattedChange).toBe('N_A');
      expect(result.isAvailable).toBe(true);
      expect(result.reason).toBeNull();
    });
  });
});
