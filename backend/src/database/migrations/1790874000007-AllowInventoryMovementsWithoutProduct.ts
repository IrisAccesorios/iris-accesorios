import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Una compra crea inventario antes de que este se publique como producto.
 * En ese momento el movimiento tiene inventory_detail_id, pero product_id
 * todavía no existe y debe aceptar NULL, como declara la entidad actual.
 */
export class AllowInventoryMovementsWithoutProduct1790874000007 implements MigrationInterface {
  name = 'AllowInventoryMovementsWithoutProduct1790874000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
      ALTER COLUMN "product_id" DROP NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
      ALTER COLUMN "product_id" SET NOT NULL
    `);
  }
}
