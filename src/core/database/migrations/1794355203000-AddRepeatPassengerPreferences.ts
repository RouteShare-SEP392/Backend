import { MigrationInterface, QueryRunner } from "typeorm";

export class AddRepeatPassengerPreferences1794355203000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE driver_passenger_preferences (
        driver_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        passenger_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        discount_percent smallint NOT NULL CHECK (
          discount_percent BETWEEN 5 AND 100 AND discount_percent % 5 = 0
        ),
        is_active boolean NOT NULL DEFAULT true,
        PRIMARY KEY (driver_id, passenger_id),
        CHECK (driver_id <> passenger_id)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX driver_passenger_preferences_passenger_idx
      ON driver_passenger_preferences (passenger_id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query("DROP TABLE driver_passenger_preferences");
  }
}
