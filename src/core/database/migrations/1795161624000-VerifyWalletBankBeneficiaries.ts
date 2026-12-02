import { MigrationInterface, QueryRunner } from 'typeorm';

export class VerifyWalletBankBeneficiaries1795161624000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`ALTER TABLE driver_wallet_bank_accounts
      ADD COLUMN verified_at timestamptz,
      DROP CONSTRAINT driver_wallet_bank_accounts_check,
      ADD CONSTRAINT wallet_bank_account_verification_source CHECK (
        (status = 'APPROVED' AND verified_at IS NOT NULL AND reviewed_by IS NULL AND reviewed_at IS NULL)
        OR (verified_at IS NULL AND (
          (status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL)
          OR (status <> 'PENDING' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
        ))
      )`);
  }

  async down(runner: QueryRunner) {
    await runner.query(`ALTER TABLE driver_wallet_bank_accounts
      DROP CONSTRAINT wallet_bank_account_verification_source,
      ALTER COLUMN status SET DEFAULT 'PENDING'`);
    await runner.query(
      "UPDATE driver_wallet_bank_accounts SET status = 'PENDING' WHERE verified_at IS NOT NULL",
    );
    await runner.query(`ALTER TABLE driver_wallet_bank_accounts DROP COLUMN verified_at,
      ADD CONSTRAINT driver_wallet_bank_accounts_check CHECK (
        (status = 'PENDING' AND reviewed_by IS NULL AND reviewed_at IS NULL)
        OR (status <> 'PENDING' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
      )`);
  }
}
