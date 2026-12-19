import { DataSource } from 'typeorm';
import { seedInitialContent } from './04-content.seed';

describe('seedInitialContent', () => {
  const pageId = '123e4567-e89b-12d3-a456-426614174000';

  function createDataSourceMock() {
    const query = jest.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes('SELECT id FROM public.content_about_us_page')) {
        return [{ id: pageId }];
      }
      return [];
    });
    const transaction = jest.fn(
      async (handler: (manager: { query: typeof query }) => Promise<void>) => {
        await handler({ query });
      },
    );

    return {
      dataSource: { transaction } as unknown as DataSource,
      query,
      transaction,
    };
  }

  it('inicializa página y tres bloques, documentos legales en borrador y footer', async () => {
    const { dataSource, query, transaction } = createDataSourceMock();
    await seedInitialContent(dataSource);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(8);

    const sql = query.mock.calls.map(([statement]) => statement);
    expect(sql[0]).toContain('INSERT INTO public.content_about_us_page');
    expect(sql[1]).toContain('SELECT id FROM public.content_about_us_page');
    expect(sql[7]).toContain('INSERT INTO public.content_footer_config');

    const blockCalls = query.mock.calls.filter(([statement]) =>
      statement.includes('INSERT INTO public.content_about_us_block'),
    );
    expect(blockCalls.map(([, params]) => params?.[1])).toEqual([
      'HISTORY',
      'MISSION',
      'VISION',
    ]);
    expect(blockCalls.every(([, params]) => params?.[0] === pageId)).toBe(true);

    const legalCalls = query.mock.calls.filter(([statement]) =>
      statement.includes('INSERT INTO public.content_legal_document'),
    );
    expect(legalCalls.map(([, params]) => params?.[0])).toEqual([
      'TERMS',
      'PRIVACY',
    ]);
    for (const [statement, params] of legalCalls) {
      expect(statement).toContain("'DRAFT', NULL, NULL");
      const content = JSON.parse(params?.[1] as string);
      expect(content.sections).toHaveLength(1);
      expect(content.sections[0].order).toBe(1);
      expect(content.sections[0].blocks[0].type).toBe('PARAGRAPH');
    }
  });

  it('puede repetirse sin sobrescribir contenido existente', async () => {
    const { dataSource, query, transaction } = createDataSourceMock();
    await seedInitialContent(dataSource);
    await seedInitialContent(dataSource);

    expect(transaction).toHaveBeenCalledTimes(2);
    for (const [sql] of query.mock.calls) {
      if (/^\s*INSERT\b/i.test(sql)) {
        expect(sql).toContain('ON CONFLICT');
        expect(sql).toContain('DO NOTHING');
      }
      expect(sql).not.toMatch(/\bUPDATE\b|\bDELETE\b/i);
    }
  });

  it('revierte la operación si no existe la página singleton', async () => {
    const query = jest.fn(async () => []);
    const transaction = jest.fn(
      async (handler: (manager: { query: typeof query }) => Promise<void>) => {
        await handler({ query });
      },
    );
    const dataSource = { transaction } as unknown as DataSource;

    await expect(seedInitialContent(dataSource)).rejects.toThrow(
      'No se pudo obtener la página singleton Sobre Nosotros',
    );
  });
});
