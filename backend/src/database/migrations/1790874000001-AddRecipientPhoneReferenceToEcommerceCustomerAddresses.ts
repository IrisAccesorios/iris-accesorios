import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRecipientPhoneReferenceToEcommerceCustomerAddresses1790874000001 implements MigrationInterface {
  name = 'AddRecipientPhoneReferenceToEcommerceCustomerAddresses1790874000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "ecommerce_customer_addresses"
      ADD COLUMN IF NOT EXISTS "recipient_name" character varying(150),
      ADD COLUMN IF NOT EXISTS "phone" character varying(20),
      ADD COLUMN IF NOT EXISTS "reference" text;
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No eliminar columnas que ya forman parte de InitialSchema.
  }
}
