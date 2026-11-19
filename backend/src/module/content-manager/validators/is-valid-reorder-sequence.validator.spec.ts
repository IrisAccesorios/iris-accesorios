import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ReorderHeroBannersDto } from '../dto/reorder-hero-banners.dto';

describe('ReorderHeroBannersDto & IsValidReorderSequence (*.spec.ts)', () => {
  const id1 = '550e8400-e29b-41d4-a716-446655440001';
  const id2 = '550e8400-e29b-41d4-a716-446655440002';
  const id3 = '550e8400-e29b-41d4-a716-446655440003';

  it('debe aceptar una secuencia continua válida de 2 elementos [1, 2]', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 1 },
        { id: id2, position: 2 },
      ],
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('debe aceptar una secuencia continua válida de 3 elementos desordenada en el payload [3, 1, 2]', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 3 },
        { id: id2, position: 1 },
        { id: id3, position: 2 },
      ],
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('debe aceptar 1 solo elemento en posición 1', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [{ id: id1, position: 1 }],
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('debe rechazar si hay IDs duplicados', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 1 },
        { id: id1, position: 2 },
      ],
    });

    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'items')).toBe(true);
  });

  it('debe rechazar si hay posiciones duplicadas (ej. [1, 1])', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 1 },
        { id: id2, position: 1 },
      ],
    });

    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'items')).toBe(true);
  });

  it('debe rechazar si hay saltos en la secuencia (ej. [1, 3])', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 1 },
        { id: id2, position: 3 },
      ],
    });

    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'items')).toBe(true);
  });

  it('debe rechazar si la secuencia no empieza en 1 (ej. [2, 3])', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 2 },
        { id: id2, position: 3 },
      ],
    });

    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'items')).toBe(true);
  });

  it('debe rechazar si el array está vacío o excede 3 elementos', async () => {
    const emptyDto = plainToInstance(ReorderHeroBannersDto, {
      items: [],
    });
    const emptyErrors = await validate(emptyDto);
    expect(emptyErrors.some((e) => e.property === 'items')).toBe(true);

    const overflowDto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: id1, position: 1 },
        { id: id2, position: 2 },
        { id: id3, position: 3 },
        { id: '550e8400-e29b-41d4-a716-446655440004', position: 4 },
      ],
    });
    const overflowErrors = await validate(overflowDto);
    expect(overflowErrors.some((e) => e.property === 'items')).toBe(true);
  });

  it('debe rechazar si alguno de los IDs no es un UUID válido', async () => {
    const dto = plainToInstance(ReorderHeroBannersDto, {
      items: [
        { id: 'not-a-uuid', position: 1 },
        { id: id2, position: 2 },
      ],
    });

    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
