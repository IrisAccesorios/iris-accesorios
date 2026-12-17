import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemovePriceFromPosServices1790874000015 implements MigrationInterface {
  name = 'RemovePriceFromPosServices1790874000015';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Conservación de datos: si hay precios registrados, cancelar sin borrarlos.
    if (await queryRunner.hasColumn('pos_services', 'price')) {
      const rows: Array<{ populated: string }> = await queryRunner.query(`
        SELECT COUNT(*)::text AS populated FROM "pos_services" WHERE "price" IS NOT NULL
      `);
      if (Number(rows[0]?.populated ?? 0) > 0) {
        throw new Error(
          'pos_services.price contiene precios existentes. No se elimina la columna: ' +
            'haga antes una migración de conservación/traspaso auditada.',
        );
      }
      await queryRunner.query(`ALTER TABLE "pos_services" DROP COLUMN "price"`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "pos_services" ADD COLUMN IF NOT EXISTS "price" numeric(10,2);
    `);
  }
}
