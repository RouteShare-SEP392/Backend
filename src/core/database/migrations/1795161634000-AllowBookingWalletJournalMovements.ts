import { MigrationInterface, QueryRunner } from 'typeorm';

const legacyReference = `
  (booking_id IS NULL AND topup_id IS NULL) OR
  (booking_id IS NOT NULL AND available_delta_vnd < 0 AND held_delta_vnd = 0)
`;

export class AllowBookingWalletJournalMovements1795161634000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE driver_wallet_journal
        DROP CONSTRAINT wallet_journal_fee_reference,
        ADD CONSTRAINT wallet_journal_fee_reference CHECK (
          CASE
            WHEN split_part(operation_id, ':', 1) IN (
              'booking-hold', 'booking-release', 'booking-wallet-charge', 'booking-wallet-credit'
            ) THEN
              booking_id IS NOT NULL AND topup_id IS NULL
              AND operation_id = split_part(operation_id, ':', 1) || ':' || booking_id::text
              AND CASE split_part(operation_id, ':', 1)
                WHEN 'booking-hold' THEN available_delta_vnd < 0 AND held_delta_vnd > 0
                  AND available_delta_vnd::numeric + held_delta_vnd = 0
                WHEN 'booking-release' THEN available_delta_vnd > 0 AND held_delta_vnd < 0
                  AND available_delta_vnd::numeric + held_delta_vnd = 0
                WHEN 'booking-wallet-charge' THEN available_delta_vnd >= 0 AND held_delta_vnd < 0
                  AND available_delta_vnd::numeric + held_delta_vnd < 0
                WHEN 'booking-wallet-credit' THEN available_delta_vnd > 0 AND held_delta_vnd = 0
                ELSE FALSE
              END
            ELSE (${legacyReference})
          END
        );
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    // PostgreSQL refuses this ALTER if any existing movement fails the legacy rule.
    await runner.query(`
      ALTER TABLE driver_wallet_journal
        DROP CONSTRAINT wallet_journal_fee_reference,
        ADD CONSTRAINT wallet_journal_fee_reference CHECK (${legacyReference});
    `);
  }
}
