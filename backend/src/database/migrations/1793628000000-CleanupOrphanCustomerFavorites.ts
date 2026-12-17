import { MigrationInterface, QueryRunner } from 'typeorm';

export class CleanupOrphanCustomerFavorites1793628000000 implements MigrationInterface {
  name = 'CleanupOrphanCustomerFavorites1793628000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Nunca eliminar favoritos históricos de forma automática.
    // Los soft-deleted NO son huérfanos: su cliente sigue existiendo.
    const orphanRows: Array<{ orphan_count: string }> =
      await queryRunner.query(`
      SELECT COUNT(*)::text AS orphan_count
      FROM "customer_favorites" f
      LEFT JOIN "customers" c ON c."id" = f."customer_id"
      WHERE c."id" IS NULL
    `);
    if (Number(orphanRows[0]?.orphan_count ?? 0) > 0) {
      throw new Error(
        'Hay favoritos con customer_id sin cliente físico. Para proteger datos ' +
          'no se eliminan automáticamente; concilie los registros antes de aplicar la FK.',
      );
    }

    // 03. Asegurar la restricción de clave foránea con ON DELETE CASCADE
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint 
          WHERE conname = 'FK_customer_favorites_customer'
        ) AND NOT EXISTS (
          SELECT 1 FROM pg_constraint 
          WHERE conname = 'fk_customer_favorite_customer'
        ) THEN
          ALTER TABLE "customer_favorites" 
          ADD CONSTRAINT "FK_customer_favorites_customer" 
          FOREIGN KEY ("customer_id") 
          REFERENCES "customers"("id") 
          ON DELETE CASCADE;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // No se purgan registros: no hay datos que revertir.
  }
}
