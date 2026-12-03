import type { MigrationInterface, QueryRunner } from "typeorm";

export class AddBookingReceiptDocuments1795161628000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE booking_receipt_documents (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        version text NOT NULL,
        snapshot jsonb NOT NULL,
        state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'READY', 'FAILED')),
        attempts integer NOT NULL DEFAULT 0,
        next_check_at timestamptz NOT NULL DEFAULT now(),
        lease_id uuid,
        UNIQUE (booking_id, version)
      );
      CREATE INDEX booking_receipt_documents_due ON booking_receipt_documents (next_check_at, id)
        WHERE state = 'PENDING';
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query("DROP TABLE booking_receipt_documents");
  }
}
