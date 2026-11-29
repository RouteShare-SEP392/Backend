import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAdminSettingChanges1795161611000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE admin_setting_changes (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
        setting_key varchar(100) NOT NULL,
        previous_value text,
        next_value text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT statement_timestamp()
      )
    `);
    await queryRunner.query(
      'CREATE INDEX admin_setting_changes_recent ON admin_setting_changes (created_at DESC, id DESC)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE admin_setting_changes');
  }
}
