import { MigrationInterface, QueryRunner } from "typeorm";

export class AddDirectBankTransfers1795161610000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE driver_receiving_accounts (
        driver_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        bank_bin varchar(6) NOT NULL,
        account_number varchar(32) NOT NULL,
        account_holder varchar(80) NOT NULL,
        enabled boolean NOT NULL
      );
      CREATE TABLE booking_transfer_destinations (
        booking_id uuid PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
        bank_bin varchar(6) NOT NULL,
        account_number varchar(32) NOT NULL,
        account_holder varchar(80) NOT NULL,
        reference varchar(20) NOT NULL UNIQUE
      );
      ALTER TABLE bookings ADD COLUMN receipt_method varchar(16)
        CHECK (receipt_method IN ('CASH','BANK_TRANSFER'));
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE bookings DROP COLUMN receipt_method;
      DROP TABLE booking_transfer_destinations;
      DROP TABLE driver_receiving_accounts;
    `);
  }
}
