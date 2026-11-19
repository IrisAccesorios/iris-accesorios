import { IsValidServiceReorderSequenceConstraint } from './is-valid-service-reorder-sequence.validator';

describe('IsValidServiceReorderSequenceConstraint', () => {
  let validator: IsValidServiceReorderSequenceConstraint;

  beforeEach(() => {
    validator = new IsValidServiceReorderSequenceConstraint();
  });

  it('debe aceptar secuencias válidas continuas 1..N (ej: 1 a 3)', () => {
    const items = [
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 1 },
      { id: '550e8400-e29b-41d4-a716-446655440002', position: 2 },
      { id: '550e8400-e29b-41d4-a716-446655440003', position: 3 },
    ];
    expect(validator.validate(items, {} as any)).toBe(true);
  });

  it('debe aceptar secuencia válida continua hasta 6 items', () => {
    const items = Array.from({ length: 6 }, (_, i) => ({
      id: `550e8400-e29b-41d4-a716-44665544000${i + 1}`,
      position: i + 1,
    }));
    expect(validator.validate(items, {} as any)).toBe(true);
  });

  it('debe rechazar si excede el límite máximo de 6 items', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({
      id: `550e8400-e29b-41d4-a716-44665544000${i + 1}`,
      position: i + 1,
    }));
    expect(validator.validate(items, {} as any)).toBe(false);
  });

  it('debe rechazar si hay IDs duplicados', () => {
    const items = [
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 1 },
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 2 },
    ];
    expect(validator.validate(items, {} as any)).toBe(false);
  });

  it('debe rechazar si las posiciones tienen huecos (ej: [1, 3])', () => {
    const items = [
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 1 },
      { id: '550e8400-e29b-41d4-a716-446655440002', position: 3 },
    ];
    expect(validator.validate(items, {} as any)).toBe(false);
  });

  it('debe rechazar si la secuencia no comienza en 1 (ej: [2, 3])', () => {
    const items = [
      { id: '550e8400-e29b-41d4-a716-446655440001', position: 2 },
      { id: '550e8400-e29b-41d4-a716-446655440002', position: 3 },
    ];
    expect(validator.validate(items, {} as any)).toBe(false);
  });

  it('debe rechazar si no es un array o está vacío', () => {
    expect(validator.validate([], {} as any)).toBe(false);
    expect(validator.validate(null, {} as any)).toBe(false);
    expect(validator.validate('not an array', {} as any)).toBe(false);
  });
});
