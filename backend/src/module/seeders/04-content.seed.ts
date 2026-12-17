import { DataSource } from 'typeorm';

/**
 * Registros mínimos requeridos para abrir los editores administrativos del CMS.
 *
 * - Solo inserta registros faltantes (ON CONFLICT DO NOTHING).
 * - No modifica borradores editados ni contenido publicado.
 * - No publica documentos legales ni la página Sobre Nosotros.
 * - Todas las operaciones se confirman o revierten juntas.
 */
export async function seedInitialContent(
  dataSource: DataSource,
): Promise<void> {
  await dataSource.transaction(async (manager) => {
    await manager.query(`
      INSERT INTO public.content_about_us_page (singleton_key, status)
      VALUES (1, 'DRAFT')
      ON CONFLICT (singleton_key) DO NOTHING;
    `);

    const pages: Array<{ id: string }> = await manager.query(`
      SELECT id FROM public.content_about_us_page
      WHERE singleton_key = 1
      LIMIT 1;
    `);

    const pageId = pages[0]?.id;
    if (!pageId) {
      throw new Error('No se pudo obtener la página singleton Sobre Nosotros');
    }

    for (const type of ['HISTORY', 'MISSION', 'VISION']) {
      await manager.query(
        `
          INSERT INTO public.content_about_us_block (page_id, type, draft_text)
          VALUES ($1, $2, NULL)
          ON CONFLICT (page_id, type) DO NOTHING;
        `,
        [pageId, type],
      );
    }

    // Estructura válida para el editor. No representa una política aprobada.
    const legalDrafts = [
      { type: 'TERMS', title: 'Términos y condiciones' },
      { type: 'PRIVACY', title: 'Política de privacidad' },
    ] as const;

    for (const document of legalDrafts) {
      const draftContent = {
        title: document.title,
        sections: [
          {
            heading: 'Borrador pendiente de revisión',
            order: 1,
            blocks: [
              {
                type: 'PARAGRAPH',
                text: 'Contenido pendiente de elaboración y aprobación. No publicar este borrador.',
              },
            ],
          },
        ],
      };

      await manager.query(
        `
          INSERT INTO public.content_legal_document
            (type, draft_content, status, published_content, published_at)
          VALUES ($1, $2::jsonb, 'DRAFT', NULL, NULL)
          ON CONFLICT (type) DO NOTHING;
        `,
        [document.type, JSON.stringify(draftContent)],
      );
    }

    await manager.query(`
      INSERT INTO public.content_footer_config (singleton_key)
      VALUES (1)
      ON CONFLICT (singleton_key) DO NOTHING;
    `);
  });

  console.log(
    '✅ Contenido inicial del CMS verificado sin sobrescribir borradores.',
  );
}
